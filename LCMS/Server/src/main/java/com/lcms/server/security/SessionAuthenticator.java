package com.lcms.server.security;

import com.lcms.server.common.Db;
import com.lcms.server.exception.ApiException;
import java.util.Map;
import org.springframework.stereotype.Component;

/** Xác thực token + kiểm tra phiên (auth_sessions) và trạng thái tài khoản trong database. Dùng cho REST và WebSocket. */
@Component
public class SessionAuthenticator {
    private final JwtService jwt;
    private final Db db;

    public SessionAuthenticator(JwtService jwt, Db db) {
        this.jwt = jwt;
        this.db = db;
    }

    public AuthUser authenticate(String token) {
        JwtService.Claims c = jwt.verify(token);
        Map<String, Object> row = db.one(
                "SELECT u.id, u.username, u.role FROM auth_sessions s JOIN users u ON u.id = s.user_id "
                        + "WHERE s.jti = ? AND s.revoked = FALSE AND s.expires_at > now() AND u.status = 'ACTIVE'", c.jti());
        if (row == null) throw ApiException.unauthorized("Phiên đăng nhập không còn hiệu lực");
        return new AuthUser(((Number) row.get("id")).longValue(), (String) row.get("username"), (String) row.get("role"), c.jti());
    }
}
