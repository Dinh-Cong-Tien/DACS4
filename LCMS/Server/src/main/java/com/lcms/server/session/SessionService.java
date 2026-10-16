package com.lcms.server.session;

import com.lcms.server.audit.AuditService;
import com.lcms.server.common.Db;
import com.lcms.server.config.DatabaseInitializer;
import com.lcms.server.control.ControlService;
import com.lcms.server.exception.ApiException;
import com.lcms.server.screen.ScreenService;
import com.lcms.server.broadcast.BroadcastService;
import com.lcms.server.security.AuthUser;
import jakarta.annotation.PostConstruct;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.stereotype.Service;

/** Quản lý các loại phiên: View / Control / Broadcast / Login (auth_sessions). */
@Service
public class SessionService {
    private final Db db;
    private final ScreenService screens;
    private final ControlService controls;
    private final BroadcastService broadcasts;
    private final AuditService audit;

    public SessionService(DatabaseInitializer init, Db db, ScreenService screens, ControlService controls, BroadcastService broadcasts, AuditService audit) {
        this.db = db;
        this.screens = screens;
        this.controls = controls;
        this.broadcasts = broadcasts;
        this.audit = audit;
    }

    /** Server vừa khởi động nên mọi phiên còn ACTIVE trong database đều đã chết. */
    @PostConstruct
    public void closeStale() {
        db.update("UPDATE view_sessions SET status = 'ENDED', ended_at = now() WHERE status = 'ACTIVE'");
        db.update("UPDATE control_sessions SET status = 'ENDED', ended_at = now(), result = 'Server khởi động lại' WHERE status = 'ACTIVE'");
        db.update("UPDATE broadcast_sessions SET status = 'ENDED', ended_at = now() WHERE status = 'ACTIVE'");
    }

    public Map<String, Object> overview(String status, int limit) {
        String where = status == null || status.isBlank() ? "" : " WHERE s.status = '" + sanitize(status) + "'";
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("view", db.list("SELECT s.id, s.user_id, u.username, s.device_id, d.device_code, s.mode, s.status, s.started_at, s.ended_at FROM view_sessions s "
                + "JOIN users u ON u.id = s.user_id JOIN devices d ON d.id = s.device_id" + where + " ORDER BY s.started_at DESC LIMIT ?", limit));
        out.put("control", db.list("SELECT s.id, s.user_id, u.username, s.device_id, d.device_code, s.status, s.result, s.started_at, s.ended_at FROM control_sessions s "
                + "JOIN users u ON u.id = s.user_id JOIN devices d ON d.id = s.device_id" + where + " ORDER BY s.started_at DESC LIMIT ?", limit));
        out.put("broadcast", db.list("SELECT s.id, s.user_id, u.username, s.target_scope, s.target_count, s.status, s.started_at, s.ended_at FROM broadcast_sessions s "
                + "JOIN users u ON u.id = s.user_id" + where + " ORDER BY s.started_at DESC LIMIT ?", limit));
        out.put("login", db.list("SELECT s.id, s.user_id, u.username, u.role, s.ip_address, s.user_agent, s.created_at, s.expires_at FROM auth_sessions s "
                + "JOIN users u ON u.id = s.user_id WHERE s.revoked = FALSE AND s.expires_at > now() ORDER BY s.created_at DESC LIMIT ?", limit));
        return out;
    }

    public void endSession(AuthUser admin, String kind, long id, String ip) {
        switch (kind.toLowerCase()) {
            case "view" -> screens.forceEnd(id);
            case "control" -> controls.forceEnd(id);
            case "broadcast" -> {
                if (broadcasts.state().get("sessionId") instanceof Number n && n.longValue() == id) broadcasts.stop(admin, ip);
                else db.update("UPDATE broadcast_sessions SET status = 'ENDED', ended_at = now() WHERE id = ? AND status = 'ACTIVE'", id);
            }
            case "login" -> {
                int n = db.update("UPDATE auth_sessions SET revoked = TRUE WHERE id = ?", id);
                if (n == 0) throw ApiException.notFound("Không tìm thấy phiên đăng nhập");
            }
            default -> throw ApiException.badRequest("Loại phiên không hợp lệ");
        }
        audit.log(admin, "SESSION_END", kind.toUpperCase(), String.valueOf(id), "SUCCESS", ip, "Admin kết thúc phiên " + kind);
    }

    public List<Map<String, Object>> deviceViewHistory(long deviceId, int limit) {
        return db.list("SELECT s.id, u.username, s.mode, s.status, s.started_at, s.ended_at FROM view_sessions s JOIN users u ON u.id = s.user_id "
                + "WHERE s.device_id = ? ORDER BY s.started_at DESC LIMIT ?", deviceId, limit);
    }

    private static String sanitize(String s) {
        String u = s.trim().toUpperCase();
        return switch (u) { case "ACTIVE", "ENDED", "FAILED" -> u; default -> "ACTIVE"; };
    }
}
