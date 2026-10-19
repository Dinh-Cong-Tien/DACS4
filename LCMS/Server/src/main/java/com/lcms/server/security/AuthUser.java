package com.lcms.server.security;

/** Người dùng đã xác thực (rút ra từ JWT + phiên đăng nhập hợp lệ). */
public record AuthUser(long id, String username, String role, String jti) {
    public boolean isAdmin() { return "ADMIN".equals(role); }
    public boolean isTeacher() { return "TEACHER".equals(role); }
    public boolean isStudent() { return "STUDENT".equals(role); }
}
