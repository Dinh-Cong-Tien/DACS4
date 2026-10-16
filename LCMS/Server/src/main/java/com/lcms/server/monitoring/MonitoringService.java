package com.lcms.server.monitoring;

import com.lcms.server.alert.AlertEngine;
import com.lcms.server.common.Db;
import com.lcms.server.config.SystemSettings;
import com.lcms.server.websocket.event.EventPublisher;
import com.lcms.server.websocket.event.EventType;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

/** Nhận METRIC từ Agent → lưu DB → đánh giá Alert Engine → đẩy METRIC_UPDATED qua WebSocket. */
@Service
public class MonitoringService {
    private static final Logger log = LoggerFactory.getLogger(MonitoringService.class);
    private final Db db;
    private final AlertEngine alerts;
    private final EventPublisher events;
    private final SystemSettings settings;
    private final ConcurrentHashMap<Long, Map<String, Object>> latest = new ConcurrentHashMap<>();

    public MonitoringService(Db db, AlertEngine alerts, EventPublisher events, SystemSettings settings) {
        this.db = db;
        this.alerts = alerts;
        this.events = events;
        this.settings = settings;
    }

    public void onMetric(long deviceId, String deviceCode, Map<String, Object> p) {
        double cpu = pct(p.get("cpuUsage"));
        double mem = pct(p.get("memoryUsage"));
        double disk = pct(p.get("diskUsage"));
        long up = nonNeg(p.get("networkUpload"));
        long down = nonNeg(p.get("networkDownload"));
        long uptime = nonNeg(p.get("uptimeSeconds"));

        db.update("INSERT INTO metrics (device_id, cpu_usage, memory_usage, disk_usage, network_upload, network_download) VALUES (?,?,?,?,?,?)",
                deviceId, cpu, mem, disk, up, down);
        db.update("UPDATE devices SET uptime_seconds = ?, last_seen = now() WHERE id = ?", uptime, deviceId);

        Map<String, Object> m = new LinkedHashMap<>();
        m.put("deviceId", deviceId);
        m.put("cpuUsage", cpu);
        m.put("memoryUsage", mem);
        m.put("memoryTotal", nonNeg(p.get("memoryTotal")));
        m.put("memoryUsed", nonNeg(p.get("memoryUsed")));
        m.put("diskUsage", disk);
        m.put("diskTotal", nonNeg(p.get("diskTotal")));
        m.put("diskUsed", nonNeg(p.get("diskUsed")));
        m.put("networkUpload", up);
        m.put("networkDownload", down);
        m.put("uptimeSeconds", uptime);
        m.put("timestamp", Instant.now());
        latest.put(deviceId, m);

        alerts.evaluate(deviceId, deviceCode, cpu, mem, disk);
        events.toDevice(EventType.METRIC_UPDATED, deviceId, m);
    }

    public Map<String, Object> latest(long deviceId) { return latest.get(deviceId); }

    public void clearLatest(long deviceId) { latest.remove(deviceId); }

    /** Lịch sử theo thời gian tăng dần (tối đa limit điểm gần nhất trong `minutes` phút). */
    public List<Map<String, Object>> history(long deviceId, int minutes, int limit) {
        List<Map<String, Object>> rows = new ArrayList<>(db.list(
                "SELECT cpu_usage, memory_usage, disk_usage, network_upload, network_download, timestamp FROM metrics "
                        + "WHERE device_id = ? AND timestamp > now() - make_interval(mins => ?) ORDER BY timestamp DESC LIMIT ?",
                deviceId, minutes, limit));
        Collections.reverse(rows);
        return rows;
    }

    @Scheduled(initialDelay = 60_000, fixedDelay = 3_600_000)
    public void cleanup() {
        try {
            int hours = settings.getInt("metrics.retention.hours", 24);
            int n = db.update("DELETE FROM metrics WHERE timestamp < now() - make_interval(hours => ?)", hours);
            if (n > 0) log.info("Đã xóa {} bản ghi metric cũ", n);
        } catch (Exception e) {
            log.warn("Cleanup metric lỗi: {}", e.getMessage());
        }
    }

    private static double pct(Object o) {
        if (!(o instanceof Number n)) return 0;
        double v = n.doubleValue();
        if (Double.isNaN(v) || Double.isInfinite(v)) return 0;
        return Math.round(Math.max(0, Math.min(100, v)) * 100.0) / 100.0;
    }

    private static long nonNeg(Object o) { return o instanceof Number n ? Math.max(0, n.longValue()) : 0; }
}
