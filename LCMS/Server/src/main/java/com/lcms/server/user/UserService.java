package com.lcms.server.user;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.lcms.server.audit.AuditService;
import com.lcms.server.common.Check;
import com.lcms.server.common.Db;
import com.lcms.server.exception.ApiException;
import com.lcms.server.security.AuthUser;
import com.lcms.server.security.PasswordService;
import com.lcms.server.websocket.handler.WsSessionRegistry;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class UserService {
    private static final Set<String> ROLES = Set.of("ADMIN", "USER");
    private static final Set<String> STATUSES = Set.of("ACTIVE", "DISABLED");
    private static final Set<String> ACTIVITY_ACTIONS = Set.of("LOGIN", "LOGOUT", "VIEW_DEVICE", "VIEW_SCREEN", "VIEW_ALERT", "PASSWORD_CHANGE");
    private static final String COLS = "id, username, email, full_name, role, status, avatar_url, created_at, updated_at, last_login";
    private final Db db;
    private final PasswordService passwords;
    private final AuditService audit;
    private final ObjectMapper mapper;
    private final WsSessionRegistry wsRegistry;

    public UserService(Db db, PasswordService passwords, AuditService audit, ObjectMapper mapper, WsSessionRegistry wsRegistry) {
        this.db = db;
        this.passwords = passwords;
        this.audit = audit;
        this.mapper = mapper;
        this.wsRegistry = wsRegistry;
    }

    public record CreateUser(String username, String email, String password, String fullName, String role) { }

    public record UpdateUser(String email, String fullName, String role, String status) { }

    public record Grant(Long deviceId, Long roomId, Boolean canViewScreen) { }

    // ---------- ADMIN ----------
    public List<Map<String, Object>> list(String q, String role, String status) {
        StringBuilder where = new StringBuilder(" WHERE 1=1");
        List<Object> args = new ArrayList<>();
        if (q != null && !q.isBlank()) {
            where.append(" AND (LOWER(username) LIKE ? OR LOWER(email) LIKE ? OR LOWER(full_name) LIKE ?)");
            String like = "%" + q.trim().toLowerCase() + "%";
            args.add(like); args.add(like); args.add(like);
        }
        if (role != null && !role.isBlank()) { where.append(" AND role = ?"); args.add(role.toUpperCase()); }
        if (status != null && !status.isBlank()) { where.append(" AND status = ?"); args.add(status.toUpperCase()); }
        return db.list("SELECT " + COLS + " FROM users" + where + " ORDER BY username", args.toArray());
    }

    public Map<String, Object> get(long id) {
        Map<String, Object> u = db.one("SELECT " + COLS + " FROM users WHERE id = ?", id);
        if (u == null) throw ApiException.notFound("Không tìm thấy người dùng");
        return u;
    }

    public Map<String, Object> create(AuthUser admin, CreateUser r, String ip) {
        String username = Check.username(r.username());
        String email = Check.email(r.email());
        String name = Check.text(r.fullName(), "Họ tên", 2, 120);
        String role = Check.oneOf(r.role(), "Vai trò", ROLES);
        passwords.validatePolicy(r.password());
        if (db.count("SELECT COUNT(*) FROM users WHERE LOWER(username) = ? OR LOWER(email) = ?", username.toLowerCase(), email.toLowerCase()) > 0) {
            throw ApiException.conflict("Username hoặc email đã tồn tại");
        }
        long id = db.insert("INSERT INTO users (username, email, password_hash, full_name, role) VALUES (?,?,?,?,?)",
                username, email, passwords.hash(r.password()), name, role);
        audit.log(admin, "USER_CREATE", "USER", username, "SUCCESS", ip, "role=" + role);
        return get(id);
    }

    public Map<String, Object> update(AuthUser admin, long id, UpdateUser r, String ip) {
        Map<String, Object> cur = get(id);
        String email = r.email() == null ? (String) cur.get("email") : Check.email(r.email());
        String name = r.fullName() == null ? (String) cur.get("fullName") : Check.text(r.fullName(), "Họ tên", 2, 120);
        String role = r.role() == null ? (String) cur.get("role") : Check.oneOf(r.role(), "Vai trò", ROLES);
        String status = r.status() == null ? (String) cur.get("status") : Check.oneOf(r.status(), "Trạng thái", STATUSES);
        if (id == admin.id() && (!role.equals("ADMIN") || !status.equals("ACTIVE"))) {
            throw ApiException.badRequest("Bạn không thể tự hạ quyền hoặc tự vô hiệu hóa tài khoản của mình");
        }
        if ("ADMIN".equals(cur.get("role")) && (!role.equals("ADMIN") || !status.equals("ACTIVE"))) requireAnotherAdmin(id);
        if (db.count("SELECT COUNT(*) FROM users WHERE LOWER(email) = ? AND id <> ?", email.toLowerCase(), id) > 0) throw ApiException.conflict("Email đã được dùng");
        db.update("UPDATE users SET email = ?, full_name = ?, role = ?, status = ?, updated_at = now() WHERE id = ?", email, name, role, status, id);
        if (!"ACTIVE".equals(status) || !role.equals(cur.get("role"))) db.update("UPDATE auth_sessions SET revoked = TRUE WHERE user_id = ?", id);
        wsRegistry.invalidateAllPermissions();
        audit.log(admin, "USER_UPDATE", "USER", (String) cur.get("username"), "SUCCESS", ip, "role=" + role + ", status=" + status);
        return get(id);
    }

    public void delete(AuthUser admin, long id, String ip) {
        Map<String, Object> cur = get(id);
        if (id == admin.id()) throw ApiException.badRequest("Bạn không thể xóa chính mình");
        if ("ADMIN".equals(cur.get("role"))) requireAnotherAdmin(id);
        db.update("DELETE FROM users WHERE id = ?", id);
        audit.log(admin, "USER_DELETE", "USER", (String) cur.get("username"), "SUCCESS", ip, null);
    }

    public void resetPassword(AuthUser admin, long id, String newPassword, String ip) {
        Map<String, Object> cur = get(id);
        passwords.validatePolicy(newPassword);
        db.update("UPDATE users SET password_hash = ?, updated_at = now() WHERE id = ?", passwords.hash(newPassword), id);
        db.update("UPDATE auth_sessions SET revoked = TRUE WHERE user_id = ?", id);
        audit.log(admin, "USER_PASSWORD_RESET", "USER", (String) cur.get("username"), "SUCCESS", ip, "Admin đặt lại mật khẩu");
    }

    private void requireAnotherAdmin(long exceptId) {
        if (db.count("SELECT COUNT(*) FROM users WHERE role = 'ADMIN' AND status = 'ACTIVE' AND id <> ?", exceptId) == 0) {
            throw ApiException.conflict("Phải còn ít nhất một ADMIN đang hoạt động");
        }
    }

    // ---------- Quyền xem của USER ----------
    public List<Map<String, Object>> permissions(long userId) {
        get(userId);
        return db.list("SELECT p.id, p.device_id, d.device_code, p.room_id, r.name AS room_name, p.can_view_screen FROM user_permissions p "
                + "LEFT JOIN devices d ON d.id = p.device_id LEFT JOIN rooms r ON r.id = p.room_id WHERE p.user_id = ? ORDER BY r.name, d.device_code", userId);
    }

    @Transactional
    public List<Map<String, Object>> setPermissions(AuthUser admin, long userId, List<Grant> grants, String ip) {
        Map<String, Object> u = get(userId);
        if ("ADMIN".equals(u.get("role"))) throw ApiException.badRequest("ADMIN luôn có toàn quyền - không cần cấp quyền");
        if (grants != null && grants.size() > 1000) throw ApiException.badRequest("Quá nhiều quyền");
        db.update("DELETE FROM user_permissions WHERE user_id = ?", userId);
        if (grants != null) {
            for (Grant g : grants) {
                boolean dev = g.deviceId() != null, room = g.roomId() != null;
                if (dev == room) throw ApiException.badRequest("Mỗi quyền phải chọn đúng một trong deviceId hoặc roomId");
                if (dev && db.count("SELECT COUNT(*) FROM devices WHERE id = ?", g.deviceId()) == 0) throw ApiException.badRequest("Thiết bị không tồn tại: " + g.deviceId());
                if (room && db.count("SELECT COUNT(*) FROM rooms WHERE id = ?", g.roomId()) == 0) throw ApiException.badRequest("Phòng không tồn tại: " + g.roomId());
                db.update("INSERT INTO user_permissions (user_id, device_id, room_id, can_view_screen) VALUES (?,?,?,?) ON CONFLICT DO NOTHING",
                        userId, g.deviceId(), g.roomId(), Boolean.TRUE.equals(g.canViewScreen()));
            }
        }
        wsRegistry.invalidateAllPermissions();
        audit.log(admin, "USER_PERMISSION_SET", "USER", (String) u.get("username"), "SUCCESS", ip, (grants == null ? 0 : grants.size()) + " quyền");
        return permissions(userId);
    }

    // ---------- Tự phục vụ (profile / preferences / activity) ----------
    public Map<String, Object> updateProfile(AuthUser u, String fullName, String email, String avatarUrl, boolean avatarProvided, String ip) {
        Map<String, Object> cur = get(u.id());
        String name = fullName == null ? (String) cur.get("fullName") : Check.text(fullName, "Họ tên", 2, 120);
        String mail = email == null ? (String) cur.get("email") : Check.email(email);
        if (db.count("SELECT COUNT(*) FROM users WHERE LOWER(email) = ? AND id <> ?", mail.toLowerCase(), u.id()) > 0) throw ApiException.conflict("Email đã được dùng");
        String avatar = (String) cur.get("avatarUrl");
        if (avatarProvided) {
            if (avatarUrl == null || avatarUrl.isBlank()) avatar = null;
            else {
                if (avatarUrl.length() > 200_000) throw ApiException.badRequest("Ảnh đại diện quá lớn");
                if (!(avatarUrl.startsWith("data:image/") || avatarUrl.startsWith("https://") || avatarUrl.startsWith("http://"))) {
                    throw ApiException.badRequest("Ảnh đại diện phải là ảnh (data URL) hoặc đường dẫn http(s)");
                }
                avatar = avatarUrl;
            }
        }
        db.update("UPDATE users SET full_name = ?, email = ?, avatar_url = ?, updated_at = now() WHERE id = ?", name, mail, avatar, u.id());
        audit.log(u, "PROFILE_UPDATE", "USER", u.username(), "SUCCESS", ip, null);
        return get(u.id());
    }

    public Map<String, Object> preferences(AuthUser u) {
        String json = db.scalar("SELECT preferences FROM users WHERE id = ?", String.class, u.id());
        try {
            Map<String, Object> m = mapper.readValue(json == null ? "{}" : json, new TypeReference<Map<String, Object>>() { });
            return sanitizePrefs(m);
        } catch (Exception e) {
            return sanitizePrefs(Map.of());
        }
    }

    public Map<String, Object> setPreferences(AuthUser u, Map<String, Object> in) {
        Map<String, Object> clean = sanitizePrefs(in == null ? Map.of() : in);
        try {
            db.update("UPDATE users SET preferences = ?, updated_at = now() WHERE id = ?", mapper.writeValueAsString(clean), u.id());
        } catch (Exception e) {
            throw ApiException.badRequest("Cài đặt không hợp lệ");
        }
        return clean;
    }

    private static Map<String, Object> sanitizePrefs(Map<String, Object> in) {
        Map<String, Object> out = new LinkedHashMap<>();
        Object theme = in.get("theme");
        out.put("theme", theme instanceof String s && Set.of("light", "dark", "system").contains(s) ? s : "system");
        Object lang = in.get("language");
        out.put("language", lang instanceof String s && Set.of("vi", "en").contains(s) ? s : "vi");
        Object refresh = in.get("refreshSeconds");
        int r = refresh instanceof Number n ? n.intValue() : 5;
        out.put("refreshSeconds", Math.max(2, Math.min(60, r)));
        out.put("compactTables", Boolean.TRUE.equals(in.get("compactTables")));
        out.put("notificationSound", Boolean.TRUE.equals(in.get("notificationSound")));
        return out;
    }

    public List<Map<String, Object>> activity(AuthUser u, int limit) {
        List<Object> args = new ArrayList<>();
        args.add(u.id());
        args.addAll(ACTIVITY_ACTIONS);
        args.add(limit);
        return db.list("SELECT id, action, target_type, target_id, status, ip_address, details, created_at FROM audit_logs WHERE user_id = ? AND action IN "
                + com.lcms.server.common.Sql.in(ACTIVITY_ACTIONS.size()) + " ORDER BY created_at DESC, id DESC LIMIT ?", args.toArray());
    }
}
