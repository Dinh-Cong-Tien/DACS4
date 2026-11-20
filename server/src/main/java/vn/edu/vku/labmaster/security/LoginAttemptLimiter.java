package vn.edu.vku.labmaster.security;

import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.Locale;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.LongSupplier;

/**
 * Chống dò mật khẩu (brute force) cho POST /auth/login – docs/07 Mục 4.
 *
 * <p><b>Thuật toán: Sliding Window Log.</b> Mỗi khóa (username + IP) giữ một hàng đợi thời điểm đăng nhập SAI.
 * Mỗi lần kiểm tra, loại bỏ các mốc cũ hơn cửa sổ W (đầu hàng đợi – O(1) khấu hao). Nếu còn ≥ N lần sai trong W
 * → khóa tạm thời đến (mốc sai thứ N gần nhất + W). Đăng nhập đúng → xóa lịch sử. Khác Fixed Window, cửa sổ trượt
 * không cho kẻ tấn công dồn 2N lần thử quanh ranh giới hai cửa sổ.
 * Bộ nhớ: tối đa N mốc / khóa; khóa rỗng bị xóa (khi đọc và bởi {@link #sweep()} mỗi phút).
 *
 * <p>Đường đăng nhập dùng {@link #tryAcquire}: kiểm tra và GIỮ CHỖ một lần thử trong cùng một bước nguyên tử
 * (ConcurrentHashMap.compute), nên 50 request song song không thể cùng lọt qua bước kiểm tra trước khi lần sai
 * đầu tiên được ghi. Đăng nhập đúng → {@link #recordSuccess} xóa lịch sử.
 */
@Component
public class LoginAttemptLimiter {

    public static final int MAX_FAILURES = 5;
    public static final Duration WINDOW = Duration.ofMinutes(5);

    private final ConcurrentHashMap<String, Deque<Long>> failures = new ConcurrentHashMap<>();
    private final LongSupplier clock;

    public LoginAttemptLimiter() {
        this(System::currentTimeMillis);
    }

    LoginAttemptLimiter(LongSupplier clock) {
        this.clock = clock;
    }

    static String key(String username, String ip) {
        return (username == null ? "" : username.trim().toLowerCase(Locale.ROOT)) + "|" + ip;
    }

    /** @return số giây còn bị khóa (0 = được phép thử). */
    public long lockedSeconds(String username, String ip) {
        Deque<Long> q = failures.get(key(username, ip));
        if (q == null) return 0;
        long now = clock.getAsLong();
        synchronized (q) {
            evict(q, now);
            if (q.size() < MAX_FAILURES) return 0;
            long unlockAt = q.peekFirst() + WINDOW.toMillis(); // mốc sai cũ nhất còn trong cửa sổ
            return Math.max(1, (unlockAt - now + 999) / 1000);
        }
    }

    /**
     * Kiểm tra + giữ chỗ nguyên tử cho một lần thử đăng nhập.
     * @return 0 nếu được thử (đã tính 1 lần thử vào cửa sổ); &gt; 0 = số giây còn bị khóa.
     */
    public long tryAcquire(String username, String ip) {
        long now = clock.getAsLong();
        long[] locked = {0};
        failures.compute(key(username, ip), (k, q) -> {
            if (q == null) q = new ArrayDeque<>();
            evict(q, now);
            if (q.size() >= MAX_FAILURES) {
                long unlockAt = q.peekFirst() + WINDOW.toMillis();
                locked[0] = Math.max(1, (unlockAt - now + 999) / 1000);
            } else {
                q.addLast(now);
            }
            return q;
        });
        return locked[0];
    }

    /** Dọn các khóa không còn mốc nào trong cửa sổ (tên đăng nhập ngẫu nhiên không làm map phình mãi). */
    @Scheduled(fixedRate = 60_000)
    public void sweep() {
        long now = clock.getAsLong();
        failures.keySet().forEach(k -> failures.computeIfPresent(k, (key, q) -> {
            evict(q, now);
            return q.isEmpty() ? null : q;
        }));
    }

    int trackedKeys() {
        return failures.size();
    }

    public void recordFailure(String username, String ip) {
        long now = clock.getAsLong();
        Deque<Long> q = failures.computeIfAbsent(key(username, ip), k -> new ArrayDeque<>());
        synchronized (q) {
            evict(q, now);
            q.addLast(now);
            while (q.size() > MAX_FAILURES) q.pollFirst(); // chỉ cần giữ N mốc gần nhất
        }
    }

    public void recordSuccess(String username, String ip) {
        failures.remove(key(username, ip));
    }

    private static void evict(Deque<Long> q, long now) {
        long cutoff = now - WINDOW.toMillis();
        while (!q.isEmpty() && q.peekFirst() <= cutoff) q.pollFirst();
    }
}
