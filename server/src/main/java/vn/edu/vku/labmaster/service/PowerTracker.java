package vn.edu.vku.labmaster.service;

import org.springframework.stereotype.Component;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;

/**
 * v1.7 – lệnh khởi động lại / tắt máy có đếm ngược (docs/03 Mục 2.3 {@code delaySeconds}) đang chờ trên từng máy, để
 * Dashboard hiện "Sẽ tắt lúc 09:31:05" và cho phép hủy ({@code CANCEL_POWER}). Hết hạn + 60 s (máy đã tắt / khởi động
 * lại, phiên TCP sẽ đóng) → tự quên. Chỉ trong bộ nhớ.
 */
@Component
public class PowerTracker {

    /** Thời gian giữ thêm sau hạn để lệnh hủy muộn vẫn tìm thấy (máy chậm tắt). */
    static final Duration GRACE = Duration.ofSeconds(60);

    public record Pending(String action, Instant executeAt) {
        public LocalDateTime executeAtLocal() {
            return LocalDateTime.ofInstant(executeAt, ZoneId.systemDefault());
        }
    }

    private final Map<Integer, Pending> pending = new ConcurrentHashMap<>();

    public Pending put(Integer computerId, String action, int delaySeconds) {
        Pending p = new Pending(action, Instant.now().plusSeconds(delaySeconds));
        pending.put(computerId, p);
        return p;
    }

    /** Lệnh còn hiệu lực của máy (đã quá hạn + GRACE → xóa và trả rỗng). */
    public Optional<Pending> get(Integer computerId) {
        if (computerId == null) return Optional.empty();
        Pending p = pending.get(computerId);
        if (p == null) return Optional.empty();
        if (Instant.now().isAfter(p.executeAt().plus(GRACE))) {
            pending.remove(computerId, p);
            return Optional.empty();
        }
        return Optional.of(p);
    }

    /** Hủy (hoặc máy đã kết nối lại sau khi khởi động – lệnh cũ không còn ý nghĩa). */
    public Optional<Pending> remove(Integer computerId) {
        return Optional.ofNullable(computerId == null ? null : pending.remove(computerId));
    }
}
