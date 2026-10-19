package com.lcms.agent.lan;

import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.net.InterfaceAddress;
import java.net.NetworkInterface;
import java.nio.charset.StandardCharsets;
import java.util.Enumeration;

/**
 * Tự động tìm kiếm Central Server qua UDP Broadcast (cổng 9091).
 * Giúp máy con kết nối ngay lập tức mà không cần cấu hình IP máy chủ thủ công.
 */
public final class UdpDiscoveryClient {
    public static final int DISCOVERY_PORT = 9091;

    public record DiscoveredServer(String host, int port, int httpPort) {}

    public static DiscoveredServer discover(int timeoutMs) {
        try (DatagramSocket socket = new DatagramSocket()) {
            socket.setBroadcast(true);
            socket.setSoTimeout(timeoutMs);

            byte[] request = "LCMS_DISCOVER".getBytes(StandardCharsets.UTF_8);

            // Bắn gói tin tới địa chỉ Broadcast toàn cục 255.255.255.255
            try {
                DatagramPacket packet = new DatagramPacket(request, request.length,
                        InetAddress.getByName("255.255.255.255"), DISCOVERY_PORT);
                socket.send(packet);
            } catch (Exception ignored) {}

            // Bắn gói tin qua tất cả các card mạng LAN nội bộ
            try {
                Enumeration<NetworkInterface> interfaces = NetworkInterface.getNetworkInterfaces();
                while (interfaces.hasMoreElements()) {
                    NetworkInterface ni = interfaces.nextElement();
                    if (!ni.isUp() || ni.isLoopback() || ni.isVirtual()) continue;
                    for (InterfaceAddress ia : ni.getInterfaceAddresses()) {
                        InetAddress bcast = ia.getBroadcast();
                        if (bcast != null) {
                            DatagramPacket p = new DatagramPacket(request, request.length, bcast, DISCOVERY_PORT);
                            socket.send(p);
                        }
                    }
                }
            } catch (Exception ignored) {}

            byte[] buf = new byte[1024];
            DatagramPacket reply = new DatagramPacket(buf, buf.length);
            socket.receive(reply);

            String text = new String(reply.getData(), reply.getOffset(), reply.getLength(), StandardCharsets.UTF_8).trim();
            if (text.startsWith("LCMS_SERVER_OFFER")) {
                String ip = reply.getAddress().getHostAddress();
                int port = 9090;
                int httpPort = 8080;
                for (String part : text.split(";")) {
                    String[] kv = part.split("=", 2);
                    if (kv.length == 2) {
                        if ("ip".equalsIgnoreCase(kv[0])) ip = kv[1];
                        else if ("port".equalsIgnoreCase(kv[0])) port = Integer.parseInt(kv[1]);
                        else if ("httpPort".equalsIgnoreCase(kv[0])) httpPort = Integer.parseInt(kv[1]);
                    }
                }
                return new DiscoveredServer(ip, port, httpPort);
            }
        } catch (Exception ignored) {
            // Hết thời gian chờ hoặc không có server nào phản hồi
        }
        return null;
    }
}
