package com.lcms.server.agent;

import com.lcms.server.audit.AuditService;
import com.lcms.server.common.Db;
import com.lcms.server.common.Events;
import com.lcms.server.common.Hashes;
import com.lcms.server.device.DeviceService;
import com.lcms.server.exception.ApiException;
import com.lcms.server.monitoring.MonitoringService;
import com.lcms.server.notification.NotificationService;
import com.lcms.server.security.AuthUser;
import com.lcms.server.tcp.connection.ClientConnection;
import com.lcms.server.tcp.connection.ConnectionManager;
import com.lcms.server.tcp.protocol.Envelope;
import com.lcms.server.websocket.event.EventPublisher;
import com.lcms.server.websocket.event.EventType;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;

/**
 * Quản lý Agent: xác thực credential, đăng ký, heartbeat, trạng thái ONLINE → TIMEOUT → OFFLINE, reconnect.
 */
@Service
public class AgentService {
    private static final Logger log = LoggerFactory.getLogger(AgentService.class);
    private final Db db;
    private final DeviceService devices;
    private final MonitoringService monitoring;
    private final NotificationService notifications;
    private final ConnectionManager connections;
    private final EventPublisher events;
    private final ApplicationEventPublisher spring;
    private final AuditService audit;
    private final Set<Long> timedOut = ConcurrentHashMap.newKeySet();
    private final ConcurrentHashMap<Long, Boolean> lockedCache = new ConcurrentHashMap<>();

    public AgentService(Db db, DeviceService devices, MonitoringService monitoring, NotificationService notifications,
                        ConnectionManager connections, EventPublisher events, ApplicationEventPublisher spring, AuditService audit) {
        this.db = db;
        this.devices = devices;
        this.monitoring = monitoring;
        this.notifications = notifications;
        this.connections = connections;
        this.events = events;
        this.spring = spring;
        this.audit = audit;
    }

    public Map<String, Object> findByAgentId(String agentId) {
        if (agentId == null || agentId.isBlank()) return null;
        return db.one("SELECT a.device_id, a.agent_id, a.credential_hash, d.device_code, d.enabled FROM agents a JOIN devices d ON d.id = a.device_id WHERE a.agent_id = ?", agentId);
    }

    /**
     * Tự động đăng ký máy tính mới vào CSDL nếu máy chưa tồn tại (Auto-Enrollment).
     */
    public Map<String, Object> findOrCreateAgent(String agentId, String deviceCode, String credentialHash) {
        Map<String, Object> existing = findByAgentId(agentId);
        if (existing != null) return existing;

        try {
            Long defaultRoomId = db.scalar("SELECT id FROM rooms ORDER BY id ASC LIMIT 1", Long.class);
            Long deviceId = db.scalar("SELECT id FROM devices WHERE device_code = ?", Long.class, deviceCode);
            if (deviceId == null) {
                deviceId = db.insert("INSERT INTO devices (device_code, hostname, room_id, status, locked, enabled) VALUES (?, ?, ?, 'CONNECTING', false, true)",
                        deviceCode, deviceCode, defaultRoomId);
            }
            db.update("INSERT INTO agents (device_id, agent_id, credential_hash, status) VALUES (?, ?, ?, 'OFFLINE') ON CONFLICT (agent_id) DO UPDATE SET credential_hash = EXCLUDED.credential_hash",
                    deviceId, agentId, credentialHash);
            log.info("Auto-registered new agent & device: {} (agentId: {}) into database", deviceCode, agentId);
            return findByAgentId(agentId);
        } catch (Exception e) {
            log.error("Failed to auto-register agent {}: {}", agentId, e.getMessage(), e);
            return null;
        }
    }

    /** OFFLINE → CONNECTING (đã qua AUTH, chờ REGISTER). */
    public void onAuthenticated(ClientConnection conn) {
        devices.setStatus(conn.deviceId(), "CONNECTING");
    }

    /** CONNECTING → ONLINE sau REGISTER. */
    public void onRegister(ClientConnection conn, Map<String, Object> p) {
        long id = conn.deviceId();
        String ip = conn.remoteIp().isBlank() ? str(p.get("ipAddress"), 45) : conn.remoteIp();
        db.update("UPDATE devices SET hostname = COALESCE(?, hostname), ip_address = ?, mac_address = ?, os = ?, architecture = ?, agent_version = ?, "
                        + "uptime_seconds = ?, status = 'ONLINE', last_seen = now(), updated_at = now() WHERE id = ?",
                str(p.get("hostname"), 120), ip, str(p.get("macAddress"), 30), str(p.get("os"), 120), str(p.get("architecture"), 20),
                str(p.get("agentVersion"), 20), p.get("uptimeSeconds") instanceof Number n ? Math.max(0, n.longValue()) : 0L, id);
        db.update("UPDATE agents SET version = ?, status = 'ONLINE', last_error = NULL, last_heartbeat = now(), connected_at = now(), updated_at = now() WHERE device_id = ?",
                str(p.get("agentVersion"), 20), id);
        conn.touchHeartbeat();
        timedOut.remove(id);
        lockedCache.remove(id);
        log.info("Agent online: {} ({})", conn.deviceCode(), ip);
        spring.publishEvent(new Events.DeviceOnline(id, conn.deviceCode()));
        events.toDevice(EventType.DEVICE_ONLINE, id, devices.summary(id));
        notifications.notifyDevice(id, "DEVICE", "Thiết bị online", conn.deviceCode() + " đã kết nối", null);
        audit.log(null, "agent", "AGENT_CONNECTED", "DEVICE", conn.deviceCode(), "SUCCESS", ip, "Agent " + conn.agentId() + " kết nối");
    }

    public void onSystemInfo(ClientConnection conn, Envelope e) {
        Map<String, Object> p = e.payload();
        db.update("UPDATE devices SET hostname = COALESCE(?, hostname), os = COALESCE(?, os), architecture = COALESCE(?, architecture), "
                        + "mac_address = COALESCE(?, mac_address), updated_at = now() WHERE id = ?",
                str(p.get("hostname"), 120), str(p.get("os"), 120), str(p.get("architecture"), 20), str(p.get("macAddress"), 30), conn.deviceId());
        devices.notifyUpdated(conn.deviceId());
    }

    public void onHeartbeat(ClientConnection conn, Envelope e) {
        long id = conn.deviceId();
        conn.touchHeartbeat();
        boolean locked = e.bool("locked", false);
        db.update("UPDATE devices SET last_seen = now(), status = 'ONLINE', locked = ? WHERE id = ?", locked, id);
        db.update("UPDATE agents SET last_heartbeat = now(), status = 'ONLINE' WHERE device_id = ?", id);
        Boolean prev = lockedCache.put(id, locked);
        boolean recovered = timedOut.remove(id);
        if (recovered || (prev != null && prev != locked)) devices.notifyUpdated(id);
    }

    public void onAgentError(ClientConnection conn, String message) {
        db.update("UPDATE agents SET last_error = ?, updated_at = now() WHERE device_id = ?", message.length() > 250 ? message.substring(0, 250) : message, conn.deviceId());
    }

    /** ONLINE → TIMEOUT (do HeartbeatMonitor gọi). */
    public void markTimeout(ClientConnection conn) {
        long id = conn.deviceId();
        if (!timedOut.add(id)) return;
        devices.setStatus(id, "TIMEOUT");
        db.update("UPDATE agents SET last_error = 'Quá thời gian không có heartbeat' WHERE device_id = ?", id);
        devices.notifyUpdated(id);
        log.warn("Agent timeout: {}", conn.deviceCode());
    }

    /** TIMEOUT/ONLINE → OFFLINE. Chỉ gọi khi connection vừa đóng vẫn là connection hiện hành. */
    public void onDisconnected(ClientConnection conn, String reason) {
        long id = conn.deviceId();
        db.update("UPDATE devices SET status = 'OFFLINE', updated_at = now() WHERE id = ?", id);
        db.update("UPDATE agents SET status = 'OFFLINE', disconnected_at = now(), updated_at = now() WHERE device_id = ?", id);
        timedOut.remove(id);
        lockedCache.remove(id);
        log.info("Agent offline: {} ({})", conn.deviceCode(), reason);
        spring.publishEvent(new Events.DeviceOffline(id, conn.deviceCode(), reason));
        events.toDevice(EventType.DEVICE_OFFLINE, id, devices.summary(id));
        notifications.notifyDevice(id, "DEVICE", "Thiết bị offline", conn.deviceCode() + " mất kết nối (" + reason + ")", null);
        audit.log(null, "agent", "AGENT_DISCONNECTED", "DEVICE", conn.deviceCode(), "SUCCESS", conn.remoteIp(), reason);
    }

    // ---------- ADMIN ----------
    public List<Map<String, Object>> list() {
        List<Map<String, Object>> rows = db.list(
                "SELECT a.id, a.agent_id, a.device_id, d.device_code, d.hostname, d.ip_address, d.enabled, r.name AS room_name, a.version, a.status, "
                        + "a.last_error, a.last_heartbeat, a.connected_at, a.disconnected_at FROM agents a JOIN devices d ON d.id = a.device_id "
                        + "LEFT JOIN rooms r ON r.id = d.room_id ORDER BY d.device_code");
        for (Map<String, Object> r : rows) r.put("connected", connections.isOnline(((Number) r.get("deviceId")).longValue()));
        return rows;
    }

    /** Cấp lại credential (secret mới chỉ hiển thị một lần). Agent đang chạy bị ngắt để buộc dùng secret mới. */
    public Map<String, Object> regenerateCredential(AuthUser admin, long deviceId, String ip) {
        Map<String, Object> d = db.one("SELECT d.device_code, a.agent_id FROM devices d JOIN agents a ON a.device_id = d.id WHERE d.id = ?", deviceId);
        if (d == null) throw ApiException.notFound("Không tìm thấy agent của thiết bị này");
        String secret = "sec-" + Hashes.randomHex(16);
        db.update("UPDATE agents SET credential_hash = ?, updated_at = now() WHERE device_id = ?", Hashes.sha256Hex(secret), deviceId);
        connections.disconnect(deviceId);
        audit.log(admin, "AGENT_CREDENTIAL_RESET", "AGENT", (String) d.get("agentId"), "SUCCESS", ip, "Cấp lại credential cho " + d.get("deviceCode"));
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("deviceId", deviceId);
        out.put("deviceCode", d.get("deviceCode"));
        out.put("agentId", d.get("agentId"));
        out.put("agentSecret", secret);
        return out;
    }

    private static String str(Object o, int max) {
        if (o == null) return null;
        String s = o.toString().trim();
        if (s.isEmpty()) return null;
        return s.length() <= max ? s : s.substring(0, max);
    }
}
