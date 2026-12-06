package vn.edu.vku.labmaster.service.grading;

import jakarta.annotation.PreDestroy;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * v1.16 – hàng đợi riêng của máy chấm + phân tích độ giống: ĐÚNG 2 luồng nền (daemon), không chặn luồng request / TCP.
 * Hàng đợi không giới hạn là chủ ý (mỗi việc là 1 bài nộp; số bài ≤ số máy × số lần nộp) – khác với pool TCP.
 */
@Component
public class GradingQueue {

    public static final int THREADS = 2;

    private final ExecutorService executor;

    @Autowired
    public GradingQueue() {
        AtomicInteger n = new AtomicInteger();
        this.executor = new ThreadPoolExecutor(THREADS, THREADS, 0, TimeUnit.MILLISECONDS, new LinkedBlockingQueue<>(), r -> {
            Thread t = new Thread(r, "grading-" + n.incrementAndGet());
            t.setDaemon(true);
            return t;
        });
    }

    /** Kiểm thử: executor tùy chọn (vd. chạy ngay trên luồng gọi). */
    public GradingQueue(ExecutorService executor) {
        this.executor = executor;
    }

    public void submit(Runnable task) {
        executor.execute(task);
    }

    @PreDestroy
    void shutdown() {
        executor.shutdownNow();
    }
}
