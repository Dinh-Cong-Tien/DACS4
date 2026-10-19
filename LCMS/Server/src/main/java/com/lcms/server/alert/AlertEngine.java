package com.lcms.server.alert;

import com.lcms.server.common.Db;
import com.lcms.server.common.Events;
import com.lcms.server.notification.NotificationService;
import com.lcms.server.websocket.event.EventPublisher;
import com.lcms.server.websocket.event.EventType;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Service;

/**
 * Rule Engine: Metric → so khớp Alert Rule → Alert → Database → WebSocket → Notification.
 * Mỗi (thiết bị, rule) chỉ có tối đa một alert đang mở; tự resolve khi hết vi phạm; có cooldown 60s chống nhấp nháy.
 */
@Service
public class AlertEngine {
    private static final long COOLDOWN_MS = 60_000;
    private final Db db;
    private final NotificationService notifications;
    private final EventPublisher events;
    private volatile List<Map<String, Object>> rules = List.of();
    private volatile long rulesAt;

    public AlertEngine(Db db, NotificationService notifications, EventPublisher events) {
        this.db = db;
        this.notifications = notifications;
        this.events = events;
    }

    public void invalidateRules() { rulesAt = 0; }

    private List<Map<String, Object>> rules() {
        if (System.currentTimeMillis() - rulesAt > 10_000) {
            rules = db.list("SELECT id, name, metric, operator, threshold, severity FROM alert_rules WHERE enabled ORDER BY id");
            rulesAt = System.currentTimeMillis();
        }
        return rules;
    }

    public void evaluate(long deviceId, String deviceCode, double cpu, double ram, double disk) {
        for (Map<String, Object> r : rules()) {
            String metric = (String) r.get("metric");
            double value;
            switch (metric) {
                case "CPU" -> value = cpu;
                case "RAM" -> value = ram;
                case "DISK" -> value = disk;
                default -> { continue; }
            }
            double threshold = ((Number) r.get("threshold")).doubleValue();
            boolean matched = compare(value, (String) r.get("operator"), threshold);
            Map<String, Object> last = db.one("SELECT id, status, created_at FROM alerts WHERE device_id = ? AND rule_id = ? ORDER BY created_at DESC, id DESC LIMIT 1",
                    deviceId, ((Number) r.get("id")).longValue());
            boolean open = last != null && !"RESOLVED".equals(last.get("status"));
            if (matched && !open) {
                boolean cooling = last != null && last.get("createdAt") instanceof Instant t && System.currentTimeMillis() - t.toEpochMilli() < COOLDOWN_MS;
                if (!cooling) {
                    String msg = String.format(Locale.ROOT, "%s: %s đạt %.1f%% (ngưỡng %s %.0f%%)", deviceCode, metric, value, r.get("operator"), threshold);
                    create(deviceId, r, msg, value);
                }
            } else if (!matched && open) {
                resolve(((Number) last.get("id")).longValue(), deviceId, "auto");
            }
        }
    }

    @EventListener
    public void onDeviceOffline(Events.DeviceOffline e) {
        for (Map<String, Object> r : rules()) {
            if (!"AGENT_OFFLINE".equals(r.get("metric"))) continue;
            long ruleId = ((Number) r.get("id")).longValue();
            if (db.count("SELECT COUNT(*) FROM alerts WHERE device_id = ? AND rule_id = ? AND status <> 'RESOLVED'", e.deviceId(), ruleId) > 0) continue;
            create(e.deviceId(), r, "Agent trên " + e.deviceCode() + " mất kết nối (" + e.reason() + ")", 0);
        }
    }

    @EventListener
    public void onDeviceOnline(Events.DeviceOnline e) {
        List<Map<String, Object>> open = db.list(
                "SELECT a.id FROM alerts a JOIN alert_rules r ON r.id = a.rule_id WHERE a.device_id = ? AND r.metric = 'AGENT_OFFLINE' AND a.status <> 'RESOLVED'",
                e.deviceId());
        for (Map<String, Object> a : open) resolve(((Number) a.get("id")).longValue(), e.deviceId(), "auto");
    }

    private void create(long deviceId, Map<String, Object> rule, String message, double value) {
        long ruleId = ((Number) rule.get("id")).longValue();
        String severity = (String) rule.get("severity");
        String title = (String) rule.get("name");
        long id = db.insert("INSERT INTO alerts (device_id, rule_id, severity, title, message, value) VALUES (?,?,?,?,?,?)",
                deviceId, ruleId, severity, title, message, value);
        Map<String, Object> a = new LinkedHashMap<>();
        a.put("id", id);
        a.put("deviceId", deviceId);
        a.put("ruleId", ruleId);
        a.put("severity", severity);
        a.put("title", title);
        a.put("message", message);
        a.put("value", value);
        a.put("status", "OPEN");
        a.put("createdAt", Instant.now());
        events.toDevice(EventType.ALERT_CREATED, deviceId, a);
        notifications.notifyDevice(deviceId, "ALERT", "[" + severity + "] " + title, message, id);
    }

    private void resolve(long alertId, long deviceId, String by) {
        int n = db.update("UPDATE alerts SET status = 'RESOLVED', resolved_at = now() WHERE id = ? AND status <> 'RESOLVED'", alertId);
        if (n > 0) {
            Map<String, Object> a = new LinkedHashMap<>();
            a.put("id", alertId);
            a.put("deviceId", deviceId);
            a.put("status", "RESOLVED");
            a.put("resolvedBy", by);
            events.toDevice(EventType.ALERT_UPDATED, deviceId, a);
        }
    }

    static boolean compare(double v, String op, double t) {
        return switch (op) {
            case ">" -> v > t;
            case ">=" -> v >= t;
            case "<" -> v < t;
            case "<=" -> v <= t;
            default -> false;
        };
    }
}
