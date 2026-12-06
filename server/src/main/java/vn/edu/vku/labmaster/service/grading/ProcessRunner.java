package vn.edu.vku.labmaster.service.grading;

import java.io.IOException;
import java.nio.file.Path;
import java.util.List;

/** v1.16 – chạy 1 tiến trình con có giới hạn (tách ra để unit test giả lập được). */
public interface ProcessRunner {

    /**
     * @param stdin        ghi hết rồi đóng (null = đóng ngay)
     * @param timeoutMs    quá hạn → hủy CẢ CÂY tiến trình, {@code timedOut = true}
     * @param stdoutLimit  vượt → hủy cả cây, {@code outputLimit = true} (stdout giữ đúng {@code stdoutLimit} byte đầu)
     * @param stderrLimit  phần vượt bị bỏ (vẫn đọc tiếp để tiến trình không bị chặn)
     * @throws IOException không khởi động được tiến trình (vd. không có java)
     */
    Result run(List<String> command, Path workDir, byte[] stdin, long timeoutMs, int stdoutLimit, int stderrLimit)
            throws IOException;

    record Result(int exitCode, boolean timedOut, boolean outputLimit, byte[] stdout, byte[] stderr, long timeMs) {}
}
