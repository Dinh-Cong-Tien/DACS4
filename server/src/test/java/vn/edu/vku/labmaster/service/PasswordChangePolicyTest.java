package vn.edu.vku.labmaster.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.test.util.ReflectionTestUtils;
import vn.edu.vku.labmaster.entity.SystemSetting;
import vn.edu.vku.labmaster.entity.User;
import vn.edu.vku.labmaster.repository.SystemSettingRepository;

import java.util.Optional;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.*;

/** FT-01: tài khoản dùng mật khẩu mẫu hoặc vừa được admin đặt mật khẩu → bắt buộc đổi ở lần đăng nhập đầu. */
class PasswordChangePolicyTest {

    static final BCryptPasswordEncoder ENC = new BCryptPasswordEncoder(4);
    SystemSettingRepository repo = mock(SystemSettingRepository.class);
    AtomicReference<SystemSetting> stored = new AtomicReference<>();
    PasswordChangePolicy policy;

    @BeforeEach
    void setUp() {
        when(repo.findById(anyString())).thenAnswer(i -> Optional.ofNullable(stored.get()));
        when(repo.save(any())).thenAnswer(i -> { stored.set(i.getArgument(0)); return i.getArgument(0); });
        policy = new PasswordChangePolicy(repo, ENC);
    }

    private static User user(int id, String pw) {
        User u = new User();
        u.setUsername("u" + id);
        u.setPasswordHash(ENC.encode(pw));
        ReflectionTestUtils.setField(u, "id", id);
        return u;
    }

    @Test
    void seedPassword_requiresChange() {
        assertThat(policy.required(user(1, "Password@123"))).isTrue();
        assertThat(policy.required(user(2, "MyOwn#2026"))).isFalse();
    }

    @Test
    void markedByAdmin_requiresChange_untilCleared() {
        User u = user(7, "Temp#12345");
        policy.mark(7, 1);
        assertThat(policy.required(u)).isTrue();
        assertThat(stored.get().getKey()).isEqualTo(PasswordChangePolicy.KEY);
        policy.clear(7);
        assertThat(policy.required(u)).isFalse();
    }

    @Test
    void markTwice_savesOnce_clearUnknown_noWrite() {
        policy.mark(3, 1);
        policy.mark(3, 1);
        policy.clear(99);
        verify(repo, times(1)).save(any());
        assertThat(policy.pending()).containsExactly(3);
    }
}
