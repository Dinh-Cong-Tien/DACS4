package com.lcms.server.process;

import com.lcms.server.common.Db;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Process Monitoring: chỉ đọc danh sách process do Agent gửi (không có lệnh kill/shell). */
@Service
public class ProcessService {
    private static final int MAX_PROCESSES = 300;
    private static final Set<String> SORTABLE = Set.of("cpu_usage", "memory_usage", "process_name", "pid");
    private final Db db;

    public ProcessService(Db db) { this.db = db; }

    @Transactional
    @SuppressWarnings("unchecked")
    public void onProcessList(long deviceId, Map<String, Object> payload) {
        Object raw = payload.get("processes");
        if (!(raw instanceof List<?> list)) return;
        List<Map<String, Object>> rows = new ArrayList<>();
        for (Object o : list) {
            if (o instanceof Map<?, ?> m && rows.size() < MAX_PROCESSES) rows.add((Map<String, Object>) m);
        }
        db.update("DELETE FROM process_snapshots WHERE device_id = ?", deviceId);
        db.jdbc().batchUpdate("INSERT INTO process_snapshots (device_id, process_name, pid, cpu_usage, memory_usage, start_time) VALUES (?,?,?,?,?,?)",
                rows, 200, (ps, r) -> {
                    ps.setLong(1, deviceId);
                    ps.setString(2, clip(String.valueOf(r.getOrDefault("name", "?")), 255));
                    ps.setLong(3, r.get("pid") instanceof Number n ? n.longValue() : 0);
                    double cpu = r.get("cpuUsage") instanceof Number n ? n.doubleValue() : 0;
                    ps.setDouble(4, Double.isNaN(cpu) ? 0 : Math.max(0, Math.min(100, cpu)));
                    ps.setLong(5, r.get("memoryUsage") instanceof Number n ? Math.max(0, n.longValue()) : 0);
                    ps.setTimestamp(6, parse(r.get("startTime")));
                });
    }

    public Map<String, Object> list(long deviceId, String sort, boolean desc, String q, int limit) {
        String col = SORTABLE.contains(sort) ? sort : "cpu_usage";
        List<Object> args = new ArrayList<>();
        args.add(deviceId);
        String where = "";
        if (q != null && !q.isBlank()) {
            where = " AND LOWER(process_name) LIKE ?";
            args.add("%" + q.trim().toLowerCase() + "%");
        }
        List<Object> a2 = new ArrayList<>(args);
        a2.add(limit);
        List<Map<String, Object>> items = db.list(
                "SELECT process_name, pid, cpu_usage, memory_usage, start_time, captured_at FROM process_snapshots WHERE device_id = ?"
                        + where + " ORDER BY " + col + (desc ? " DESC" : " ASC") + ", pid ASC LIMIT ?", a2.toArray());
        long total = db.count("SELECT COUNT(*) FROM process_snapshots WHERE device_id = ?" + where, args.toArray());
        Instant at = db.scalar("SELECT MAX(captured_at) FROM process_snapshots WHERE device_id = ?", Timestamp.class, deviceId) == null
                ? null : db.scalar("SELECT MAX(captured_at) FROM process_snapshots WHERE device_id = ?", Timestamp.class, deviceId).toInstant();
        Map<String, Object> out = new java.util.LinkedHashMap<>();
        out.put("items", items);
        out.put("total", total);
        out.put("capturedAt", at);
        return out;
    }

    private static Timestamp parse(Object o) {
        try {
            return o == null ? null : Timestamp.from(Instant.parse(o.toString()));
        } catch (Exception e) {
            return null;
        }
    }

    private static String clip(String s, int max) { return s.length() <= max ? s : s.substring(0, max); }
}
