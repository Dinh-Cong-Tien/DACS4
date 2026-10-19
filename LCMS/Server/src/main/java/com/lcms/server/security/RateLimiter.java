package com.lcms.server.security;

import java.util.ArrayDeque;
import java.util.Deque;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.stereotype.Component;

/** Giới hạn tần suất đơn giản trong bộ nhớ (cửa sổ trượt). */
@Component
public class RateLimiter {
    private final ConcurrentHashMap<String, Deque<Long>> hits = new ConcurrentHashMap<>();

    public void record(String key) {
        Deque<Long> d = hits.computeIfAbsent(key, k -> new ArrayDeque<>());
        synchronized (d) { d.addLast(System.currentTimeMillis()); }
    }

    public boolean isBlocked(String key, int max, long windowMs) {
        Deque<Long> d = hits.get(key);
        if (d == null) return false;
        long cutoff = System.currentTimeMillis() - windowMs;
        synchronized (d) {
            while (!d.isEmpty() && d.peekFirst() < cutoff) d.pollFirst();
            return d.size() >= max;
        }
    }

    public void clear(String key) { hits.remove(key); }
}
