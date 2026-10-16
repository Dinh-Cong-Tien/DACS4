package com.lcms.server.auth;

import com.lcms.server.audit.AuditService;
import com.lcms.server.common.Check;
import com.lcms.server.common.Db;
import com.lcms.server.common.Hashes;
import com.lcms.server.config.AppProperties;
import com.lcms.server.exception.ApiException;
import com.lcms.server.security.AuthUser;
import com.lcms.server.security.JwtService;
import com.lcms.server.security.PasswordService;
import com.lcms.server.security.RateLimiter;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

@Service
public class AuthService {
    private static final Logger log = LoggerFactory.getLogger(AuthService.class);
    private static final String PROFILE_COLS = "id, username, email, full_name, role, status, avatar_url, created_at, last_login";
    private final Db db;
    private final PasswordService passwords;
    private final JwtService jwt;
    private final AppProperties props;
    private final RateLimiter limiter;
    private final AuditService audit;
    private final String dummyHash;

    public AuthService(Db db, PasswordService passwords, JwtService jwt, AppProperties props, RateLimiter limiter, AuditService audit) {
        this.db = db;
        this.passwords = passwords;
        this.jwt = jwt;
        this.props = props;
        this.limiter = limiter;
        this.audit = audit;
        this.dummyHash = passwords.hash("dummy-password-for-timing");
    }

    public Map<String, Object> login(String identifier, String password, String ip, String userAgent) {
        String id = identifier == null ? "" : identifier.trim().toLowerCase(Locale.ROOT);
        if (id.isEmpty() || password == null || password.isEmpty()) throw ApiException.badRequest("Vui lòng nhập tên đăng nhập/email và mật khẩu");
        String key = "login|" + ip + "|" + id;
        if (limiter.isBlocked(key, 8, 5 * 60_000L)) throw ApiException.tooMany("Đăng nhập sai quá nhiều lần. Vui lòng thử lại sau vài phút.");

        Map<String, Object> u = db.one("SELECT id, username, email, password_hash, full_name, role, status FROM users WHERE LOWER(username) = ? OR LOWER(email) = ?", id, id);
        boolean ok = passwords.matches(password, u == null ? dummyHash : (String) u.get("passwordHash")) && u != null;
        if (!ok) {
            limiter.record(key);
            audit.log(u == null ? null : ((Number) u.get("id")).longValue(), id, "LOGIN_FAILED", "USER", id, "FAILED", ip, "Sai thông tin đăng nhập");
            throw ApiException.unauthorized("Tên đăng nhập hoặc mật khẩu không đúng");
        }
        if (!"ACTIVE".equals(u.get("status"))) {
            audit.log(((Number) u.get("id")).longValue(), (String) u.get("username"), "LOGIN_FAILED", "USER", id, "FAILED", ip, "Tài khoản bị vô hiệu hóa");
            throw ApiException.forbidden("Tài khoản đã bị vô hiệu hóa. Hãy liên hệ quản trị viên.");
        }
        limiter.clear(key);
        long userId = ((Number) u.get("id")).longValue();
        String jti = Hashes.randomHex(16);
        Instant exp = Instant.now().plus(props.getJwt().getTokenHours(), ChronoUnit.HOURS);
        db.update("INSERT INTO auth_sessions (user_id, jti, ip_address, user_agent, expires_at) VALUES (?,?,?,?,?)",
                userId, jti, ip, trunc(userAgent, 250), java.sql.Timestamp.from(exp));
        db.update("UPDATE users SET last_login = now() WHERE id = ?", userId);
        String token = jwt.create(userId, (String) u.get("username"), (String) u.get("role"), jti, exp);
        audit.log(userId, (String) u.get("username"), "LOGIN", "USER", (String) u.get("username"), "SUCCESS", ip, null);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("token", token);
        out.put("expiresAt", exp);
        out.put("user", profile(userId));
        return out;
    }

    public void logout(AuthUser u, String ip) {
        db.update("UPDATE auth_sessions SET revoked = TRUE WHERE jti = ?", u.jti());
        audit.log(u, "LOGOUT", "USER", u.username(), "SUCCESS", ip, null);
    }

    public Map<String, Object> profile(long userId) {
        Map<String, Object> p = db.one("SELECT " + PROFILE_COLS + " FROM users WHERE id = ?", userId);
        if (p == null) throw ApiException.notFound("Không tìm thấy người dùng");
        return p;
    }

    /** Luôn trả cùng một thông điệp để không lộ tài khoản nào tồn tại. Ở dev-mode trả thêm token (chưa có SMTP). */
    public Map<String, Object> forgotPassword(String identifier, String ip) {
        String id = identifier == null ? "" : identifier.trim().toLowerCase(Locale.ROOT);
        if (id.isEmpty()) throw ApiException.badRequest("Vui lòng nhập tên đăng nhập hoặc email");
        String key = "forgot|" + ip;
        if (limiter.isBlocked(key, 5, 15 * 60_000L)) throw ApiException.tooMany("Bạn đã yêu cầu quá nhiều lần. Vui lòng thử lại sau.");
        limiter.record(key);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("message", "Nếu tài khoản tồn tại, hướng dẫn đặt lại mật khẩu đã được tạo.");
        Map<String, Object> u = db.one("SELECT id, username FROM users WHERE (LOWER(username) = ? OR LOWER(email) = ?) AND status = 'ACTIVE'", id, id);
        if (u != null) {
            String token = Hashes.randomHex(24);
            db.update("INSERT INTO password_reset_tokens (user_id, token_hash, expires_at) VALUES (?,?,?)",
                    ((Number) u.get("id")).longValue(), Hashes.sha256Hex(token), java.sql.Timestamp.from(Instant.now().plus(15, ChronoUnit.MINUTES)));
            audit.log(((Number) u.get("id")).longValue(), (String) u.get("username"), "PASSWORD_RESET_REQUEST", "USER", (String) u.get("username"), "SUCCESS", ip, null);
            log.info("[RESET PASSWORD] user={} token={} (hiệu lực 15 phút) - chưa có SMTP nên token được ghi ra log", u.get("username"), token);
            if (props.isDevMode()) out.put("resetToken", token);
        }
        return out;
    }

    public void resetPassword(String token, String newPassword, String ip) {
        passwords.validatePolicy(newPassword);
        if (token == null || token.isBlank()) throw ApiException.badRequest("Thiếu token");
        Map<String, Object> t = db.one("SELECT id, user_id FROM password_reset_tokens WHERE token_hash = ? AND used = FALSE AND expires_at > now()", Hashes.sha256Hex(token.trim()));
        if (t == null) throw ApiException.badRequest("Token không hợp lệ hoặc đã hết hạn");
        long userId = ((Number) t.get("userId")).longValue();
        db.update("UPDATE users SET password_hash = ?, updated_at = now() WHERE id = ?", passwords.hash(newPassword), userId);
        db.update("UPDATE password_reset_tokens SET used = TRUE WHERE id = ?", ((Number) t.get("id")).longValue());
        db.update("UPDATE auth_sessions SET revoked = TRUE WHERE user_id = ?", userId);
        String uname = db.scalar("SELECT username FROM users WHERE id = ?", String.class, userId);
        audit.log(userId, uname, "PASSWORD_RESET", "USER", uname, "SUCCESS", ip, null);
    }

    public void changePassword(AuthUser u, String current, String next, String ip) {
        String hash = db.scalar("SELECT password_hash FROM users WHERE id = ?", String.class, u.id());
        if (!passwords.matches(current, hash)) {
            audit.log(u, "PASSWORD_CHANGE", "USER", u.username(), "FAILED", ip, "Sai mật khẩu hiện tại");
            throw ApiException.badRequest("Mật khẩu hiện tại không đúng");
        }
        passwords.validatePolicy(next);
        if (passwords.matches(next, hash)) throw ApiException.badRequest("Mật khẩu mới phải khác mật khẩu cũ");
        db.update("UPDATE users SET password_hash = ?, updated_at = now() WHERE id = ?", passwords.hash(next), u.id());
        db.update("UPDATE auth_sessions SET revoked = TRUE WHERE user_id = ? AND jti <> ?", u.id(), u.jti());
        audit.log(u, "PASSWORD_CHANGE", "USER", u.username(), "SUCCESS", ip, "Đã đăng xuất các phiên khác");
    }

    private static String trunc(String s, int max) { return s == null ? null : (s.length() <= max ? s : s.substring(0, max)); }
}
