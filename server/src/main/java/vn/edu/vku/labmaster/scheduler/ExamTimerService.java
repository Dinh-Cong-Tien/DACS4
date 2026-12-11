package vn.edu.vku.labmaster.scheduler;

import org.springframework.scheduling.TaskScheduler;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ScheduledFuture;

/**
 * Hẹn giờ theo examId (tự kết thúc ca, hẹn FINISHED sau 10s). Nằm trong bộ nhớ → ExamService đặt lại khi khởi động.
 * Dùng TaskScheduler dùng chung, không bao giờ Thread.sleep.
 */
@Service
public class ExamTimerService {

    private final TaskScheduler scheduler;
    private final ConcurrentHashMap<Integer, ScheduledFuture<?>> timers = new ConcurrentHashMap<>();

    public ExamTimerService(TaskScheduler scheduler) {
        this.scheduler = scheduler;
    }

    /**
     * v1.19: tác vụ chỉ gỡ ĐÚNG hẹn giờ của nó ({@code remove(examId, f)}) – trước đây {@code remove(examId)} vô điều kiện:
     * mốc đã qua (chạy ngay) → gỡ trước khi {@code put} → để lại future đã xong trong map; hoặc gỡ nhầm hẹn giờ MỚI hơn.
     */
    public void schedule(Integer examId, Instant at, Runnable task) {
        java.util.concurrent.CompletableFuture<ScheduledFuture<?>> self = new java.util.concurrent.CompletableFuture<>();
        ScheduledFuture<?> f = scheduler.schedule(() -> {
            ScheduledFuture<?> mine = self.join(); // chờ put xong (rất ngắn) rồi mới gỡ đúng mục của mình
            timers.remove(examId, mine);
            task.run();
        }, at);
        ScheduledFuture<?> old = timers.put(examId, f);
        self.complete(f);
        if (old != null && old != f) old.cancel(false);
    }

    public void cancel(Integer examId) {
        ScheduledFuture<?> f = timers.remove(examId);
        if (f != null) f.cancel(false);
    }

    public boolean isScheduled(Integer examId) {
        return timers.containsKey(examId);
    }
}
