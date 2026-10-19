package com.lcms.agent.monitoring;

import com.sun.management.OperatingSystemMXBean;
import java.io.File;
import java.lang.management.ManagementFactory;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.LinkedHashMap;
import java.util.Map;

/** Thu CPU / RAM / Disk / Network. Network: /proc/net/dev (Linux) hoặc `netstat -e` (Windows). */
public final class MetricCollector {
    private final OperatingSystemMXBean os = (OperatingSystemMXBean) ManagementFactory.getOperatingSystemMXBean();
    private long lastRx = -1;
    private long lastTx = -1;
    private long lastNanos;
    private final MetricSimulator sim;

    public MetricCollector() { this(null); }

    public MetricCollector(MetricSimulator sim) { this.sim = sim; }

    public Map<String, Object> collect() {
        Map<String, Object> m = new LinkedHashMap<>();
        double cpu = os.getCpuLoad() * 100.0;
        if (cpu < 0 || Double.isNaN(cpu)) cpu = 0;
        long memTotal = os.getTotalMemorySize();
        long memFree = os.getFreeMemorySize();
        long memUsed = Math.max(0, memTotal - memFree);

        long diskTotal = 0;
        long diskUsable = 0;
        for (File root : File.listRoots()) {
            diskTotal += root.getTotalSpace();
            diskUsable += root.getUsableSpace();
        }
        if (diskTotal == 0) { // một số container không liệt kê roots
            File f = new File(".");
            diskTotal = f.getTotalSpace();
            diskUsable = f.getUsableSpace();
        }
        long diskUsed = Math.max(0, diskTotal - diskUsable);

        long[] net = networkRates();
        double memPct = memTotal == 0 ? 0.0 : round(memUsed * 100.0 / memTotal);
        if (sim != null) {
            cpu = sim.cpu();
            memPct = sim.ram();
            memUsed = (long) (memTotal * memPct / 100.0);
        }
        m.put("cpuUsage", round(cpu));
        m.put("memoryUsage", memPct);
        m.put("memoryTotal", memTotal);
        m.put("memoryUsed", memUsed);
        m.put("diskUsage", diskTotal == 0 ? 0.0 : round(diskUsed * 100.0 / diskTotal));
        m.put("diskTotal", diskTotal);
        m.put("diskUsed", diskUsed);
        m.put("networkUpload", net[0]);
        m.put("networkDownload", net[1]);
        m.put("uptimeSeconds", SystemInfo.osUptimeSeconds());
        return m;
    }

    private long[] networkRates() {
        long[] cur = readNetworkTotals();
        long now = System.nanoTime();
        long up = 0, down = 0;
        if (cur != null) {
            if (lastRx >= 0 && now > lastNanos) {
                double sec = (now - lastNanos) / 1e9;
                down = Math.max(0, (long) ((cur[0] - lastRx) / sec));
                up = Math.max(0, (long) ((cur[1] - lastTx) / sec));
            }
            lastRx = cur[0];
            lastTx = cur[1];
            lastNanos = now;
        }
        return new long[]{up, down};
    }

    /** @return {rxBytes, txBytes} hoặc null nếu không đọc được */
    private long[] readNetworkTotals() {
        try {
            Path proc = Path.of("/proc/net/dev");
            if (Files.exists(proc)) {
                long rx = 0, tx = 0;
                for (String line : Files.readAllLines(proc)) {
                    int c = line.indexOf(':');
                    if (c < 0) continue;
                    String iface = line.substring(0, c).trim();
                    if (iface.equals("lo")) continue;
                    String[] p = line.substring(c + 1).trim().split("\\s+");
                    rx += Long.parseLong(p[0]);
                    tx += Long.parseLong(p[8]);
                }
                return new long[]{rx, tx};
            }
            if (System.getProperty("os.name").toLowerCase().contains("win")) {
                Process pr = new ProcessBuilder("netstat", "-e").redirectErrorStream(true).start();
                String text = new String(pr.getInputStream().readAllBytes());
                for (String line : text.split("\\R")) {
                    String[] p = line.trim().split("\\s+");
                    if (p.length >= 3 && p[0].matches("(?i)bytes")) return new long[]{Long.parseLong(p[1]), Long.parseLong(p[2])};
                }
            }
        } catch (Exception ignored) { }
        return null;
    }

    private static double round(double v) { return Math.round(v * 100.0) / 100.0; }
}
