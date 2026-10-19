package com.lcms.server.lan;

import com.lcms.server.common.Db;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.InetAddress;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

/**
 * Quét dải mạng nội bộ (LAN Subnet) và phân tích bảng ARP để phát hiện thiết bị lạ cắm vào phòng máy (Rogue Devices).
 */
@Service
public class LanScannerService {
    private static final Logger log = LoggerFactory.getLogger(LanScannerService.class);
    private final Db db;

    public LanScannerService(Db db) {
        this.db = db;
    }

    public record ScannedHost(
            String ip,
            String mac,
            String type, // "MANAGED_ONLINE", "MANAGED_OFFLINE", "ROGUE"
            String deviceCode,
            String hostname
    ) {}

    /**
     * Quét nhanh mạng LAN kết hợp ping sweep nhẹ và đọc bảng ARP hệ điều hành.
     */
    public List<ScannedHost> scanSubnet() {
        // 1. Quét ping nhanh một số IP xung quanh để làm tươi bảng ARP cache
        try {
            String myIp = InetAddress.getLocalHost().getHostAddress();
            int lastDot = myIp.lastIndexOf('.');
            if (lastDot > 0) {
                String subnetPrefix = myIp.substring(0, lastDot + 1);
                pingSweep(subnetPrefix);
            }
        } catch (Exception e) {
            log.warn("Không thể xác định subnet để ping sweep: {}", e.getMessage());
        }

        // 2. Đọc bảng ARP từ hệ điều hành
        Map<String, String> arpTable = readArpTable();

        // 3. Lấy danh sách thiết bị đã đăng ký từ Database
        List<Map<String, Object>> registered = db.list("SELECT id, device_code, hostname, ip_address, mac_address, status FROM devices");
        Map<String, Map<String, Object>> byIp = new LinkedHashMap<>();
        Map<String, Map<String, Object>> byMac = new LinkedHashMap<>();

        for (Map<String, Object> d : registered) {
            String ip = (String) d.get("ipAddress");
            String mac = (String) d.get("macAddress");
            if (ip != null && !ip.isBlank()) byIp.put(ip, d);
            if (mac != null && !mac.isBlank()) byMac.put(mac.toUpperCase().replace("-", ":"), d);
        }

        List<ScannedHost> results = new ArrayList<>();

        for (Map.Entry<String, String> entry : arpTable.entrySet()) {
            String ip = entry.getKey();
            String mac = entry.getValue().toUpperCase().replace("-", ":");

            // Bỏ qua IP broadcast hoặc multicast
            if (ip.endsWith(".255") || ip.startsWith("224.") || ip.startsWith("239.") || mac.equalsIgnoreCase("ff:ff:ff:ff:ff:ff")) {
                continue;
            }

            Map<String, Object> dev = byMac.get(mac);
            if (dev == null) dev = byIp.get(ip);

            if (dev != null) {
                String status = (String) dev.get("status");
                String code = (String) dev.get("deviceCode");
                String host = (String) dev.get("hostname");
                String type = "ONLINE".equalsIgnoreCase(status) ? "MANAGED_ONLINE" : "MANAGED_OFFLINE";
                results.add(new ScannedHost(ip, mac, type, code, host));
            } else {
                // Thiết bị lạ hoàn toàn không có trong hệ thống!
                results.add(new ScannedHost(ip, mac, "ROGUE", "THIẾT BỊ LẠ", "Chưa cấp phép"));
            }
        }

        return results;
    }

    private void pingSweep(String subnetPrefix) {
        ExecutorService pool = Executors.newFixedThreadPool(32);
        try {
            for (int i = 1; i <= 254; i++) {
                final String targetIp = subnetPrefix + i;
                pool.submit(() -> {
                    try {
                        InetAddress.getByName(targetIp).isReachable(200);
                    } catch (Exception ignored) {}
                });
            }
            pool.shutdown();
            pool.awaitTermination(2, TimeUnit.SECONDS);
        } catch (Exception ignored) {
        } finally {
            pool.shutdownNow();
        }
    }

    private Map<String, String> readArpTable() {
        Map<String, String> map = new LinkedHashMap<>();
        Pattern pattern = Pattern.compile("([0-9]{1,3}(?:\\.[0-9]{1,3}){3})\\s+([0-9a-fA-F]{2}[:-][0-9a-fA-F]{2}[:-][0-9a-fA-F]{2}[:-][0-9a-fA-F]{2}[:-][0-9a-fA-F]{2}[:-][0-9a-fA-F]{2})");
        try {
            Process process = Runtime.getRuntime().exec("arp -a");
            try (BufferedReader reader = new BufferedReader(new InputStreamReader(process.getInputStream(), StandardCharsets.UTF_8))) {
                String line;
                while ((line = reader.readLine()) != null) {
                    Matcher m = pattern.matcher(line);
                    if (m.find()) {
                        String ip = m.group(1);
                        String mac = m.group(2);
                        map.put(ip, mac);
                    }
                }
            }
        } catch (Exception e) {
            log.warn("Lỗi khi đọc bảng ARP: {}", e.getMessage());
        }
        return map;
    }

    /**
     * Gán nhanh một thiết bị vừa quét được trong mạng LAN vào phòng máy.
     */
    public Map<String, Object> claimDevice(String ip, String mac, String deviceCode, Long roomId) {
        if (deviceCode == null || deviceCode.isBlank()) {
            String shortMac = (mac != null) ? mac.replace(":", "").replace("-", "") : "NEW";
            if (shortMac.length() > 4) shortMac = shortMac.substring(shortMac.length() - 4);
            deviceCode = "PC-" + shortMac.toUpperCase();
        }
        String cleanMac = (mac != null) ? mac.toUpperCase().replace("-", ":") : null;

        Map<String, Object> existing = db.one("SELECT id FROM devices WHERE device_code = ? OR (mac_address IS NOT NULL AND mac_address = ?)", deviceCode, cleanMac);
        long devId;
        if (existing != null) {
            devId = ((Number) existing.get("id")).longValue();
            db.update("UPDATE devices SET ip_address = ?, mac_address = ?, room_id = COALESCE(?, room_id) WHERE id = ?", ip, cleanMac, roomId, devId);
        } else {
            devId = db.insert("INSERT INTO devices (device_code, hostname, ip_address, mac_address, room_id, status, enabled) VALUES (?, ?, ?, ?, ?, 'OFFLINE', TRUE)",
                    deviceCode, deviceCode, ip, cleanMac, roomId);
        }
        return Map.of("success", true, "deviceId", devId, "deviceCode", deviceCode, "message", "Đã gán thiết bị " + deviceCode + " vào danh mục phòng máy");
    }
}
