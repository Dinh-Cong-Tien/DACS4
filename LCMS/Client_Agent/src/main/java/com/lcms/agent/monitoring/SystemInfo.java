package com.lcms.agent.monitoring;

import java.lang.management.ManagementFactory;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;

/** Thông tin tĩnh của máy: hostname, IP, MAC, OS, kiến trúc, uptime. */
public final class SystemInfo {
    private SystemInfo() {}

    public static Map<String, Object> collect(String agentVersion) {
        Map<String, Object> m = new LinkedHashMap<>();
        String host = "unknown";
        String ip = "";
        String mac = "";
        try {
            host = InetAddress.getLocalHost().getHostName();
        } catch (Exception ignored) { }
        try {
            for (NetworkInterface ni : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!ni.isUp() || ni.isLoopback() || ni.isVirtual()) continue;
                for (InetAddress a : Collections.list(ni.getInetAddresses())) {
                    if (a instanceof java.net.Inet4Address && !a.isLoopbackAddress()) {
                        ip = a.getHostAddress();
                        byte[] hw = ni.getHardwareAddress();
                        if (hw != null) {
                            StringBuilder sb = new StringBuilder();
                            for (int i = 0; i < hw.length; i++) sb.append(String.format("%02X%s", hw[i], i < hw.length - 1 ? ":" : ""));
                            mac = sb.toString();
                        }
                        break;
                    }
                }
                if (!ip.isEmpty()) break;
            }
        } catch (Exception ignored) { }
        m.put("hostname", host);
        m.put("ipAddress", ip);
        m.put("macAddress", mac);
        m.put("os", System.getProperty("os.name") + " " + System.getProperty("os.version"));
        m.put("architecture", System.getProperty("os.arch"));
        m.put("agentVersion", agentVersion);
        m.put("uptimeSeconds", ManagementFactory.getRuntimeMXBean().getUptime() / 1000 + osUptimeOffset());
        m.put("cpuCores", Runtime.getRuntime().availableProcessors());
        return m;
    }

    /** Uptime của hệ điều hành (Linux: /proc/uptime). Nơi khác: dùng uptime của JVM. */
    public static long osUptimeSeconds() {
        try {
            java.nio.file.Path p = java.nio.file.Path.of("/proc/uptime");
            if (java.nio.file.Files.exists(p)) {
                String s = java.nio.file.Files.readString(p).trim().split("\\s+")[0];
                return (long) Double.parseDouble(s);
            }
        } catch (Exception ignored) { }
        return ManagementFactory.getRuntimeMXBean().getUptime() / 1000;
    }

    private static long osUptimeOffset() { return Math.max(0, osUptimeSeconds() - ManagementFactory.getRuntimeMXBean().getUptime() / 1000); }
}
