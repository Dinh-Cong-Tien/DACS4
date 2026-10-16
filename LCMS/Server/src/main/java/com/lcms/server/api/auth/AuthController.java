package com.lcms.server.api.auth;

import com.lcms.server.auth.AuthService;
import com.lcms.server.common.ClientIp;
import com.lcms.server.security.AuthInterceptor;
import com.lcms.server.security.AuthUser;
import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/auth")
public class AuthController {
    private final AuthService auth;

    public AuthController(AuthService auth) { this.auth = auth; }

    public record LoginRequest(String identifier, String password) { }

    public record ForgotRequest(String identifier) { }

    public record ResetRequest(String token, String newPassword) { }

    public record ChangeRequest(String currentPassword, String newPassword) { }

    @PostMapping("/login")
    public Map<String, Object> login(@RequestBody LoginRequest r, HttpServletRequest req) {
        return auth.login(r.identifier(), r.password(), ClientIp.of(req), req.getHeader("User-Agent"));
    }

    @PostMapping("/logout")
    public Map<String, Object> logout(@RequestAttribute(AuthInterceptor.ATTR) AuthUser me, HttpServletRequest req) {
        auth.logout(me, ClientIp.of(req));
        return Map.of("ok", true);
    }

    @GetMapping("/me")
    public Map<String, Object> me(@RequestAttribute(AuthInterceptor.ATTR) AuthUser me) { return auth.profile(me.id()); }

    @PostMapping("/forgot-password")
    public Map<String, Object> forgot(@RequestBody ForgotRequest r, HttpServletRequest req) {
        return auth.forgotPassword(r.identifier(), ClientIp.of(req));
    }

    @PostMapping("/reset-password")
    public Map<String, Object> reset(@RequestBody ResetRequest r, HttpServletRequest req) {
        auth.resetPassword(r.token(), r.newPassword(), ClientIp.of(req));
        return Map.of("ok", true, "message", "Đã đặt lại mật khẩu. Vui lòng đăng nhập lại.");
    }

    @PostMapping("/change-password")
    public Map<String, Object> change(@RequestAttribute(AuthInterceptor.ATTR) AuthUser me, @RequestBody ChangeRequest r, HttpServletRequest req) {
        auth.changePassword(me, r.currentPassword(), r.newPassword(), ClientIp.of(req));
        return Map.of("ok", true, "message", "Đã đổi mật khẩu");
    }
}
