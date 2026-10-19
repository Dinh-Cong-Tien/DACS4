package com.lcms.server.alert;

import com.lcms.server.audit.AuditService;
import com.lcms.server.common.Db;
import com.lcms.server.common.Sql;
import com.lcms.server.exception.ApiException;
import com.lcms.server.security.AuthUser;
import com.lcms.server.security.PermissionService;
import com.lcms.server.websocket.event.EventPublisher;
import com.lcms.server.websocket.event.EventType;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.stereotype.Service;

@Service
public class AlertService {
    private static final String BASE = "SELECT a.id, a.device_id, d.device_code, d.hostname, a.rule_id, a.severity, a.title, a.message, a.value, a.status, "
            + "a.created_at, a.acknowledged_at, a.resolved_at FROM alerts a JOIN devices d ON d.id = a.device_id";
    private final Db db;
    private final PermissionService perms;
    private final AuditService audit;
    private final EventPublisher events;

    public AlertService(Db db, PermissionService perms, AuditService audit, EventPublisher events) {
        this.db = db;
        this.perms = perms;
        this.audit = audit;
        this.events = events;
    }

    public List<Map<String, Object>> list(AuthUser u, String status, String severity, Long deviceId, int limit) {
        StringBuilder where = new StringBuilder(" WHERE 1=1");
        List<Object> args = new ArrayList<>();
        Set<Long> allowed = perms.allowedDeviceIds(u);
        if (allowed != null) {
            if (allowed.isEmpty()) return List.of();
            where.append(" AND a.device_id IN ").append(Sql.in(allowed.size()));
            args.addAll(allowed);
        }
        if (status != null && !status.isBlank()) { where.append(" AND a.status = ?"); args.add(status.toUpperCase()); }
        if (severity != null && !severity.isBlank()) { where.append(" AND a.severity = ?"); args.add(severity.toUpperCase()); }
        if (deviceId != null) { where.append(" AND a.device_id = ?"); args.add(deviceId); }
        args.add(limit);
        return db.list(BASE + where + " ORDER BY a.created_at DESC, a.id DESC LIMIT ?", args.toArray());
    }

    public Map<String, Object> get(AuthUser u, long id) {
        Map<String, Object> a = db.one(BASE + " WHERE a.id = ?", id);
        if (a == null) throw ApiException.notFound("Không tìm thấy alert");
        perms.requireDevice(u, ((Number) a.get("deviceId")).longValue());
        return a;
    }

    public Map<String, Object> acknowledge(AuthUser admin, long id, String ip) {
        Map<String, Object> a = get(admin, id);
        if ("RESOLVED".equals(a.get("status"))) throw ApiException.conflict("Alert đã được giải quyết");
        db.update("UPDATE alerts SET status = 'ACKNOWLEDGED', acknowledged_at = COALESCE(acknowledged_at, now()) WHERE id = ?", id);
        audit.log(admin, "ALERT_ACK", "ALERT", String.valueOf(id), "SUCCESS", ip, String.valueOf(a.get("title")));
        return publish(id);
    }

    public Map<String, Object> resolve(AuthUser admin, long id, String ip) {
        Map<String, Object> a = get(admin, id);
        db.update("UPDATE alerts SET status = 'RESOLVED', resolved_at = COALESCE(resolved_at, now()) WHERE id = ?", id);
        audit.log(admin, "ALERT_RESOLVE", "ALERT", String.valueOf(id), "SUCCESS", ip, String.valueOf(a.get("title")));
        return publish(id);
    }

    private Map<String, Object> publish(long id) {
        Map<String, Object> a = db.one(BASE + " WHERE a.id = ?", id);
        Map<String, Object> ev = new LinkedHashMap<>(a);
        events.toDevice(EventType.ALERT_UPDATED, ((Number) a.get("deviceId")).longValue(), ev);
        return a;
    }

    public Map<String, Object> stats(AuthUser u) {
        Map<String, Object> out = new LinkedHashMap<>();
        List<Map<String, Object>> all = list(u, null, null, null, 1000);
        Map<String, Long> bySeverity = new LinkedHashMap<>();
        Map<String, Long> byStatus = new LinkedHashMap<>();
        for (Map<String, Object> a : all) {
            bySeverity.merge((String) a.get("severity"), 1L, Long::sum);
            byStatus.merge((String) a.get("status"), 1L, Long::sum);
        }
        out.put("bySeverity", bySeverity);
        out.put("byStatus", byStatus);
        out.put("total", all.size());
        return out;
    }
}
