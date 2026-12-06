package vn.edu.vku.labmaster.service.grading;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.file.Path;
import java.util.List;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * v1.16 – {@link ProcessRunner} thật bằng {@link ProcessBuilder}. Mỗi lần chạy dùng 3 luồng daemon ngắn hạn: ghi stdin,
 * đọc stdout (có trần), đọc stderr (có trần, phần thừa bị bỏ). Quá giờ / quá trần stdout → hủy CẢ CÂY tiến trình
 * ({@link ProcessHandle#descendants()} rồi chính tiến trình) – chương trình sinh viên tự mở tiến trình con cũng bị dừng.
 */
public class LocalProcessRunner implements ProcessRunner {

    private static final Logger log = LoggerFactory.getLogger(LocalProcessRunner.class);

    @Override
    public Result run(List<String> command, Path workDir, byte[] stdin, long timeoutMs, int stdoutLimit, int stderrLimit)
            throws IOException {
        ProcessBuilder pb = new ProcessBuilder(command).directory(workDir.toFile());
        long start = System.nanoTime();
        Process p = pb.start();
        AtomicBoolean overflow = new AtomicBoolean(false);
        Capture out = new Capture(p.getInputStream(), stdoutLimit, true, () -> {
            overflow.set(true);
            killTree(p);
        });
        Capture err = new Capture(p.getErrorStream(), stderrLimit, false, null);
        Thread tOut = daemon(out, "grader-out");
        Thread tErr = daemon(err, "grader-err");
        Thread tIn = daemon(() -> {
            try (OutputStream os = p.getOutputStream()) {
                if (stdin != null && stdin.length > 0) os.write(stdin);
            } catch (IOException ignored) {
                // tiến trình đã thoát / không đọc stdin – bình thường
            }
        }, "grader-in");
        tOut.start();
        tErr.start();
        tIn.start();
        boolean finished;
        try {
            finished = p.waitFor(timeoutMs, TimeUnit.MILLISECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            killTree(p);
            throw new IOException("Bị ngắt khi đang chạy tiến trình", e);
        }
        long timeMs = (System.nanoTime() - start) / 1_000_000;
        boolean timedOut = !finished && !overflow.get();
        if (!finished) killTree(p);
        else killDescendants(p); // tiến trình con còn sót (chạy nền) cũng phải dừng
        try {
            p.waitFor(5, TimeUnit.SECONDS);
            tOut.join(3000);
            tErr.join(3000);
            tIn.join(1000);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
        if (tOut.isAlive() || tErr.isAlive()) {
            // Cháu chắt còn giữ ống dẫn – đóng phía ta để luồng đọc thoát
            closeQuietly(p.getInputStream());
            closeQuietly(p.getErrorStream());
        }
        int exit = p.isAlive() ? -1 : p.exitValue();
        return new Result(exit, timedOut, overflow.get(), out.bytes(), err.bytes(), timeMs);
    }

    static void killTree(Process p) {
        killDescendants(p);
        p.destroyForcibly();
    }

    private static void killDescendants(Process p) {
        try {
            p.toHandle().descendants().forEach(ProcessHandle::destroyForcibly);
        } catch (RuntimeException e) {
            log.debug("Không liệt kê được tiến trình con: {}", e.toString());
        }
    }

    private static Thread daemon(Runnable r, String name) {
        Thread t = new Thread(r, name);
        t.setDaemon(true);
        return t;
    }

    private static void closeQuietly(InputStream in) {
        try {
            in.close();
        } catch (IOException ignored) {
            // bỏ qua
        }
    }

    /** Đọc luồng tới trần; {@code stopOnOverflow} → gọi {@code onOverflow} rồi dừng, ngược lại đọc bỏ phần thừa. */
    private static final class Capture implements Runnable {
        private final InputStream in;
        private final int limit;
        private final boolean stopOnOverflow;
        private final Runnable onOverflow;
        private final ByteArrayOutputStream buf = new ByteArrayOutputStream();

        Capture(InputStream in, int limit, boolean stopOnOverflow, Runnable onOverflow) {
            this.in = in;
            this.limit = limit;
            this.stopOnOverflow = stopOnOverflow;
            this.onOverflow = onOverflow;
        }

        @Override
        public void run() {
            byte[] b = new byte[8192];
            try {
                int n;
                while ((n = in.read(b)) >= 0) {
                    synchronized (buf) {
                        int room = limit - buf.size();
                        if (n > room) {
                            if (room > 0) buf.write(b, 0, room);
                            if (stopOnOverflow) {
                                if (onOverflow != null) onOverflow.run();
                                return;
                            }
                        } else {
                            buf.write(b, 0, n);
                        }
                    }
                }
            } catch (IOException ignored) {
                // luồng bị đóng khi hủy tiến trình
            }
        }

        byte[] bytes() {
            synchronized (buf) {
                return buf.toByteArray();
            }
        }
    }
}
