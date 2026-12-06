package vn.edu.vku.labmaster.service;

import org.springframework.stereotype.Component;

import java.util.concurrent.ConcurrentHashMap;
import java.util.function.LongSupplier;

/**
 * v1.11 – chống spam STUDENT_MESSAGE (docs/01 0x0037): tối đa 1 tin / 2 giây / máy VÀ 30 tin / 10 phút / máy (cửa sổ
 * cố định). Hai điều kiện được kiểm cùng lúc, nguyên tử theo máy (tin bị từ chối không bị tính vào hạn mức nào).
 * Bộ nhớ: 1 mục / máy (số máy có hạn).
 */
@Component
public class StudentMessageLimiter {

    public static final long MIN_GAP_MS = 2_000;
    public static final int WINDOW_MAX = 30;
    public static final long WINDOW_MS = 10 * 60_000;

    private record State(long lastMs, long windowStartMs, int count) {}

    private final ConcurrentHashMap<Integer, State> states = new ConcurrentHashMap<>();
    private LongSupplier clock = System::currentTimeMillis;

    void setClock(LongSupplier clock) {
        this.clock = clock;
    }

    /** @return true nếu tin được nhận (đã tính vào hạn mức). */
    public boolean tryAcquire(Integer computerId) {
        if (computerId == null) return false;
        long now = clock.getAsLong();
        boolean[] ok = {false};
        states.compute(computerId, (k, s) -> {
            if (s == null) {
                ok[0] = true;
                return new State(now, now, 1);
            }
            if (now - s.lastMs() < MIN_GAP_MS) return s;
            boolean newWindow = now - s.windowStartMs() >= WINDOW_MS;
            if (!newWindow && s.count() >= WINDOW_MAX) return s;
            ok[0] = true;
            return newWindow ? new State(now, now, 1) : new State(now, s.windowStartMs(), s.count() + 1);
        });
        return ok[0];
    }
}
