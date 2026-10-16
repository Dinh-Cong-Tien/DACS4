package com.lcms.server.broadcast;

import com.fasterxml.jackson.databind.JsonNode;
import com.lcms.server.command.CommandService;
import com.lcms.server.command.TargetMapper;
import com.lcms.server.common.Db;
import com.lcms.server.common.Sql;
import com.lcms.server.device.DeviceService;
import com.lcms.server.device.TargetSpec;
import com.lcms.server.exception.ApiException;
import com.lcms.server.security.AuthUser;
import com.lcms.server.tcp.connection.ClientConnection;
import com.lcms.server.tcp.connection.ConnectionManager;
import com.lcms.server.tcp.protocol.Envelope;
import com.lcms.server.tcp.protocol.MessageType;
import com.lcms.server.websocket.event.EventPublisher;
import com.lcms.server.websocket.event.EventType;
import com.lcms.server.websocket.handler.WsClient;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.stereotype.Service;

/**
 * Broadcast màn hình Admin tới nhiều máy. Admin Screen (getDisplayMedia ở trình duyệt) → nén JPEG → WebSocket → Server →
 * TCP BROADCAST_FRAME → các Agent đích → hiển thị. Tại một thời điểm chỉ có một phiên broadcast.
 */
@Service
public class BroadcastService {
    private static final long MIN_FRAME_INTERVAL_MS = 80;
    private static final int MAX_FRAME_CHARS = 3_000_000;

    private record Active(long sessionId, long userId, String username, String scope, List<Long> deviceIds, Instant startedAt) { }

    private final Db db;
    private final DeviceService devices;
    private final CommandService commands;
    private final ConnectionManager connections;
    private final EventPublisher events;
    private volatile Active active;
    private volatile String captureClientId;
    private volatile long lastFrameAt;
    private volatile long frames;

    public BroadcastService(Db db, DeviceService devices, CommandService commands, ConnectionManager connections, EventPublisher events) {
        this.db = db;
        this.devices = devices;
        this.commands = commands;
        this.connections = connections;
        this.events = events;
    }

    public synchronized Map<String, Object> start(AuthUser admin, TargetSpec spec, String title, String ip) {
        if (active != null) throw ApiException.conflict("Đang có một phiên broadcast (của " + active.username() + "). Hãy dừng trước khi bắt đầu phiên mới.");
        DeviceService.Targets t = devices.resolveTargets(spec);
        long online = t.devices().stream().filter(d -> connections.isOnline(((Number) d.get("id")).longValue())).count();
        if (online == 0) throw ApiException.conflict("Không có thiết bị đích nào đang online");
        long sid = db.insert("INSERT INTO broadcast_sessions (user_id, target_scope, target_count) VALUES (?,?,?)", admin.id(), t.label(), (int) online);
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("title", title == null || title.isBlank() ? "Broadcast từ quản trị viên" : title.trim());
        Map<String, Object> result = commands.dispatch(admin, "BROADCAST_START", t.label(), TargetMapper.of(t), "BROADCAST_START", payload, ip);
        List<Long> ids = new ArrayList<>();
        for (Map<String, Object> d : t.devices()) ids.add(((Number) d.get("id")).longValue());
        active = new Active(sid, admin.id(), admin.username(), t.label(), ids, Instant.now());
        captureClientId = null;
        frames = 0;
        publishState();
        Map<String, Object> out = new LinkedHashMap<>(state());
        out.put("command", result);
        return out;
    }

    public synchronized Map<String, Object> stop(AuthUser admin, String ip) {
        Active a = active;
        if (a == null) throw ApiException.conflict("Hiện không có phiên broadcast nào");
        if (!admin.isAdmin()) throw ApiException.forbidden("Chỉ ADMIN mới được dừng broadcast");
        Map<String, Object> result = null;
        List<Map<String, Object>> online = new ArrayList<>();
        if (!a.deviceIds().isEmpty()) {
            List<Map<String, Object>> rows = db.list("SELECT id, device_code, enabled FROM devices WHERE id IN " + Sql.in(a.deviceIds().size()), a.deviceIds().toArray());
            for (Map<String, Object> r : rows) if (connections.isOnline(((Number) r.get("id")).longValue())) online.add(r);
        }
        if (!online.isEmpty()) result = commands.dispatch(admin, "BROADCAST_STOP", a.scope(), TargetMapper.of(online), "BROADCAST_STOP", Map.of(), ip);
        db.update("UPDATE broadcast_sessions SET status = 'ENDED', ended_at = now() WHERE id = ? AND status = 'ACTIVE'", a.sessionId());
        active = null;
        captureClientId = null;
        publishState();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("active", false);
        out.put("framesSent", frames);
        out.put("command", result);
        return out;
    }

    /** Frame từ trình duyệt của Admin. Chỉ chủ phiên mới được gửi; mọi frame vượt tần suất/kích thước bị bỏ. */
    public void frame(WsClient c, JsonNode n) {
        Active a = active;
        if (!c.user().isAdmin()) throw ApiException.forbidden("Chỉ ADMIN mới được broadcast");
        if (a == null) throw ApiException.conflict("Chưa có phiên broadcast - hãy bắt đầu trước");
        if (a.userId() != c.user().id()) throw ApiException.forbidden("Phiên broadcast thuộc về " + a.username());
        if (captureClientId == null) captureClientId = c.id();
        if (!c.id().equals(captureClientId)) return;
        long now = System.currentTimeMillis();
        if (now - lastFrameAt < MIN_FRAME_INTERVAL_MS) return;
        String data = n.path("data").asText("");
        if (data.isEmpty() || data.length() > MAX_FRAME_CHARS) return;
        lastFrameAt = now;
        frames++;
        for (Long id : a.deviceIds()) {
            ClientConnection conn = connections.get(id);
            if (conn == null) continue;
            Map<String, Object> p = new LinkedHashMap<>();
            p.put("width", n.path("width").asInt(0));
            p.put("height", n.path("height").asInt(0));
            p.put("data", data);
            conn.send(Envelope.of(MessageType.BROADCAST_FRAME, conn.deviceCode(), null, p), true);
        }
    }

    /** Trình duyệt đang chia sẻ màn hình bị đóng → dừng phiên broadcast. */
    public void onClientDisconnected(WsClient c) {
        Active a = active;
        if (a != null && c.id().equals(captureClientId)) {
            try {
                stop(new AuthUser(a.userId(), a.username(), "ADMIN", ""), null);
            } catch (Exception ignored) { }
        }
    }

    public Map<String, Object> state() {
        Active a = active;
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("active", a != null);
        if (a != null) {
            m.put("sessionId", a.sessionId());
            m.put("userId", a.userId());
            m.put("username", a.username());
            m.put("scope", a.scope());
            m.put("targetCount", a.deviceIds().size());
            m.put("startedAt", a.startedAt());
            m.put("frames", frames);
        }
        return m;
    }

    private void publishState() { events.toAdmins(EventType.BROADCAST_STATE, state()); }
}
