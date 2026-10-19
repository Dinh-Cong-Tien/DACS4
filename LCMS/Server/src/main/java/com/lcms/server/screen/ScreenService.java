package com.lcms.server.screen;

import com.lcms.server.audit.AuditService;
import com.lcms.server.command.CommandService;
import com.lcms.server.common.Db;
import com.lcms.server.common.Events;
import com.lcms.server.config.SystemSettings;
import com.lcms.server.device.DeviceService;
import com.lcms.server.exception.ApiException;
import com.lcms.server.security.PermissionService;
import com.lcms.server.tcp.connection.ConnectionManager;
import com.lcms.server.websocket.event.EventPublisher;
import com.lcms.server.websocket.event.EventType;
import com.lcms.server.websocket.handler.WsClient;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Service;

/**
 * Remote View. Browser → (WS) subscribe → Server → (TCP VIEW_SCREEN) → Agent → SCREEN_FRAME → Server → (WS) → Browser.
 * Grid: ảnh nhỏ, FPS thấp. Focus: ảnh lớn, FPS cao. Nếu có ít nhất một người xem Focus thì Agent stream ở chế độ Focus.
 * Không còn ai xem → STOP_VIEW. Quyền xem được kiểm tra ở đây (không chỉ ở UI).
 */
@Service
public class ScreenService {
    private record Sub(WsClient client, String mode, long sessionId) { }

    private final ConcurrentHashMap<Long, ConcurrentHashMap<String, Sub>> subs = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<Long, String> streaming = new ConcurrentHashMap<>();
    private final Db db;
    private final PermissionService perms;
    private final ConnectionManager connections;
    private final DeviceService devices;
    private final CommandService commands;
    private final EventPublisher events;
    private final AuditService audit;
    private final SystemSettings settings;

    public ScreenService(Db db, PermissionService perms, ConnectionManager connections, DeviceService devices,
                         CommandService commands, EventPublisher events, AuditService audit, SystemSettings settings) {
        this.db = db;
        this.perms = perms;
        this.connections = connections;
        this.devices = devices;
        this.commands = commands;
        this.events = events;
        this.audit = audit;
        this.settings = settings;
    }

    public synchronized void subscribe(WsClient c, long deviceId, String modeRaw) {
        if (deviceId <= 0) throw ApiException.badRequest("Thiếu deviceId");
        String mode = "GRID".equalsIgnoreCase(modeRaw) ? "GRID" : "FOCUS";
        perms.requireScreen(c.user(), deviceId);
        Map<String, Object> dev = devices.summary(deviceId);
        if (!Boolean.TRUE.equals(dev.get("enabled"))) throw ApiException.conflict("Thiết bị đang bị vô hiệu hóa");
        if (connections.get(deviceId) == null) throw ApiException.conflict("Thiết bị " + dev.get("deviceCode") + " đang offline");

        ConcurrentHashMap<String, Sub> map = subs.computeIfAbsent(deviceId, k -> new ConcurrentHashMap<>());
        Sub old = map.get(c.id());
        long sid;
        if (old == null) {
            sid = db.insert("INSERT INTO view_sessions (user_id, device_id, mode) VALUES (?,?,?)", c.user().id(), deviceId, mode);
            audit.log(c.user(), "VIEW_SCREEN", "DEVICE", (String) dev.get("deviceCode"), "SUCCESS", null, "Xem màn hình (" + mode + ")");
        } else {
            sid = old.sessionId();
            if (!old.mode().equals(mode)) db.update("UPDATE view_sessions SET mode = ? WHERE id = ?", mode, sid);
        }
        map.put(c.id(), new Sub(c, mode, sid));
        applyStream(deviceId, c, dev);
        // Nếu lệnh VIEW_SCREEN thất bại ngay (ví dụ thiết bị vừa offline) thì failAll đã gỡ nhóm này - không báo ACTIVE nữa.
        if (subs.get(deviceId) != map) return;
        notifyClient(c, deviceId, sid, "ACTIVE", "Đang xem " + dev.get("deviceCode"));
    }

    public synchronized void unsubscribe(WsClient c, long deviceId) {
        ConcurrentHashMap<String, Sub> map = subs.get(deviceId);
        if (map == null) return;
        Sub s = map.remove(c.id());
        if (s == null) return;
        endSession(s.sessionId(), "ENDED");
        applyStream(deviceId, c, null);
    }

    public synchronized void unsubscribeAll(WsClient c) {
        for (Long deviceId : new ArrayList<>(subs.keySet())) unsubscribe(c, deviceId);
    }

    public synchronized void forceEnd(long sessionId) {
        for (Map.Entry<Long, ConcurrentHashMap<String, Sub>> e : subs.entrySet()) {
            for (Sub s : new ArrayList<>(e.getValue().values())) {
                if (s.sessionId() == sessionId) {
                    e.getValue().remove(s.client().id());
                    endSession(sessionId, "ENDED");
                    notifyClient(s.client(), e.getKey(), sessionId, "ENDED", "Admin kết thúc phiên xem");
                    applyStream(e.getKey(), s.client(), null);
                    return;
                }
            }
        }
        endSession(sessionId, "ENDED");
    }

    @FunctionalInterface
    public interface DesktopFrameListener {
        void onFrame(long deviceId, int width, int height, String base64Jpeg);
    }

    private final ConcurrentHashMap<Long, java.util.concurrent.CopyOnWriteArrayList<DesktopFrameListener>> desktopListeners = new ConcurrentHashMap<>();

    public void addDesktopListener(long deviceId, DesktopFrameListener listener) {
        desktopListeners.computeIfAbsent(deviceId, k -> new java.util.concurrent.CopyOnWriteArrayList<>()).add(listener);
        startDesktopStream(deviceId);
    }

    public void removeDesktopListener(long deviceId, DesktopFrameListener listener) {
        var list = desktopListeners.get(deviceId);
        if (list != null) {
            list.remove(listener);
            if (list.isEmpty()) {
                desktopListeners.remove(deviceId);
                stopDesktopStream(deviceId);
            }
        }
    }

    public synchronized void startDesktopStream(long deviceId) {
        if (connections.get(deviceId) == null) return;
        Map<String, Object> dev = devices.summary(deviceId);
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("mode", "FOCUS");
        payload.put("fps", 10);
        payload.put("width", 1280);
        payload.put("quality", 0.65);
        try {
            commands.dispatchOne(null, "VIEW_SCREEN", new CommandService.Target(deviceId, (String) dev.get("deviceCode"), true), payload, "127.0.0.1");
            streaming.put(deviceId, "FOCUS");
        } catch (Exception ignored) {}
    }

    public synchronized void stopDesktopStream(long deviceId) {
        ConcurrentHashMap<String, Sub> map = subs.get(deviceId);
        if ((map == null || map.isEmpty()) && !desktopListeners.containsKey(deviceId)) {
            streaming.remove(deviceId);
            if (connections.get(deviceId) != null) {
                Map<String, Object> dev = devices.summary(deviceId);
                try {
                    commands.dispatchOne(null, "STOP_VIEW", new CommandService.Target(deviceId, (String) dev.get("deviceCode"), true), Map.of(), "127.0.0.1");
                } catch (Exception ignored) {}
            }
        }
    }

    /** Frame từ Agent → chuyển cho Desktop Swing listeners và Web subscribers. */
    public void onFrame(long deviceId, Map<String, Object> p) {
        Object data = p.get("data");
        if (!(data instanceof String s) || s.isEmpty() || s.length() > 6_000_000) return;

        var dls = desktopListeners.get(deviceId);
        if (dls != null && !dls.isEmpty()) {
            int w = p.get("width") instanceof Number n ? n.intValue() : 0;
            int h = p.get("height") instanceof Number n ? n.intValue() : 0;
            for (DesktopFrameListener dl : dls) {
                try {
                    dl.onFrame(deviceId, w, h, s);
                } catch (Exception ignored) {}
            }
        }

        ConcurrentHashMap<String, Sub> map = subs.get(deviceId);
        if (map == null || map.isEmpty()) return;
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("deviceId", deviceId);
        m.put("mode", p.getOrDefault("mode", "FOCUS"));
        m.put("width", p.getOrDefault("width", 0));
        m.put("height", p.getOrDefault("height", 0));
        m.put("seq", p.getOrDefault("seq", 0));
        m.put("data", s);
        m.put("serverTime", Instant.now().toEpochMilli());
        String json = events.serialize(EventType.SCREEN_FRAME, m);
        if (json == null) return;
        for (Sub sub : map.values()) {
            if (sub.client().isOpen()) sub.client().sendDroppable(json);
        }
    }

    public int viewerCount(long deviceId) {
        ConcurrentHashMap<String, Sub> map = subs.get(deviceId);
        return map == null ? 0 : map.size();
    }

    private void applyStream(long deviceId, WsClient by, Map<String, Object> devOrNull) {
        ConcurrentHashMap<String, Sub> map = subs.get(deviceId);
        boolean empty = map == null || map.isEmpty();
        if (empty) {
            subs.remove(deviceId);
            if (streaming.remove(deviceId) != null && connections.get(deviceId) != null) {
                Map<String, Object> dev = devOrNull != null ? devOrNull : devices.summary(deviceId);
                try {
                    commands.dispatchOne(null, "STOP_VIEW", new CommandService.Target(deviceId, (String) dev.get("deviceCode"), true), Map.of(), null);
                } catch (Exception ignored) { }
            }
            return;
        }
        String desired = map.values().stream().anyMatch(s -> "FOCUS".equals(s.mode())) ? "FOCUS" : "GRID";
        if (desired.equals(streaming.get(deviceId))) return;
        Map<String, Object> dev = devOrNull != null ? devOrNull : devices.summary(deviceId);
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("mode", desired);
        if ("GRID".equals(desired)) {
            payload.put("fps", settings.getInt("screen.grid.fps", 1));
            payload.put("width", settings.getInt("screen.grid.width", 320));
            payload.put("quality", 0.5);
        } else {
            payload.put("fps", settings.getInt("screen.focus.fps", 8));
            payload.put("width", settings.getInt("screen.focus.width", 1280));
            payload.put("quality", 0.65);
        }
        streaming.put(deviceId, desired);
        commands.dispatchOne(by.user(), "VIEW_SCREEN", new CommandService.Target(deviceId, (String) dev.get("deviceCode"), true), payload, null);
    }

    private void endSession(long sessionId, String status) {
        db.update("UPDATE view_sessions SET status = ?, ended_at = now() WHERE id = ? AND status = 'ACTIVE'", status, sessionId);
    }

    private void notifyClient(WsClient c, long deviceId, long sessionId, String state, String message) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("kind", "VIEW");
        m.put("deviceId", deviceId);
        m.put("sessionId", sessionId);
        m.put("state", state);
        m.put("message", message);
        events.toClient(c, EventType.SESSION_UPDATED, m);
    }

    private synchronized void failAll(long deviceId, String state, String message) {
        ConcurrentHashMap<String, Sub> map = subs.remove(deviceId);
        streaming.remove(deviceId);
        if (map == null) return;
        for (Sub s : map.values()) {
            endSession(s.sessionId(), "FAILED");
            notifyClient(s.client(), deviceId, s.sessionId(), state, message);
        }
    }

    @EventListener
    public void onCommandCompleted(Events.CommandCompleted e) {
        if ("VIEW_SCREEN".equals(e.type()) && ("FAILED".equals(e.status()) || "TIMEOUT".equals(e.status()))) {
            failAll(e.deviceId(), "FAILED", e.message() == null ? "Agent không gửi được màn hình" : e.message());
        }
    }

    @EventListener
    public void onDeviceOffline(Events.DeviceOffline e) { failAll(e.deviceId(), "DEVICE_OFFLINE", "Thiết bị " + e.deviceCode() + " đã offline"); }

    public List<Long> streamingDevices() { return new ArrayList<>(streaming.keySet()); }
}
