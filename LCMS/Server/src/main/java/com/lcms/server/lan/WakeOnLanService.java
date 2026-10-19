package com.lcms.server.lan;

import com.lcms.server.audit.AuditService;
import com.lcms.server.common.Db;
import com.lcms.server.exception.ApiException;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

/**
 * Dịch vụ bật nguồn máy tính từ xa qua mạng LAN bằng gói tin chuẩn Wake-on-LAN (Magic Packet).
 */
@Service
public class WakeOnLanService {
    private static final Logger log = LoggerFactory.getLogger(WakeOnLanService.class);
    private final Db db;
    private final AuditService audit;

    public WakeOnLanService(Db db, AuditService audit) {
        this.db = db;
        this.audit = audit;
    }

    /**
     * Bật nguồn 1 máy tính theo ID thiết bị.
     */
    public boolean wakeDevice(long deviceId) {
        Map<String, Object> dev = db.one("SELECT id, device_code, mac_address, ip_address FROM devices WHERE id = ?", deviceId);
        if (dev == null) throw ApiException.notFound("Không tìm thấy thiết bị");
        String mac = (String) dev.get("macAddress");
        if (mac == null || mac.isBlank()) {
            throw ApiException.badRequest("Thiết bị " + dev.get("deviceCode") + " chưa có địa chỉ MAC trong hệ thống (cần kết nối ít nhất 1 lần để lưu MAC)");
        }

        boolean ok = sendMagicPacket(mac);
        if (ok) {
            audit.log(null, "system", "DEVICE_WOL", "DEVICE", (String) dev.get("deviceCode"), "SUCCESS", null, "Phát gói tin Wake-on-LAN tới MAC " + mac);
        }
        return ok;
    }

    /**
     * Bật nguồn toàn bộ các máy trạm trong phòng máy.
     */
    public int wakeRoom(long roomId) {
        List<Map<String, Object>> devs = db.list("SELECT id, device_code, mac_address FROM devices WHERE room_id = ? AND mac_address IS NOT NULL AND status != 'ONLINE'", roomId);
        int count = 0;
        for (Map<String, Object> d : devs) {
            String mac = (String) d.get("macAddress");
            if (mac != null && !mac.isBlank()) {
                if (sendMagicPacket(mac)) {
                    count++;
                }
            }
        }
        audit.log(null, "system", "ROOM_WOL", "ROOM", String.valueOf(roomId), "SUCCESS", null, "Phát lệnh Wake-on-LAN cho " + count + " máy trong phòng");
        return count;
    }

    /**
     * Tạo và gửi gói tin Magic Packet qua cổng UDP Broadcast (Port 9 và Port 7).
     */
    public boolean sendMagicPacket(String macStr) {
        try {
            byte[] macBytes = parseMac(macStr);
            byte[] bytes = new byte[6 + 16 * macBytes.length];
            Arrays.fill(bytes, 0, 6, (byte) 0xFF);
            for (int i = 6; i < bytes.length; i += macBytes.length) {
                System.arraycopy(macBytes, 0, bytes, i, macBytes.length);
            }

            try (DatagramSocket socket = new DatagramSocket()) {
                socket.setBroadcast(true);

                // 1. Gửi tới địa chỉ broadcast toàn cục 255.255.255.255 trên cổng 9 và 7
                sendToAddress(socket, bytes, InetAddress.getByName("255.255.255.255"), 9);
                sendToAddress(socket, bytes, InetAddress.getByName("255.255.255.255"), 7);

                // 2. Gửi tới broadcast của từng card mạng cục bộ
                for (NetworkInterface ni : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                    if (!ni.isUp() || ni.isLoopback()) continue;
                    ni.getInterfaceAddresses().stream()
                            .map(ia -> ia.getBroadcast())
                            .filter(b -> b != null)
                            .forEach(b -> sendToAddress(socket, bytes, b, 9));
                }
            }

            log.info("Đã phát gói tin Wake-on-LAN (Magic Packet) tới địa chỉ MAC: {}", macStr);
            return true;
        } catch (Exception e) {
            log.error("Lỗi khi phát gói tin Wake-on-LAN tới {}: {}", macStr, e.getMessage(), e);
            return false;
        }
    }

    private void sendToAddress(DatagramSocket socket, byte[] data, InetAddress address, int port) {
        try {
            DatagramPacket packet = new DatagramPacket(data, data.length, address, port);
            socket.send(packet);
        } catch (Exception ignored) {}
    }

    private byte[] parseMac(String macStr) {
        String clean = macStr.replaceAll("[^0-9a-fA-F]", "");
        if (clean.length() != 12) {
            throw new IllegalArgumentException("Địa chỉ MAC không hợp lệ: " + macStr);
        }
        byte[] bytes = new byte[6];
        for (int i = 0; i < 6; i++) {
            bytes[i] = (byte) Integer.parseInt(clean.substring(i * 2, i * 2 + 2), 16);
        }
        return bytes;
    }
}
