package vn.edu.vku.labmaster.service;

import jakarta.annotation.PreDestroy;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.Collection;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;
import java.util.function.Consumer;

/**
 * v1.7 – khóa có thời hạn (docs/03 Mục 2.3 {@code durationMinutes}). Một lệnh khóa N máy trong M phút tạo 1 nhóm hẹn
 * giờ; tới hạn → callback mở khóa các máy CÒN trong nhóm. Khóa / mở khóa tay một máy trước hạn → máy đó rời nhóm
 * ({@link #cancel}); nhóm rỗng → hủy hẹn giờ. Chỉ giữ trong bộ nhớ: Server khởi động lại thì máy vẫn khóa (an toàn,
 * {@code lock_requested} còn trong DB) cho tới khi giáo viên mở – ghi rõ trong tài liệu.
 */
@Component
public class LockTimers {

    public static final int MIN_MINUTES = 1;
    public static final int MAX_MINUTES = 240;

    private final ScheduledExecutorService exec = Executors.newSingleThreadScheduledExecutor(r -> {
        Thread t = new Thread(r, "lm-lock-timer");
        t.setDaemon(true);
        return t;
    });

    private static final class Group {
        final Set<Integer> ids = ConcurrentHashMap.newKeySet();
        final Instant at;
        volatile ScheduledFuture<?> future;

        Group(Collection<Integer> ids, Instant at) {
            this.ids.addAll(ids);
            this.at = at;
        }
    }

    private final Map<Integer, Group> byComputer = new ConcurrentHashMap<>();

    /**
     * Hẹn mở khóa {@code ids} sau {@code minutes} phút (các hẹn cũ của những máy này bị thay). {@code onExpire} nhận
     * danh sách máy còn trong nhóm lúc tới hạn (chạy trên thread hẹn giờ riêng).
     * @return thời điểm sẽ mở khóa.
     */
    public synchronized Instant schedule(Collection<Integer> ids, int minutes, Consumer<Set<Integer>> onExpire) {
        cancel(ids);
        Instant at = Instant.now().plus(Duration.ofMinutes(minutes));
        Group g = new Group(ids, at);
        ids.forEach(id -> byComputer.put(id, g));
        g.future = exec.schedule(() -> fire(g, onExpire), minutes, TimeUnit.MINUTES);
        return at;
    }

    private void fire(Group g, Consumer<Set<Integer>> onExpire) {
        Set<Integer> remaining;
        synchronized (this) {
            remaining = Set.copyOf(g.ids);
            remaining.forEach(id -> byComputer.remove(id, g));
            g.ids.clear();
        }
        if (!remaining.isEmpty()) onExpire.accept(remaining);
    }

    /** Khóa / mở khóa tay → bỏ hẹn của các máy này. */
    public synchronized void cancel(Collection<Integer> ids) {
        for (Integer id : ids) {
            Group g = byComputer.remove(id);
            if (g == null) continue;
            g.ids.remove(id);
            if (g.ids.isEmpty() && g.future != null) g.future.cancel(false);
        }
    }

    /** Thời điểm tự mở khóa của máy (rỗng nếu không hẹn). */
    public Optional<Instant> unlockAt(Integer computerId) {
        Group g = computerId == null ? null : byComputer.get(computerId);
        return g == null ? Optional.empty() : Optional.of(g.at);
    }

    /** Giờ địa phương (cho DTO / JSON như các mốc thời gian khác của API). */
    public LocalDateTime unlockAtLocal(Integer computerId) {
        return unlockAt(computerId).map(i -> LocalDateTime.ofInstant(i, ZoneId.systemDefault())).orElse(null);
    }

    /** Số giây còn lại (≥ 1) để gửi kèm LOCK_MACHINE; null nếu không hẹn. */
    public Integer remainingSeconds(Integer computerId) {
        return unlockAt(computerId)
                .map(at -> (int) Math.max(1, Math.ceil(Duration.between(Instant.now(), at).toMillis() / 1000.0)))
                .orElse(null);
    }

    @PreDestroy
    void shutdown() {
        exec.shutdownNow();
    }
}
