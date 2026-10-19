package com.lcms.server.security;

import com.lcms.server.exception.ApiException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.HandlerInterceptor;

/** Lớp RBAC cho REST: mọi /api/** (trừ endpoint công khai) cần token hợp lệ; /api/admin/** chỉ ADMIN. */
@Component
public class AuthInterceptor implements HandlerInterceptor {
    public static final String ATTR = "authUser";
    private final SessionAuthenticator authenticator;

    public AuthInterceptor(SessionAuthenticator authenticator) { this.authenticator = authenticator; }

    @Override
    public boolean preHandle(HttpServletRequest req, HttpServletResponse res, Object handler) {
        if ("OPTIONS".equalsIgnoreCase(req.getMethod())) return true;
        String h = req.getHeader("Authorization");
        if (h == null || !h.startsWith("Bearer ")) throw ApiException.unauthorized("Thiếu thông tin đăng nhập");
        AuthUser user = authenticator.authenticate(h.substring(7).trim());
        if (req.getRequestURI().startsWith("/api/admin/") && !user.isAdmin()) {
            throw ApiException.forbidden("Chỉ ADMIN mới có quyền thực hiện thao tác này");
        }
        req.setAttribute(ATTR, user);
        return true;
    }
}
