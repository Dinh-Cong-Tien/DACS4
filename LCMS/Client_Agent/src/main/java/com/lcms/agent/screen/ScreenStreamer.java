package com.lcms.agent.screen;

import com.lcms.agent.network.connection.ServerConnection;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.atomic.AtomicLong;

/** Luồng gửi SCREEN_FRAME định kỳ. Grid = ảnh nhỏ FPS thấp; Focus = ảnh lớn hơn FPS cao hơn. */
public final class ScreenStreamer {
    private final ScreenCapturer capturer = new ScreenCapturer();
    private final AtomicLong seq = new AtomicLong();
    private volatile Thread worker;
    private volatile boolean running;

    public boolean isAvailable() { return capturer.isAvailable(); }

    public synchronized void start(ServerConnection conn, String mode, int fps, int width, float quality) {
        stop();
        final int safeFps = Math.max(1, Math.min(30, fps));
        final int safeWidth = Math.max(160, Math.min(1920, width));
        running = true;
        Thread t = new Thread(() -> loop(conn, mode, safeFps, safeWidth, quality), "screen-streamer");
        t.setDaemon(true);
        worker = t;
        t.start();
    }

    public synchronized void stop() {
        running = false;
        Thread t = worker;
        if (t != null) t.interrupt();
        worker = null;
    }

    public boolean isRunning() { return running; }

    private void loop(ServerConnection conn, String mode, int fps, int width, float quality) {
        long interval = 1000L / fps;
        while (running && !conn.isClosed()) {
            long t0 = System.currentTimeMillis();
            try {
                ScreenCapturer.Frame f = capturer.capture(width, quality);
                Map<String, Object> p = new LinkedHashMap<>();
                p.put("mode", mode);
                p.put("width", f.width());
                p.put("height", f.height());
                p.put("seq", seq.incrementAndGet());
                p.put("format", "jpeg");
                p.put("data", f.base64Jpeg());
                conn.send("SCREEN_FRAME", null, p);
                long sleep = interval - (System.currentTimeMillis() - t0);
                if (sleep > 0) Thread.sleep(sleep);
            } catch (InterruptedException e) {
                return;
            } catch (Exception e) {
                System.err.println("[screen] dừng stream: " + e.getMessage());
                running = false;
                return;
            }
        }
    }
}
