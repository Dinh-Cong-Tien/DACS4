package com.lcms.agent.monitoring;

import java.util.Random;

/** Sinh số liệu CPU/RAM giả lập dạng random-walk, khác nhau theo từng thiết bị (dùng khi demo nhiều Agent trên một máy). */
public final class MetricSimulator {
    private final Random rnd;
    private final long startMs = System.currentTimeMillis();
    private final int spikeAfterSec;
    private double cpu;
    private double ram;

    public MetricSimulator(String deviceCode, int spikeAfterSec) {
        this.rnd = new Random(deviceCode.hashCode());
        this.spikeAfterSec = spikeAfterSec;
        this.cpu = 10 + rnd.nextInt(30);
        this.ram = 35 + rnd.nextInt(30);
    }

    public double cpu() {
        cpu = clamp(cpu + (rnd.nextDouble() - 0.5) * 8, 4, 65);
        if (spikeAfterSec > 0) {
            long t = (System.currentTimeMillis() - startMs) / 1000;
            if (t >= spikeAfterSec && t < spikeAfterSec + 40) return Math.round((93 + rnd.nextDouble() * 5) * 100.0) / 100.0;
        }
        return Math.round(cpu * 100.0) / 100.0;
    }

    public double ram() {
        ram = clamp(ram + (rnd.nextDouble() - 0.5) * 2, 25, 85);
        return Math.round(ram * 100.0) / 100.0;
    }

    private static double clamp(double v, double lo, double hi) { return Math.max(lo, Math.min(hi, v)); }
}
