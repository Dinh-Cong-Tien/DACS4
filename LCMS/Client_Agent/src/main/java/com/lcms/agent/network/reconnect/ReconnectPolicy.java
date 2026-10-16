package com.lcms.agent.network.reconnect;

import java.util.concurrent.ThreadLocalRandom;

/** Exponential backoff có jitter: 1s, 2s, 4s ... tối đa max. */
public final class ReconnectPolicy {
    private final long initialMs;
    private final long maxMs;
    private int attempt;

    public ReconnectPolicy(long initialMs, long maxMs) {
        this.initialMs = initialMs;
        this.maxMs = maxMs;
    }

    public long nextDelayMs() {
        long base = Math.min(maxMs, initialMs << Math.min(attempt, 20));
        attempt++;
        long jitter = ThreadLocalRandom.current().nextLong(base / 5 + 1);
        return Math.min(maxMs, base + jitter);
    }

    public void reset() { attempt = 0; }

    public int attempts() { return attempt; }
}
