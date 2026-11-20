package vn.edu.vku.labmaster.service;

import org.springframework.stereotype.Component;

import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.locks.ReentrantLock;
import java.util.function.Supplier;

/**
 * Mỗi phòng một ReentrantLock (docs/05 Mục 5): mọi thao tác đổi trạng thái máy của một phòng chạy tuần tự.
 * Không bao giờ giữ 2 lock phòng cùng lúc.
 */
@Component
public class RoomLocks {

    private final ConcurrentHashMap<Integer, ReentrantLock> locks = new ConcurrentHashMap<>();

    public void run(Integer roomId, Runnable action) {
        call(roomId, () -> {
            action.run();
            return null;
        });
    }

    public <T> T call(Integer roomId, Supplier<T> action) {
        ReentrantLock lock = locks.computeIfAbsent(roomId, k -> new ReentrantLock());
        lock.lock();
        try {
            return action.get();
        } finally {
            lock.unlock();
        }
    }
}
