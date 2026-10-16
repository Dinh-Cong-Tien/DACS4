package com.lcms.agent.process;

import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Thu danh sách process: Name, PID, CPU, Memory, Start time. (Chỉ đọc — không có shell tùy ý.) */
public final class ProcessCollector {
    private static final int MAX_PROCESSES = 120;
    private final boolean windows = System.getProperty("os.name").toLowerCase().contains("win");
    private final int cores = Math.max(1, Runtime.getRuntime().availableProcessors());
    private final Map<Long, Long> lastCpuNanos = new HashMap<>();
    private long lastSampleNanos = 0;

    public List<Map<String, Object>> collect() {
        long now = System.nanoTime();
        double elapsed = lastSampleNanos == 0 ? 0 : (now - lastSampleNanos) / 1e9;
        Map<Long, Long> windowsMem = windows ? windowsMemory() : Map.of();
        Map<Long, Long> newCpu = new HashMap<>();
        List<Map<String, Object>> list = new ArrayList<>();

        ProcessHandle.allProcesses().forEach(ph -> {
            try {
                long pid = ph.pid();
                String cmd = ph.info().command().orElse("");
                String name = cmd.isEmpty() ? "pid-" + pid : baseName(cmd);
                long cpuNs = ph.info().totalCpuDuration().orElse(Duration.ZERO).toNanos();
                newCpu.put(pid, cpuNs);
                double cpu = 0;
                Long prev = lastCpuNanos.get(pid);
                if (prev != null && elapsed > 0) cpu = Math.min(100.0, (cpuNs - prev) / 1e9 / elapsed * 100.0 / cores);
                long mem = windows ? windowsMem.getOrDefault(pid, 0L) : linuxRss(pid);
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("name", name);
                m.put("pid", pid);
                m.put("cpuUsage", Math.round(cpu * 100.0) / 100.0);
                m.put("memoryUsage", mem);
                m.put("startTime", ph.info().startInstant().map(Object::toString).orElse(null));
                list.add(m);
            } catch (Exception ignored) { }
        });

        lastCpuNanos.clear();
        lastCpuNanos.putAll(newCpu);
        lastSampleNanos = now;
        list.sort(Comparator.<Map<String, Object>>comparingDouble(m -> (Double) m.get("cpuUsage")).reversed()
                .thenComparing(Comparator.comparingLong((Map<String, Object> m) -> (Long) m.get("memoryUsage")).reversed()));
        return list.size() > MAX_PROCESSES ? new ArrayList<>(list.subList(0, MAX_PROCESSES)) : list;
    }

    private static String baseName(String cmd) {
        int i = Math.max(cmd.lastIndexOf('/'), cmd.lastIndexOf('\\'));
        return i >= 0 ? cmd.substring(i + 1) : cmd;
    }

    private long linuxRss(long pid) {
        try {
            Path p = Path.of("/proc/" + pid + "/statm");
            if (!Files.exists(p)) return 0;
            String[] f = Files.readString(p).trim().split("\\s+");
            return Long.parseLong(f[1]) * 4096L;
        } catch (Exception e) {
            return 0;
        }
    }

    /** tasklist /fo csv /nh -> "name","pid","session","#","12,345 K" */
    private Map<Long, Long> windowsMemory() {
        Map<Long, Long> out = new HashMap<>();
        try {
            Process pr = new ProcessBuilder("tasklist", "/fo", "csv", "/nh").redirectErrorStream(true).start();
            String text = new String(pr.getInputStream().readAllBytes());
            for (String line : text.split("\\R")) {
                String[] p = line.split("\",\"");
                if (p.length < 5) continue;
                long pid = Long.parseLong(p[1].trim());
                String mem = p[4].replace("\"", "").replaceAll("[^0-9]", "");
                if (!mem.isEmpty()) out.put(pid, Long.parseLong(mem) * 1024L);
            }
        } catch (Exception ignored) { }
        return out;
    }
}
