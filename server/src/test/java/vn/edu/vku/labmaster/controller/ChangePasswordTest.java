package vn.edu.vku.labmaster.controller;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import vn.edu.vku.labmaster.controller.AuthController.ChangePasswordRequest;
import vn.edu.vku.labmaster.dto.ApiException;
import vn.edu.vku.labmaster.entity.User;
import vn.edu.vku.labmaster.repository.UserRepository;
import vn.edu.vku.labmaster.security.AuthUser;
import vn.edu.vku.labmaster.security.JwtService;
import vn.edu.vku.labmaster.security.LoginAttemptLimiter;
import vn.edu.vku.labmaster.service.AuditService;

import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/** POST /auth/change-password (v1.3): sai mật khẩu hiện tại → 400 (không phải 401), 429 sau 5 lần sai, kiểm tra mật khẩu mới. */
class ChangePasswordTest {

    static final BCryptPasswordEncoder ENC = new BCryptPasswordEncoder(4);
    UserRepository users = mock(UserRepository.class);
    AuditService audit = mock(AuditService.class);
    LoginAttemptLimiter limiter = new LoginAttemptLimiter();
    AuthController ctl;
    User u = new User();
    AuthUser me = new AuthUser(2, "teacher", "ROLE_TEACHER");
    MockHttpServletRequest http = new MockHttpServletRequest();

    @BeforeEach
    void setUp() {
        u.setUsername("teacher");
        u.setPasswordHash(ENC.encode("Password@123"));
        ReflectionHelper.setId(u, 2);
        when(users.findById(2)).thenReturn(Optional.of(u));
        http.setRemoteAddr("10.0.0.5");
        ctl = new AuthController(users, ENC, mock(JwtService.class), audit, limiter,
                mock(vn.edu.vku.labmaster.security.RoomAccessService.class));
    }

    private int status(ChangePasswordRequest req) {
        try {
            return ctl.changePassword(req, me, http).getStatusCode().value();
        } catch (ApiException e) {
            return e.status().value();
        }
    }

    @Test
    void success_204_updatesHash_andAudits() {
        assertThat(status(new ChangePasswordRequest("Password@123", "NewPass@2026"))).isEqualTo(204);
        assertThat(ENC.matches("NewPass@2026", u.getPasswordHash())).isTrue();
        verify(users).save(u);
        verify(audit).log(eq(2), isNull(), eq("CHANGE_PASSWORD"), isNull());
    }

    @Test
    void wrongCurrent_is400WithMessage_not401() {
        assertThatThrownBy(() -> ctl.changePassword(new ChangePasswordRequest("sai-mat-khau", "NewPass@2026"), me, http))
                .isInstanceOf(ApiException.class)
                .satisfies(e -> {
                    ApiException a = (ApiException) e;
                    assertThat(a.status().value()).isEqualTo(400);
                    assertThat(a.error()).isEqualTo("VALIDATION_ERROR");
                    assertThat(a.getMessage()).isEqualTo("Mật khẩu hiện tại không đúng");
                });
        verify(users, never()).save(any());
    }

    @Test
    void newPasswordValidation() {
        assertThat(status(new ChangePasswordRequest("Password@123", "short7!"))).isEqualTo(400);        // 7 ký tự
        assertThat(status(new ChangePasswordRequest("Password@123", "x".repeat(73)))).isEqualTo(400);   // 73 ký tự
        assertThat(status(new ChangePasswordRequest("Password@123", "Password@123"))).isEqualTo(400);   // trùng cũ
        assertThat(status(new ChangePasswordRequest(null, "NewPass@2026"))).isEqualTo(400);
        assertThat(status(new ChangePasswordRequest("Password@123", null))).isEqualTo(400);
        assertThat(status(null)).isEqualTo(400);
        verify(users, never()).save(any());
        assertThat(status(new ChangePasswordRequest("Password@123", "x".repeat(72)))).isEqualTo(204);  // biên trên hợp lệ
    }

    /** Lỗi: BCrypt chỉ dùng 72 BYTE đầu – 30 ký tự có dấu (90 byte) trước đây được nhận rồi bị cắt im lặng. */
    @Test
    void newPassword_over72Utf8Bytes_is400() {
        String vn = "Mậtkhẩuđủdài" + "ậ".repeat(20); // 32 ký tự nhưng 80 byte UTF-8
        assertThat(vn.length()).isLessThanOrEqualTo(72);
        assertThat(vn.getBytes(java.nio.charset.StandardCharsets.UTF_8).length).isGreaterThan(72);
        assertThatThrownBy(() -> ctl.changePassword(new ChangePasswordRequest("Password@123", vn), me, http))
                .isInstanceOf(ApiException.class)
                .satisfies(e -> assertThat(e.getMessage()).contains("72 byte"));
        verify(users, never()).save(any());
        String ok = "Mậtkhẩuđủdài@2026"; // có dấu nhưng ≤ 72 byte
        assertThat(status(new ChangePasswordRequest("Password@123", ok))).isEqualTo(204);
        assertThat(ENC.matches(ok, u.getPasswordHash())).isTrue();
    }

    @Test
    void tooManyWrongAttempts_429_evenWithCorrectPassword() {
        for (int i = 0; i < LoginAttemptLimiter.MAX_FAILURES; i++) {
            assertThat(status(new ChangePasswordRequest("wrong" + i, "NewPass@2026"))).isEqualTo(400);
        }
        assertThat(status(new ChangePasswordRequest("Password@123", "NewPass@2026"))).isEqualTo(429);
        verify(users, never()).save(any());
    }

    @Test
    void successResetsFailureCounter() {
        for (int i = 0; i < LoginAttemptLimiter.MAX_FAILURES - 1; i++) {
            status(new ChangePasswordRequest("wrong", "NewPass@2026"));
        }
        assertThat(status(new ChangePasswordRequest("Password@123", "NewPass@2026"))).isEqualTo(204);
        assertThat(limiter.lockedSeconds("teacher", "10.0.0.5")).isZero();
        // sai tiếp 4 lần vẫn chưa bị khóa (bộ đếm đã xóa)
        for (int i = 0; i < LoginAttemptLimiter.MAX_FAILURES - 1; i++) {
            assertThat(status(new ChangePasswordRequest("wrong", "Another@2026"))).isEqualTo(400);
        }
    }

    /** User không có setter id → đặt qua reflection. */
    static final class ReflectionHelper {
        static void setId(User u, int id) {
            org.springframework.test.util.ReflectionTestUtils.setField(u, "id", id);
        }
    }
}
