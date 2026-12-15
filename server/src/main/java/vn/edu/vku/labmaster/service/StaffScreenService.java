package vn.edu.vku.labmaster.service;

import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;

/**
 * v1.22 – Màn hình máy giảng viên (docs/03 Mục 7.9). App của giảng viên (Electron, đăng nhập tài khoản TEACHER) gửi ảnh
 * màn hình JPEG mỗi ~5 s; quản trị viên xem ảnh mới nhất ở Quản trị → Tài khoản mà KHÔNG cần LabAgent trên máy giảng viên.
 * Chỉ giữ ảnh mới nhất / tài khoản trong bộ nhớ (không ghi DB, mất khi Server khởi động lại).
 */
@Component
public class StaffScreenService {

    /** Ảnh 1280×720 JPEG chất lượng ~60 thường 60–200 KB; trần để chặn gói bất thường. */
    public static final int MAX_BYTES = 1024 * 1024;
    public static final int MAX_HOST = 64;

    /** Ảnh mới nhất của 1 tài khoản. */
    public record Shot(byte[] jpeg, LocalDateTime capturedAt, String host) {}

    private final ConcurrentHashMap<Integer, Shot> shots = new ConcurrentHashMap<>();
    private final Clock clock;

    public StaffScreenService() {
        this(Clock.systemDefaultZone());
    }

    StaffScreenService(Clock clock) {
        this.clock = clock;
    }

    /** @return false nếu ảnh không hợp lệ (rỗng, quá lớn, không phải JPEG). */
    public boolean put(Integer userId, byte[] jpeg, String host) {
        if (userId == null || jpeg == null || jpeg.length < 4 || jpeg.length > MAX_BYTES) return false;
        if ((jpeg[0] & 0xFF) != 0xFF || (jpeg[1] & 0xFF) != 0xD8) return false; // SOI của JPEG
        shots.put(userId, new Shot(jpeg, LocalDateTime.now(clock).truncatedTo(ChronoUnit.SECONDS), cleanHost(host)));
        return true;
    }

    public Optional<Shot> latest(Integer userId) {
        return userId == null ? Optional.empty() : Optional.ofNullable(shots.get(userId));
    }

    /** Xóa tài khoản → bỏ ảnh. */
    public void forget(Integer userId) {
        if (userId != null) shots.remove(userId);
    }

    static String cleanHost(String host) {
        if (host == null) return null;
        String h = host.replaceAll("[^A-Za-z0-9._-]", "").trim();
        if (h.isEmpty()) return null;
        return h.length() > MAX_HOST ? h.substring(0, MAX_HOST) : h;
    }
}
