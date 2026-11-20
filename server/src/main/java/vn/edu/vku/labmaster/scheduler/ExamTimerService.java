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

    public void schedule(Integer examId, Instant at, Runnable task) {
        ScheduledFuture<?> f = scheduler.schedule(() -> {
            timers.remove(examId);
            task.run();
        }, at);
        ScheduledFuture<?> old = timers.put(examId, f);
        if (old != null) old.cancel(false);
    }

    public void cancel(Integer examId) {
        ScheduledFuture<?> f = timers.remove(examId);
        if (f != null) f.cancel(false);
    }

    public boolean isScheduled(Integer examId) {
        return timers.containsKey(examId);
    }
}
