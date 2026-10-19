package com.lcms.server.device;

import com.lcms.server.audit.AuditService;
import com.lcms.server.common.Check;
import com.lcms.server.common.Db;
import com.lcms.server.common.Hashes;
import com.lcms.server.common.Sql;
import com.lcms.server.exception.ApiException;
import com.lcms.server.monitoring.MonitoringService;
import com.lcms.server.security.AuthUser;
import com.lcms.server.security.PermissionService;
import com.lcms.server.tcp.connection.ConnectionManager;
import com.lcms.server.websocket.event.EventPublisher;
import com.lcms.server.websocket.event.EventType;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import org.springframework.stereotype.Service;

@Service
public class DeviceService {
    private static final String BASE = "SELECT d.id, d.device_code, d.hostname, d.ip_address, d.mac_address, d.os, d.architecture, d.agent_version, "
            + "d.room_id, r.name AS room_name, d.status, d.locked, d.enabled, d.uptime_seconds, d.last_seen, d.created_at, d.updated_at, "
            + "a.agent_id, a.status AS agent_status, a.last_heartbeat, a.connected_at, a.disconnected_at, a.last_error "
            + "FROM devices d LEFT JOIN rooms r ON r.id = d.room_id LEFT JOIN agents a ON a.device_id = d.id";
    private final Db db;
    private final PermissionService perms;
    private final MonitoringService monitoring;
    private final ConnectionManager connections;
    private final AuditService audit;
    private final EventPublisher events;

    public DeviceService(Db db, PermissionService perms, MonitoringService monitoring, ConnectionManager connections,
                         AuditService audit, EventPublisher events) {
        this.db = db;
        this.perms = perms;
        this.monitoring = monitoring;
        this.connections = connections;
        this.audit = audit;
        this.events = events;
    }

    public record Targets(String label, List<Map<String, Object>> devices) { }

    public record DeviceRequest(String deviceCode, String hostname, Long roomId, Boolean enabled) { }

    // ---------- đọc ----------
    public List<Map<String, Object>> list(AuthUser u, String q, String status, Long roomId) {
        StringBuilder where = new StringBuilder(" WHERE 1=1");
        List<Object> args = new ArrayList<>();
        Set<Long> allowed = perms.allowedDeviceIds(u);
        if (allowed != null) {
            if (allowed.isEmpty()) return List.of();
            where.append(" AND d.id IN ").append(Sql.in(allowed.size()));
            args.addAll(allowed);
        }
        if (q != null && !q.isBlank()) {
            where.append(" AND (LOWER(d.device_code) LIKE ? OR LOWER(COALESCE(d.hostname,'')) LIKE ? OR COALESCE(d.ip_address,'') LIKE ?)");
            String like = "%" + q.trim().toLowerCase(Locale.ROOT) + "%";
            args.add(like); args.add(like); args.add(like);
        }
        if (status != null && !status.isBlank()) { where.append(" AND d.status = ?"); args.add(status.toUpperCase()); }
        if (roomId != null) { where.append(" AND d.room_id = ?"); args.add(roomId); }
        List<Map<String, Object>> rows = db.list(BASE + where + " ORDER BY d.device_code", args.toArray());
        for (Map<String, Object> r : rows) attachMetric(r);
        return rows;
    }

    public Map<String, Object> get(AuthUser u, long id) {
        perms.requireDevice(u, id);
        return summary(id);
    }

    /** Không kiểm tra quyền - chỉ dùng nội bộ (đã kiểm tra trước đó hoặc gửi sự kiện). */
    public Map<String, Object> summary(long id) {
        Map<String, Object> d = db.one(BASE + " WHERE d.id = ?", id);
        if (d == null) throw ApiException.notFound("Không tìm thấy thiết bị");
        attachMetric(d);
        return d;
    }

    public Map<String, Object> findByCode(String code) {
        return db.one("SELECT id, device_code, status, enabled, room_id FROM devices WHERE device_code = ?", code);
    }

    private void attachMetric(Map<String, Object> d) {
        d.put("metric", monitoring.latest(((Number) d.get("id")).longValue()));
        d.put("connected", connections.isOnline(((Number) d.get("id")).longValue()));
    }

    // ---------- ghi (ADMIN) ----------
    public Map<String, Object> create(AuthUser admin, DeviceRequest r, String ip) {
        String code = Check.deviceCode(r.deviceCode());
        String host = Check.optionalText(r.hostname(), 120);
        if (r.roomId() != null) requireRoom(r.roomId());
        long id = db.insert("INSERT INTO devices (device_code, hostname, room_id, enabled) VALUES (?,?,?,?)",
                code, host == null ? code : host, r.roomId(), r.enabled() == null || r.enabled());
        String agentId = "agent-" + code;
        String secret = "sec-" + Hashes.randomHex(16);
        db.update("INSERT INTO agents (device_id, agent_id, credential_hash) VALUES (?,?,?)", id, agentId, Hashes.sha256Hex(secret));
        audit.log(admin, "DEVICE_CREATE", "DEVICE", code, "SUCCESS", ip, "Thêm thiết bị " + code);
        Map<String, Object> out = summary(id);
        out.put("agentSecret", secret); // chỉ trả MỘT LẦN
        return out;
    }

    public Map<String, Object> update(AuthUser admin, long id, DeviceRequest r, String ip) {
        Map<String, Object> cur = summary(id);
        String host = r.hostname() == null ? (String) cur.get("hostname") : Check.optionalText(r.hostname(), 120);
        Long room = r.roomId() == null ? (Long) cur.get("roomId") : r.roomId();
        if (r.roomId() != null) requireRoom(r.roomId());
        boolean enabled = r.enabled() == null ? (Boolean) cur.get("enabled") : r.enabled();
        db.update("UPDATE devices SET hostname = ?, room_id = ?, enabled = ?, updated_at = now() WHERE id = ?", host, room, enabled, id);
        if (!enabled) connections.disconnect(id);
        audit.log(admin, "DEVICE_UPDATE", "DEVICE", (String) cur.get("deviceCode"), "SUCCESS", ip, "enabled=" + enabled + ", roomId=" + room);
        return publish(id);
    }

    /** Gán/bỏ phòng. roomId = null để bỏ khỏi phòng. */
    public Map<String, Object> assignRoom(AuthUser admin, long id, Long roomId, String ip) {
        Map<String, Object> cur = summary(id);
        if (roomId != null) requireRoom(roomId);
        db.update("UPDATE devices SET room_id = ?, updated_at = now() WHERE id = ?", roomId, id);
        audit.log(admin, "DEVICE_ASSIGN_ROOM", "DEVICE", (String) cur.get("deviceCode"), "SUCCESS", ip, "roomId=" + roomId);
        return publish(id);
    }

    public Map<String, Object> setEnabled(AuthUser admin, long id, boolean enabled, String ip) {
        Map<String, Object> cur = summary(id);
        db.update("UPDATE devices SET enabled = ?, updated_at = now() WHERE id = ?", enabled, id);
        if (!enabled) connections.disconnect(id);
        audit.log(admin, enabled ? "DEVICE_ENABLE" : "DEVICE_DISABLE", "DEVICE", (String) cur.get("deviceCode"), "SUCCESS", ip, null);
        return publish(id);
    }

    public void delete(AuthUser admin, long id, String ip) {
        Map<String, Object> cur = summary(id);
        connections.disconnect(id);
        db.update("DELETE FROM devices WHERE id = ?", id);
        monitoring.clearLatest(id);
        audit.log(admin, "DEVICE_DELETE", "DEVICE", (String) cur.get("deviceCode"), "SUCCESS", ip, null);
    }

    private Map<String, Object> publish(long id) {
        Map<String, Object> s = summary(id);
        events.toDevice(EventType.DEVICE_UPDATED, id, s);
        return s;
    }

    /** Cập nhật trạng thái thiết bị (do AgentService/Lockdown gọi). */
    public void setStatus(long id, String status) {
        db.update("UPDATE devices SET status = ?, updated_at = now() WHERE id = ?", status, id);
    }

    public void setLocked(long id, boolean locked) {
        db.update("UPDATE devices SET locked = ?, updated_at = now() WHERE id = ?", locked, id);
        events.toDevice(EventType.DEVICE_UPDATED, id, summary(id));
    }

    public void notifyUpdated(long id) { events.toDevice(EventType.DEVICE_UPDATED, id, summary(id)); }

    // ---------- phạm vi thao tác ----------
    public Targets resolveTargets(TargetSpec t) {
        String scope = t == null || t.scope() == null ? "" : t.scope().trim().toUpperCase(Locale.ROOT);
        String base = "SELECT id, device_code, status, enabled, room_id FROM devices WHERE enabled = TRUE";
        switch (scope) {
            case "DEVICE" -> {
                if (t.deviceId() == null) throw ApiException.badRequest("Thiếu deviceId");
                List<Map<String, Object>> d = db.list(base + " AND id = ?", t.deviceId());
                if (d.isEmpty()) throw ApiException.notFound("Thiết bị không tồn tại hoặc đang bị vô hiệu hóa");
                return new Targets("DEVICE:" + d.get(0).get("deviceCode"), d);
            }
            case "ROOM" -> {
                if (t.roomId() == null) throw ApiException.badRequest("Thiếu roomId");
                String name = db.scalar("SELECT name FROM rooms WHERE id = ?", String.class, t.roomId());
                if (name == null) throw ApiException.notFound("Phòng không tồn tại");
                List<Map<String, Object>> d = db.list(base + " AND room_id = ? ORDER BY device_code", t.roomId());
                if (d.isEmpty()) throw ApiException.badRequest("Phòng chưa có thiết bị nào đang hoạt động");
                return new Targets("ROOM:" + name, d);
            }
            case "ALL" -> {
                List<Map<String, Object>> d = db.list(base + " ORDER BY device_code");
                if (d.isEmpty()) throw ApiException.badRequest("Chưa có thiết bị nào");
                return new Targets("ALL", d);
            }
            case "SELECTED" -> {
                if (t.deviceIds() == null || t.deviceIds().isEmpty()) throw ApiException.badRequest("Chưa chọn thiết bị nào");
                if (t.deviceIds().size() > 500) throw ApiException.badRequest("Chọn quá nhiều thiết bị");
                List<Map<String, Object>> d = db.list(base + " AND id IN " + Sql.in(t.deviceIds().size()) + " ORDER BY device_code", t.deviceIds().toArray());
                if (d.isEmpty()) throw ApiException.badRequest("Không có thiết bị hợp lệ trong danh sách đã chọn");
                return new Targets("SELECTED:" + d.size(), d);
            }
            default -> throw ApiException.badRequest("Phạm vi (scope) phải là DEVICE, ROOM, ALL hoặc SELECTED");
        }
    }

    private void requireRoom(long roomId) {
        if (db.count("SELECT COUNT(*) FROM rooms WHERE id = ?", roomId) == 0) throw ApiException.badRequest("Phòng không tồn tại");
    }

    public Map<String, Object> countsByStatus() {
        Map<String, Object> m = new LinkedHashMap<>();
        for (Map<String, Object> r : db.list("SELECT status, COUNT(*) AS total FROM devices WHERE enabled GROUP BY status")) m.put((String) r.get("status"), r.get("total"));
        return m;
    }
}
