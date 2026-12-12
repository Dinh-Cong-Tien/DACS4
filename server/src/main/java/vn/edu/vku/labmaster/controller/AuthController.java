package vn.edu.vku.labmaster.controller;

import java.util.List;
import java.util.Locale;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.web.bind.annotation.*;
import vn.edu.vku.labmaster.dto.ApiException;
import vn.edu.vku.labmaster.entity.User;
import vn.edu.vku.labmaster.repository.UserRepository;
import vn.edu.vku.labmaster.security.AuthUser;
import vn.edu.vku.labmaster.security.JwtService;
import vn.edu.vku.labmaster.security.LoginAttemptLimiter;
import vn.edu.vku.labmaster.security.PasswordPolicy;
import vn.edu.vku.labmaster.security.RoomAccessService;
import vn.edu.vku.labmaster.service.AuditService;
import vn.edu.vku.labmaster.service.PasswordChangePolicy;

@RestController
@RequestMapping("/api/v1/auth")
public class AuthController {

    public record LoginRequest(String username, String password) {}

    public record UserDto(Integer id, String username, String fullName, String role) {}

    /** GET /auth/me (v1.5): thêm roomIds (admin: mọi phòng) + allRooms. */
    public record MeDto(Integer id, String username, String fullName, String role, List<Integer> roomIds, boolean allRooms,
                        boolean mustChangePassword) {}

    public record LoginResponse(String accessToken, String tokenType, long expiresInSeconds, UserDto user,
                                boolean mustChangePassword) {}

    public record ChangePasswordRequest(String currentPassword, String newPassword) {}

    private final UserRepository users;
    private final PasswordEncoder encoder;
    private final JwtService jwt;
    private final AuditService audit;
    private final LoginAttemptLimiter limiter;
    private final RoomAccessService access;
    private PasswordChangePolicy pwPolicy; // FT-01 – setter injection để giữ nguyên constructor (test cũ)

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    public void setPasswordChangePolicy(PasswordChangePolicy p) { this.pwPolicy = p; }

    private boolean mustChange(User u) { return pwPolicy != null && pwPolicy.required(u); }

    public AuthController(UserRepository users, PasswordEncoder encoder, JwtService jwt, AuditService audit,
                          LoginAttemptLimiter limiter, RoomAccessService access) {
        this.access = access;
        this.users = users;
        this.encoder = encoder;
        this.jwt = jwt;
        this.audit = audit;
        this.limiter = limiter;
    }

    @PostMapping("/login")
    public LoginResponse login(@RequestBody LoginRequest req, HttpServletRequest http) {
        if (req == null || req.username() == null || req.password() == null) {
            throw ApiException.unauthorized("Sai tên đăng nhập hoặc mật khẩu");
        }
        String ip = http.getRemoteAddr();
        long locked = limiter.tryAcquire(req.username(), ip); // kiểm tra + tính lần thử này (nguyên tử)
        if (locked > 0) {
            throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, "TOO_MANY_ATTEMPTS",
                    "Sai mật khẩu quá " + LoginAttemptLimiter.MAX_FAILURES + " lần. Thử lại sau " + locked + " giây");
        }
        // Tài khoản luôn lưu chữ thường (docs/03 Mục 7) → đăng nhập không phân biệt hoa/thường
        User u = users.findByUsername(req.username().trim().toLowerCase(Locale.ROOT))
                .filter(x -> encoder.matches(req.password(), x.getPasswordHash()))
                .orElse(null);
        if (u == null) {
            throw ApiException.unauthorized("Sai tên đăng nhập hoặc mật khẩu");
        }
        limiter.recordSuccess(req.username(), ip);
        String token = jwt.issue(u.getId(), u.getUsername(), u.getRole().name());
        audit.log(u.getId(), null, "LOGIN", null);
        return new LoginResponse(token, "Bearer", jwt.expirationSeconds(), toDto(u), mustChange(u));
    }

    @GetMapping("/me")
    public MeDto me(@AuthenticationPrincipal AuthUser principal) {
        User u = users.findById(principal.id())
                .orElseThrow(() -> ApiException.unauthorized("Tài khoản không còn tồn tại"));
        boolean all = access.accessibleRoomIds(principal) == null;
        return new MeDto(u.getId(), u.getUsername(), u.getFullName(), u.getRole().name(), access.visibleRoomIds(principal), all, mustChange(u));
    }

    /**
     * Đổi mật khẩu của chính mình (v1.3 – docs/03 Mục 1.3) → 204.
     * Sai mật khẩu hiện tại → 400 (KHÔNG phải 401, để Admin App không tự đăng xuất), tính vào bộ chống dò
     * mật khẩu chung với đăng nhập (khóa username|IP) → 429 khi sai quá nhiều. JWT cũ vẫn dùng được tới khi hết hạn.
     */
    @PostMapping("/change-password")
    public ResponseEntity<Void> changePassword(@RequestBody(required = false) ChangePasswordRequest req,
                                               @AuthenticationPrincipal AuthUser principal, HttpServletRequest http) {
        if (req == null || req.currentPassword() == null || req.newPassword() == null) {
            throw ApiException.badRequest("Cần currentPassword và newPassword");
        }
        String ip = http.getRemoteAddr();
        long locked = limiter.tryAcquire(principal.username(), ip);
        if (locked > 0) {
            throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, "TOO_MANY_ATTEMPTS",
                    "Sai mật khẩu quá " + LoginAttemptLimiter.MAX_FAILURES + " lần. Thử lại sau " + locked + " giây");
        }
        User u = users.findById(principal.id())
                .orElseThrow(() -> ApiException.unauthorized("Tài khoản không còn tồn tại"));
        if (!encoder.matches(req.currentPassword(), u.getPasswordHash())) {
            throw ApiException.badRequest("Mật khẩu hiện tại không đúng");
        }
        limiter.recordSuccess(principal.username(), ip); // đúng mật khẩu hiện tại → xóa lịch sử sai
        validateNewPassword(req.currentPassword(), req.newPassword());
        u.setPasswordHash(encoder.encode(req.newPassword()));
        users.save(u);
        if (pwPolicy != null) pwPolicy.clear(u.getId());
        audit.log(u.getId(), null, "CHANGE_PASSWORD", null);
        return ResponseEntity.noContent().build();
    }

    /** Mật khẩu mới 8–72 ký tự và ≤ 72 byte UTF-8 (giới hạn BCrypt, cùng quy tắc docs/03 Mục 7), khác mật khẩu hiện tại. */
    static void validateNewPassword(String current, String next) {
        String err = PasswordPolicy.violation(next);
        if (err != null) {
            throw ApiException.badRequest(err.replace("Mật khẩu", "Mật khẩu mới"));
        }
        if (next.equals(current)) {
            throw ApiException.badRequest("Mật khẩu mới phải khác mật khẩu hiện tại");
        }
    }

    private static UserDto toDto(User u) {
        return new UserDto(u.getId(), u.getUsername(), u.getFullName(), u.getRole().name());
    }
}
