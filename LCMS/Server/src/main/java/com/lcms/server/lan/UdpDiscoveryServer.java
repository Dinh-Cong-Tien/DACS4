package com.lcms.server.lan;

import jakarta.annotation.PostConstruct;
import jakarta.annotation.PreDestroy;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * Lắng nghe UDP Broadcast từ các máy con trên cổng 9091 để tự động cấp địa chỉ IP máy chủ (Auto-Discovery).
 */
@Component
public class UdpDiscoveryServer {
    private static final Logger log = LoggerFactory.getLogger(UdpDiscoveryServer.class);
    public static final int DEFAULT_DISCOVERY_PORT = 9091;

    @Value("${lcms.tcp-port:9090}")
    private int tcpPort;

    @Value("${server.port:8080}")
    private int httpPort;

    private volatile boolean running = true;
    private DatagramSocket socket;
    private Thread listenerThread;

    @PostConstruct
    public void start() {
        listenerThread = new Thread(this::listenLoop, "udp-discovery-server");
        listenerThread.setDaemon(true);
        listenerThread.start();
    }

    @PreDestroy
    public void stop() {
        running = false;
        if (socket != null && !socket.isClosed()) {
            socket.close();
        }
    }

    private void listenLoop() {
        try {
            socket = new DatagramSocket(DEFAULT_DISCOVERY_PORT);
            socket.setBroadcast(true);
            log.info("UDP Discovery Server đang lắng nghe trên cổng UDP {}", DEFAULT_DISCOVERY_PORT);

            byte[] buf = new byte[1024];
            while (running && !socket.isClosed()) {
                DatagramPacket packet = new DatagramPacket(buf, buf.length);
                socket.receive(packet);

                String msg = new String(packet.getData(), packet.getOffset(), packet.getLength(), StandardCharsets.UTF_8).trim();
                if (msg.contains("LCMS_DISCOVER")) {
                    String localIp = resolveLocalIp(packet.getAddress());
                    String response = "LCMS_SERVER_OFFER;ip=" + localIp + ";port=" + tcpPort + ";httpPort=" + httpPort;
                    byte[] respBytes = response.getBytes(StandardCharsets.UTF_8);

                    DatagramPacket reply = new DatagramPacket(respBytes, respBytes.length, packet.getAddress(), packet.getPort());
                    socket.send(reply);
                    log.info("Phản hồi Auto-Discovery cho Agent tại {}:{} -> IP máy chủ: {}", packet.getAddress().getHostAddress(), packet.getPort(), localIp);
                }
            }
        } catch (Exception e) {
            if (running) {
                log.warn("UDP Discovery Server dừng hoạt động hoặc gặp lỗi: {}", e.getMessage());
            }
        }
    }

    public static String resolveLocalIp(InetAddress clientAddress) {
        try {
            // Thử chọn card mạng cùng dải hoặc card mạng LAN chính
            for (NetworkInterface ni : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!ni.isUp() || ni.isLoopback() || ni.isVirtual()) continue;
                for (InetAddress a : Collections.list(ni.getInetAddresses())) {
                    if (a instanceof Inet4Address && !a.isLoopbackAddress()) {
                        return a.getHostAddress();
                    }
                }
            }
            return InetAddress.getLocalHost().getHostAddress();
        } catch (Exception e) {
            return "127.0.0.1";
        }
    }
}
