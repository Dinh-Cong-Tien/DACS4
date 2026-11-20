package vn.edu.vku.labmaster.security;

import java.security.Principal;

/** Người dùng đã xác thực (lấy từ JWT). */
public record AuthUser(Integer id, String username, String role) implements Principal {

    @Override
    public String getName() {
        return username;
    }

    public boolean isAdmin() {
        return "ROLE_ADMIN".equals(role);
    }
}
