package com.lcms.server.control;

import com.fasterxml.jackson.databind.JsonNode;
import com.lcms.server.audit.AuditService;
import com.lcms.server.command.CommandService;
import com.lcms.server.command.TargetMapper;
import com.lcms.server.common.Db;
import com.lcms.server.common.Events;
import com.lcms.server.device.DeviceService;
import com.lcms.server.exception.ApiException;
import com.lcms.server.tcp.connection.ClientConnection;
import com.lcms.server.tcp.connection.ConnectionManager;
import com.lcms.server.tcp.protocol.Envelope;
import com.lcms.server.tcp.protocol.MessageType;
import com.lcms.server.websocket.event.EventPublisher;
import com.lcms.server.websocket.event.EventType;
import com.lcms.server.websocket.handler.WsClient;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Service;

/**
 * Remote Control (chỉ ADMIN). Control Session: authorization → start → active → stop → result → audit.
 * Mỗi thiết bị chỉ có một người điều khiển tại một thời điểm.
 */
@Service
public class ControlService {
    private record Active(String clientId, long userId, String username, long sessionId) { }

    private final ConcurrentHashMap<Long, Active> active = new ConcurrentHashMap<>();
    private final Db db;
    private final ConnectionManager connections;
    private final DeviceService devices;
    private final CommandService commands;
    private final EventPublisher events;
    private final AuditService audit;

    public ControlService(Db db, ConnectionManager connections, DeviceService devices, CommandService commands,
                          EventPublisher events, AuditService audit) {
        this.db = db;
        this.connections = connections;
        this.devices = devices;
        this.commands = commands;
        this.events = events;
        this.audit = audit;
    }

    public synchronized void start(WsClient c, long deviceId) {
        if (!c.user().isAdmin() && !c.user().isTeacher()) throw ApiException.forbidden("Chỉ Quản trị viên và Giảng viên mới được điều khiển từ xa");
        if (deviceId <= 0) throw ApiException.badRequest("Thiếu deviceId");
        Map<String, Object> dev = devices.summary(deviceId);
        if (!Boolean.TRUE.equals(dev.get("enabled"))) throw ApiException.conflict("Thiết bị đang bị vô hiệu hóa");
        if (connections.get(deviceId) == null) throw ApiException.conflict("Thiết bị đang offline");
        Active cur = active.get(deviceId);
        if (cur != null) {
            if (cur.clientId().equals(c.id())) return;
            throw ApiException.conflict("Thiết bị đang được " + cur.username() + " điều khiển");
        }
        long sid = db.insert("INSERT INTO control_sessions (user_id, device_id) VALUES (?,?)", c.user().id(), deviceId);
        active.put(deviceId, new Active(c.id(), c.user().id(), c.user().username(), sid));
        String code = (String) dev.get("deviceCode");
        commands.dispatchOne(c.user(), "CONTROL_REQUEST", new CommandService.Target(deviceId, code, true), Map.of("action", "START"), null);
        audit.log(c.user(), "CONTROL_START", "DEVICE", code, "SUCCESS", null, "Bắt đầu phiên điều khiển #" + sid);
        notify(c.user().id(), deviceId, sid, "ACTIVE", "Đang điều khiển " + code);
    }

    public void stop(WsClient c, long deviceId) {
        Active a = active.get(deviceId);
        if (a == null) return;
        if (!a.clientId().equals(c.id()) && !c.user().isAdmin() && !c.user().isTeacher()) throw ApiException.forbidden("Bạn không sở hữu phiên điều khiển này");
        end(deviceId, "ENDED", "Kết thúc phiên điều khiển từ xa", true);
    }

    public void forceEnd(long sessionId) {
        for (Map.Entry<Long, Active> e : active.entrySet()) {
            if (e.getValue().sessionId() == sessionId) {
                end(e.getKey(), "ENDED", "Admin hệ thống kết thúc phiên", true);
                return;
            }
        }
        db.update("UPDATE control_sessions SET status = 'ENDED', ended_at = now(), result = 'Đóng thủ công' WHERE id = ? AND status = 'ACTIVE'", sessionId);
    }

    public void mouse(WsClient c, long deviceId, JsonNode n) {
        ClientConnection conn = owned(c, deviceId);
        if (conn == null) return;
        Map<String, Object> p = new LinkedHashMap<>();
        p.put("action", n.path("op").asText("move"));
        p.put("x", n.path("x").asDouble(0));
        p.put("y", n.path("y").asDouble(0));
        p.put("button", n.path("button").asInt(0));
        p.put("delta", n.path("delta").asInt(0));
        conn.send(Envelope.of(MessageType.MOUSE_EVENT, conn.deviceCode(), null, p), true);
    }

    public void key(WsClient c, long deviceId, JsonNode n) {
        ClientConnection conn = owned(c, deviceId);
        if (conn == null) return;
        Map<String, Object> p = new LinkedHashMap<>();
        p.put("action", n.path("op").asText("down"));
        p.put("keyCode", n.path("keyCode").asInt(0));
        conn.send(Envelope.of(MessageType.KEYBOARD_EVENT, conn.deviceCode(), null, p), true);
    }

    /** Chỉ chủ phiên điều khiển (đúng WebSocket đã bắt đầu) mới được gửi sự kiện chuột/phím. */
    private ClientConnection owned(WsClient c, long deviceId) {
        if (!c.user().isAdmin() && !c.user().isTeacher()) throw ApiException.forbidden("Chỉ Quản trị viên và Giảng viên mới được điều khiển từ xa");
        Active a = active.get(deviceId);
        if (a == null || !a.clientId().equals(c.id())) return null;
        return connections.get(deviceId);
    }

    public void endAll(WsClient c) {
        List<Long> mine = new ArrayList<>();
        for (Map.Entry<Long, Active> e : active.entrySet()) if (e.getValue().clientId().equals(c.id())) mine.add(e.getKey());
        for (Long id : mine) end(id, "ENDED", "Mất kết nối Dashboard", true);
    }

    public List<Map<String, Object>> activeSessions() {
        List<Map<String, Object>> out = new ArrayList<>();
        for (Map.Entry<Long, Active> e : active.entrySet()) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("deviceId", e.getKey());
            m.put("sessionId", e.getValue().sessionId());
            m.put("username", e.getValue().username());
            out.add(m);
        }
        return out;
    }

    private synchronized void end(long deviceId, String status, String result, boolean sendStop) {
        Active a = active.remove(deviceId);
        if (a == null) return;
        db.update("UPDATE control_sessions SET status = ?, ended_at = now(), result = ? WHERE id = ? AND status = 'ACTIVE'", status, result, a.sessionId());
        Map<String, Object> dev = devices.summary(deviceId);
        String code = (String) dev.get("deviceCode");
        if (sendStop && connections.get(deviceId) != null) {
            try {
                var admin = new com.lcms.server.security.AuthUser(a.userId(), a.username(), "ADMIN", "");
                commands.dispatch(admin, "CONTROL_REQUEST", "DEVICE:" + code, TargetMapper.of(List.of(dev)), "CONTROL_REQUEST", Map.of("action", "STOP"), null);
            } catch (Exception ignored) { }
        }
        audit.log(a.userId(), a.username(), "CONTROL_STOP", "DEVICE", code, "FAILED".equals(status) ? "FAILED" : "SUCCESS", null, result + " (phiên #" + a.sessionId() + ")");
        notify(a.userId(), deviceId, a.sessionId(), status, result);
    }

    private void notify(long userId, long deviceId, long sessionId, String state, String message) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("kind", "CONTROL");
        m.put("deviceId", deviceId);
        m.put("sessionId", sessionId);
        m.put("state", state);
        m.put("message", message);
        events.toUser(userId, EventType.SESSION_UPDATED, m);
        events.toAdmins(EventType.SESSION_UPDATED, m);
    }

    @EventListener
    public void onCommandCompleted(Events.CommandCompleted e) {
        if (!"CONTROL_REQUEST".equals(e.type())) return;
        if (("FAILED".equals(e.status()) || "TIMEOUT".equals(e.status())) && active.containsKey(e.deviceId())) {
            end(e.deviceId(), "FAILED", "Agent không bắt đầu được điều khiển: " + (e.message() == null ? e.errorCode() : e.message()), false);
        }
    }

    @EventListener
    public void onDeviceOffline(Events.DeviceOffline e) {
        if (active.containsKey(e.deviceId())) end(e.deviceId(), "FAILED", "Thiết bị mất kết nối", false);
    }
}
