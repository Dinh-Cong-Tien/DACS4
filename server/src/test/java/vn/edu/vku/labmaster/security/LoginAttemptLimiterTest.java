package vn.edu.vku.labmaster.security;

import org.junit.jupiter.api.Test;

import java.util.concurrent.atomic.AtomicLong;

import static org.assertj.core.api.Assertions.assertThat;

/** Sliding Window Log – docs/07 Mục 4. */
class LoginAttemptLimiterTest {

    final AtomicLong now = new AtomicLong(1_000_000);
    final LoginAttemptLimiter limiter = new LoginAttemptLimiter(now::get);

    @Test
    void fiveFailures_locks_untilOldestLeavesWindow() {
        for (int i = 0; i < 5; i++) {
            assertThat(limiter.lockedSeconds("teacher", "1.2.3.4")).isZero();
            limiter.recordFailure("teacher", "1.2.3.4");
            now.addAndGet(10_000); // mỗi lần sai cách nhau 10s
        }
        long locked = limiter.lockedSeconds("teacher", "1.2.3.4");
        assertThat(locked).isBetween(1L, 300L);
        now.addAndGet(locked * 1000); // lần sai đầu tiên trượt ra khỏi cửa sổ
        assertThat(limiter.lockedSeconds("teacher", "1.2.3.4")).isZero();
    }

    @Test
    void slidingNotFixed_failuresSpreadOverBoundaryStillCount() {
        for (int i = 0; i < 4; i++) limiter.recordFailure("u", "ip");
        now.addAndGet(LoginAttemptLimiter.WINDOW.toMillis() - 1000); // vẫn trong cửa sổ trượt
        limiter.recordFailure("u", "ip");
        assertThat(limiter.lockedSeconds("u", "ip")).isPositive();
    }

    @Test
    void success_clears_andKeysAreIsolated() {
        for (int i = 0; i < 5; i++) limiter.recordFailure("Teacher", "ip");
        assertThat(limiter.lockedSeconds("teacher", "ip")).isPositive(); // không phân biệt hoa/thường
        assertThat(limiter.lockedSeconds("teacher", "other-ip")).isZero();
        limiter.recordSuccess("teacher", "ip");
        assertThat(limiter.lockedSeconds("teacher", "ip")).isZero();
    }

    @Test
    void tryAcquire_isAtomic_andCountsEachAttempt() {
        for (int i = 0; i < 5; i++) assertThat(limiter.tryAcquire("a", "ip")).isZero();
        assertThat(limiter.tryAcquire("a", "ip")).isPositive(); // lần thứ 6 trong 5 phút bị chặn
        limiter.recordSuccess("a", "ip");
        assertThat(limiter.tryAcquire("a", "ip")).isZero();
    }

    @Test
    void sweep_removesExpiredKeys() {
        for (int i = 0; i < 100; i++) limiter.tryAcquire("rand" + i, "ip");
        now.addAndGet(LoginAttemptLimiter.WINDOW.toMillis() + 1);
        limiter.sweep();
        assertThat(limiter.trackedKeys()).isZero();
    }
}
