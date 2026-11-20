package vn.edu.vku.labmaster.service;

import java.util.concurrent.ConcurrentHashMap;
import java.util.function.LongSupplier;

/**
 * Giới hạn số sự kiện / khóa / cửa sổ thời gian cố định (vd. APP_BLOCKED: 30 gói / máy / phút – docs/01 0x0061).
 * Cửa sổ cố định: đơn giản, O(1) bộ nhớ mỗi khóa; đủ để chống một Agent lỗi làm ngập DB.
 */
public class PerKeyRateLimiter {

    private record Window(long startMs, int count) {}

    private final int max;
    private final long windowMs;
    private final LongSupplier clock;
    private final ConcurrentHashMap<Object, Window> windows = new ConcurrentHashMap<>();

    public PerKeyRateLimiter(int max, long windowMs, LongSupplier clock) {
        this.max = max;
        this.windowMs = windowMs;
        this.clock = clock;
    }

    /** @return true nếu sự kiện được phép (đã tính vào hạn mức). */
    public boolean tryAcquire(Object key) {
        long now = clock.getAsLong();
        boolean[] ok = {false};
        windows.compute(key, (k, w) -> {
            if (w == null || now - w.startMs() >= windowMs) {
                ok[0] = true;
                return new Window(now, 1);
            }
            if (w.count() < max) {
                ok[0] = true;
                return new Window(w.startMs(), w.count() + 1);
            }
            return w;
        });
        return ok[0];
    }

    public void forget(Object key) {
        windows.remove(key);
    }
}
