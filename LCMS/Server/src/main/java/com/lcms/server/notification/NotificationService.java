package com.lcms.server.notification;

import com.lcms.server.common.Db;
import com.lcms.server.exception.ApiException;
import com.lcms.server.security.AuthUser;
import com.lcms.server.websocket.event.EventPublisher;
import com.lcms.server.websocket.event.EventType;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.stereotype.Service;

/** Thông báo theo từng người nhận (có trạng thái đã đọc). Người nhận: mọi ADMIN + USER có quyền với thiết bị. */
@Service
public class NotificationService {
    private final Db db;
    private final EventPublisher events;

    public NotificationService(Db db, EventPublisher events) {
        this.db = db;
        this.events = events;
    }

    public void notifyDevice(Long deviceId, String type, String title, String message, Long alertId) {
        List<Long> recipients = deviceId == null
                ? db.jdbc().queryForList("SELECT id FROM users WHERE status='ACTIVE' AND role='ADMIN'", Long.class)
                : db.jdbc().queryForList(
                "SELECT u.id FROM users u WHERE u.status='ACTIVE' AND (u.role='ADMIN' OR EXISTS ("
                        + "SELECT 1 FROM user_permissions p JOIN devices d ON d.id = ? WHERE p.user_id = u.id AND (p.device_id = d.id OR p.room_id = d.room_id)))",
                Long.class, deviceId);
        for (Long uid : recipients) create(uid, type, title, message, deviceId, alertId);
    }

    public void create(long userId, String type, String title, String message, Long deviceId, Long alertId) {
        long id = db.insert("INSERT INTO notifications (user_id, type, title, message, device_id, alert_id) VALUES (?,?,?,?,?,?)",
                userId, type, clip(title, 150), clip(message, 500), deviceId, alertId);
        Map<String, Object> n = new LinkedHashMap<>();
        n.put("id", id);
        n.put("type", type);
        n.put("title", title);
        n.put("message", message);
        n.put("deviceId", deviceId);
        n.put("alertId", alertId);
        n.put("isRead", false);
        n.put("createdAt", Instant.now());
        events.toUser(userId, EventType.NOTIFICATION_CREATED, n);
    }

    public Map<String, Object> list(AuthUser u, boolean unreadOnly, int limit) {
        List<Map<String, Object>> items = db.list(
                "SELECT n.id, n.type, n.title, n.message, n.device_id, d.device_code, n.alert_id, n.is_read, n.created_at "
                        + "FROM notifications n LEFT JOIN devices d ON d.id = n.device_id WHERE n.user_id = ?"
                        + (unreadOnly ? " AND n.is_read = FALSE" : "") + " ORDER BY n.created_at DESC, n.id DESC LIMIT ?",
                u.id(), limit);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("items", items);
        out.put("unread", unreadCount(u));
        return out;
    }

    public long unreadCount(AuthUser u) {
        return db.count("SELECT COUNT(*) FROM notifications WHERE user_id = ? AND is_read = FALSE", u.id());
    }

    public void markRead(AuthUser u, long id) {
        int n = db.update("UPDATE notifications SET is_read = TRUE WHERE id = ? AND user_id = ?", id, u.id());
        if (n == 0) throw ApiException.notFound("Không tìm thấy thông báo");
    }

    public void markAllRead(AuthUser u) { db.update("UPDATE notifications SET is_read = TRUE WHERE user_id = ? AND is_read = FALSE", u.id()); }

    private static String clip(String s, int max) { return s == null ? "" : (s.length() <= max ? s : s.substring(0, max)); }
}
