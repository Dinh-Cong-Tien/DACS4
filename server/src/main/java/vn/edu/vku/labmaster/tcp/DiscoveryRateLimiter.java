package vn.edu.vku.labmaster.tcp;

import java.util.HashMap;
import java.util.Map;
import java.util.function.LongSupplier;

/**
 * Giới hạn phản hồi discovery: tối đa {@code maxPerSecond} lần / giây / IP nguồn (bộ đếm theo từng giây).
 * Chống dùng Server làm "loa khuếch đại" UDP. Sang giây mới thì xóa toàn bộ bộ đếm của giây cũ
 * → map không phình qua các giây. Trong CÙNG một giây, kẻ tấn công giả hàng chục nghìn IP nguồn vẫn có thể làm map
 * lớn dần → chặn trần {@code maxTrackedIps}: đầy thì IP mới bị từ chối tới hết giây đó (IP đã đếm vẫn được xét bình thường).
 */
public class DiscoveryRateLimiter {

    public static final int DEFAULT_MAX_TRACKED_IPS = 4096;

    private final int maxPerSecond;
    private final int maxTrackedIps;
    private final LongSupplier clock;
    private final Map<String, Integer> counts = new HashMap<>();
    private long currentSecond = Long.MIN_VALUE;

    public DiscoveryRateLimiter(int maxPerSecond, LongSupplier clock) {
        this(maxPerSecond, DEFAULT_MAX_TRACKED_IPS, clock);
    }

    public DiscoveryRateLimiter(int maxPerSecond, int maxTrackedIps, LongSupplier clock) {
        this.maxPerSecond = maxPerSecond;
        this.maxTrackedIps = maxTrackedIps;
        this.clock = clock;
    }

    /** @return true nếu còn được trả lời IP này trong giây hiện tại (đã tính cả lần này). */
    public synchronized boolean allow(String ip) {
        long sec = Math.floorDiv(clock.getAsLong(), 1000L);
        if (sec != currentSecond) {
            counts.clear();
            currentSecond = sec;
        }
        Integer seen = counts.get(ip);
        if (seen == null && counts.size() >= maxTrackedIps) return false;
        int n = seen == null ? 1 : seen + 1;
        counts.put(ip, n);
        return n <= maxPerSecond;
    }

    synchronized int trackedIps() {
        return counts.size();
    }
}
