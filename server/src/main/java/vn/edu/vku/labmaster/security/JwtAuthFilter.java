package vn.edu.vku.labmaster.security;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.HttpHeaders;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.filter.OncePerRequestFilter;
import vn.edu.vku.labmaster.repository.UserRepository;

import java.io.IOException;


public class JwtAuthFilter extends OncePerRequestFilter {

    private final JwtService jwt;
    private final UserRepository users;

    public JwtAuthFilter(JwtService jwt, UserRepository users) {
        this.jwt = jwt;
        this.users = users;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest req, HttpServletResponse res, FilterChain chain)
            throws ServletException, IOException {
        AuthUser user = jwt.verify(JwtService.bearer(req.getHeader(HttpHeaders.AUTHORIZATION)));
        if (user != null) {
            // Vai trò lấy từ DB, không tin claim trong token: tài khoản bị hạ quyền / bị xóa mất quyền ngay,
            // không phải đợi token (24h) hết hạn. Bảng users chỉ vài dòng → 1 truy vấn PK mỗi request là rẻ.
            user = users.findById(user.id())
                    .map(u -> new AuthUser(u.getId(), u.getUsername(), u.getRole().name()))
                    .orElse(null);
        }
        if (user != null) {
            SecurityContextHolder.getContext().setAuthentication(JwtService.toAuthentication(user));
        }
        chain.doFilter(req, res);
    }
}
