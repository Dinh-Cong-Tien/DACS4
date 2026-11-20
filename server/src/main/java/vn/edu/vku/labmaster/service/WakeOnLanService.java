package vn.edu.vku.labmaster.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.InterfaceAddress;
import java.net.NetworkInterface;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * Wake-on-LAN (v1.3 – docs/03 Mục 2.3). Magic packet = 6 × 0xFF + 16 × MAC (102 byte), gửi UDP broadcast
 * tới 255.255.255.255, địa chỉ broadcast của {@code ip_subnet} phòng (nếu có) và địa chỉ broadcast của từng card mạng
 * IPv4 đang bật của Server, cổng 9 và 7.
 * <p>Vì sao thêm broadcast của từng card: trên Windows, gói tới 255.255.255.255 chỉ đi ra <b>một</b> card (card có
 * route ưu tiên). Máy chủ có VirtualBox Host-Only / VPN / Wi-Fi + LAN thì gói có thể đi nhầm card → máy trạm không thức.
 * Yêu cầu: BIOS/NIC của máy trạm đã bật Wake-on-LAN; Server cùng mạng LAN (broadcast không qua router).
 */
@Service
public class WakeOnLanService {

    private static final Logger log = LoggerFactory.getLogger(WakeOnLanService.class);
    /** AA:BB:CC:DD:EE:FF, AA-BB-..., hoặc AABBCCDDEEFF (không phân biệt hoa/thường). */
    private static final Pattern MAC = Pattern.compile("^[0-9A-Fa-f]{2}([:-]?)[0-9A-Fa-f]{2}(\\1[0-9A-Fa-f]{2}){4}$");
    private static final Pattern CIDR = Pattern.compile("^(\\d{1,3})\\.(\\d{1,3})\\.(\\d{1,3})\\.(\\d{1,3})/(\\d{1,2})$");
    public static final int[] PORTS = {9, 7};
    public static final String LIMITED_BROADCAST = "255.255.255.255";
    private static final long NIC_CACHE_MS = 60_000;
    /**
     * v1.7: gửi lặp 3 lượt cách nhau 400 ms (lượt 1 đồng bộ, lượt 2–3 chạy nền). UDP không có xác nhận và card mạng
     * đang ngủ (S5) đôi khi bỏ lỡ gói đầu – công cụ WoL thương mại cũng gửi nhiều lần; gói trùng vô hại.
     */
    public static final int REPEAT_ROUNDS = 3;
    public static final long REPEAT_INTERVAL_MS = 400;
    private final java.util.concurrent.ScheduledExecutorService repeater =
            java.util.concurrent.Executors.newSingleThreadScheduledExecutor(r -> {
                Thread t = new Thread(r, "lm-wol-repeat");
                t.setDaemon(true);
                return t;
            });

    private volatile List<String> nicBroadcasts = List.of();
    private volatile long nicBroadcastsAt = 0; // 0 → lần gọi đầu luôn liệt kê (now − 0 ≫ 60s)

    /** Magic packet 102 byte cho MAC dạng {@code AA:BB:CC:DD:EE:FF}, {@code AA-BB-...} hoặc {@code AABBCCDDEEFF}. */
    public static byte[] magicPacket(String mac) {
        if (mac == null || !MAC.matcher(mac.trim()).matches()) {
            throw new IllegalArgumentException("MAC không hợp lệ: " + mac);
        }
        String hex = mac.trim().replace(":", "").replace("-", "");
        byte[] m = new byte[6];
        for (int i = 0; i < 6; i++) m[i] = (byte) Integer.parseInt(hex.substring(i * 2, i * 2 + 2), 16);
        byte[] out = new byte[6 + 16 * 6];
        for (int i = 0; i < 6; i++) out[i] = (byte) 0xFF;
        for (int r = 0; r < 16; r++) System.arraycopy(m, 0, out, 6 + r * 6, 6);
        return out;
    }

    /**
     * Địa chỉ broadcast có hướng của subnet IPv4 dạng CIDR ({@code 192.168.1.0/24} → {@code 192.168.1.255}).
     * @return null nếu subnet trống / sai định dạng / prefix ngoài 1–30.
     */
    public static String directedBroadcast(String cidr) {
        if (cidr == null) return null;
        var m = CIDR.matcher(cidr.trim());
        if (!m.matches()) return null;
        long ip = 0;
        for (int i = 1; i <= 4; i++) {
            int octet = Integer.parseInt(m.group(i));
            if (octet > 255) return null;
            ip = (ip << 8) | octet;
        }
        int prefix = Integer.parseInt(m.group(5));
        if (prefix < 1 || prefix > 30) return null;
        long hostMask = (1L << (32 - prefix)) - 1;
        long bc = (ip | hostMask) & 0xFFFFFFFFL;
        return ((bc >> 24) & 0xFF) + "." + ((bc >> 16) & 0xFF) + "." + ((bc >> 8) & 0xFF) + "." + (bc & 0xFF);
    }

    /** Danh sách địa chỉ đích (255.255.255.255 + broadcast của phòng) × cổng 9, 7. */
    public static List<InetSocketAddress> destinations(String roomSubnet) {
        return destinations(roomSubnet, List.of());
    }

    /** Như trên, thêm broadcast của các card mạng Server; bỏ trùng, giữ thứ tự. */
    public static List<InetSocketAddress> destinations(String roomSubnet, Collection<String> extraBroadcasts) {
        Set<String> hosts = new LinkedHashSet<>();
        hosts.add(LIMITED_BROADCAST);
        String directed = directedBroadcast(roomSubnet);
        if (directed != null) hosts.add(directed);
        hosts.addAll(extraBroadcasts);
        List<InetSocketAddress> out = new ArrayList<>();
        for (String h : hosts) {
            for (int port : PORTS) out.add(new InetSocketAddress(h, port));
        }
        return out;
    }

    /**
     * Gửi magic packet cho 1 máy.
     * @return true nếu gửi được tới ít nhất 1 đích (UDP không có xác nhận – máy có bật thật hay không phải chờ handshake).
     */
    public boolean wake(String mac, String roomSubnet) {
        byte[] packet;
        try {
            packet = magicPacket(mac);
        } catch (IllegalArgumentException e) {
            log.warn("Wake-on-LAN bỏ qua: {}", e.getMessage());
            return false;
        }
        List<InetSocketAddress> dsts = destinations(roomSubnet, localBroadcasts());
        int sent = sendRound(packet, dsts);
        if (sent < 0) return false;
        for (int round = 1; round < REPEAT_ROUNDS; round++) {
            repeater.schedule(() -> sendRound(packet, dsts), round * REPEAT_INTERVAL_MS, java.util.concurrent.TimeUnit.MILLISECONDS);
        }
        log.info("Wake-on-LAN {} → {} gói × {} lượt (subnet {})", mac.toUpperCase(Locale.ROOT), sent, REPEAT_ROUNDS, roomSubnet);
        return sent > 0;
    }

    /** 1 lượt gửi tới mọi đích. @return số gói gửi được, -1 nếu không mở được socket. */
    private int sendRound(byte[] packet, List<InetSocketAddress> dsts) {
        int sent = 0;
        try (DatagramSocket ds = new DatagramSocket()) {
            ds.setBroadcast(true);
            for (InetSocketAddress dst : dsts) {
                try {
                    ds.send(new DatagramPacket(packet, packet.length, dst.getAddress(), dst.getPort()));
                    sent++;
                } catch (IOException | SecurityException e) {
                    log.debug("Wake-on-LAN gửi tới {} lỗi: {}", dst, e.getMessage());
                }
            }
        } catch (IOException e) {
            log.warn("Không mở được socket UDP cho Wake-on-LAN: {}", e.getMessage());
            return -1;
        }
        return sent;
    }

    @jakarta.annotation.PreDestroy
    void shutdownRepeater() {
        repeater.shutdownNow();
    }

    /** Broadcast IPv4 của các card đang bật (bỏ loopback), cache 60s – liệt kê card trên Windows khá chậm. */
    List<String> localBroadcasts() {
        long now = System.currentTimeMillis();
        if (now - nicBroadcastsAt < NIC_CACHE_MS) return nicBroadcasts;
        Set<String> out = new LinkedHashSet<>();
        try {
            for (NetworkInterface ni : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                try {
                    if (!ni.isUp() || ni.isLoopback()) continue;
                    for (InterfaceAddress ia : ni.getInterfaceAddresses()) {
                        InetAddress b = ia.getBroadcast();
                        if (b instanceof Inet4Address && !b.isAnyLocalAddress()) out.add(b.getHostAddress());
                    }
                } catch (Exception e) {
                    log.debug("Bỏ qua card {}: {}", ni.getName(), e.getMessage());
                }
            }
        } catch (Exception e) {
            log.debug("Không liệt kê được card mạng: {}", e.getMessage());
        }
        nicBroadcasts = List.copyOf(out);
        nicBroadcastsAt = now;
        return nicBroadcasts;
    }
}
