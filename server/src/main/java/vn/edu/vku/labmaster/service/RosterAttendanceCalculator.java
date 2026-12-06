package vn.edu.vku.labmaster.service;

import vn.edu.vku.labmaster.entity.SessionParticipant;
import vn.edu.vku.labmaster.entity.StudentAttendanceOverride;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Duration;
import java.time.LocalDateTime;
import java.util.Collection;
import java.util.Locale;
import java.util.Set;

/**
 * Chuyên cần theo người ở buổi có lớp (v1.13 – docs/03 Mục 18, docs/05 Mục 13). Hàm thuần, không truy cập DB – dùng
 * chung cho báo cáo cuối buổi (14.5), bảng chuyên cần (18.1), hồ sơ (18.3) và thống kê lớp (18.4).
 *
 * <ul>
 *   <li>Trạng thái tự động: không vào buổi → ABSENT; đã được vào (ADMITTED) → PRESENT, hoặc LATE nếu admitted_at sau
 *       giờ bắt đầu + 15 phút; đang chờ / bị từ chối → PENDING / REJECTED (14.5) – ở hồ sơ chuyên cần tính là ABSENT.</li>
 *   <li>Ghi đè (student_attendance_overrides) thay trạng thái tự động (thêm EXCUSED = vắng có phép).</li>
 *   <li>Tỉ lệ = (PRESENT + LATE) / (số buổi − EXCUSED), làm tròn 2 chữ số; mẫu số 0 → null.</li>
 *   <li>atRisk: ≥ 3 buổi và (ABSENT ≥ 3 hoặc tỉ lệ &lt; 80 %).</li>
 * </ul>
 */
public final class RosterAttendanceCalculator {

    public static final Duration LATE_AFTER = Duration.ofMinutes(15);
    public static final Set<String> OVERRIDE_STATUSES = Set.of("PRESENT", "LATE", "ABSENT", "EXCUSED");
    public static final int AT_RISK_MIN_SESSIONS = 3;
    public static final int AT_RISK_ABSENT = 3;
    public static final double AT_RISK_RATE = 0.8;

    private RosterAttendanceCalculator() {}

    /**
     * Trạng thái của 1 ô. status = trạng thái cuối; autoStatus = tự tính (PRESENT | LATE | ABSENT | PENDING | REJECTED);
     * overridden = có ghi đè.
     */
    public record Cell(String status, String autoStatus, boolean overridden, String note, Integer updatedBy,
                       LocalDateTime updatedAt) {}

    /** Thống kê 1 người qua nhiều buổi. rate null khi mẫu số = 0. */
    public record Stats(int sessions, int present, int late, int absent, int excused, Double rate, boolean atRisk) {}

    /** Trạng thái tự động theo người vào buổi (null = không vào). Giữ PENDING / REJECTED cho báo cáo 14.5. */
    public static String autoStatus(SessionParticipant p, LocalDateTime sessionStart) {
        if (p == null) return "ABSENT";
        if (!SessionParticipant.ADMITTED.equals(p.getStatus())) return p.getStatus();
        LocalDateTime lateAfter = sessionStart == null ? null : sessionStart.plus(LATE_AFTER);
        return lateAfter != null && p.getAdmittedAt() != null && p.getAdmittedAt().isAfter(lateAfter) ? "LATE" : "PRESENT";
    }

    /** Ô của báo cáo cuối buổi (14.5): giữ PENDING / REJECTED khi không có ghi đè. */
    public static Cell reportCell(SessionParticipant p, LocalDateTime sessionStart, StudentAttendanceOverride o) {
        String auto = autoStatus(p, sessionStart);
        if (o == null) return new Cell(auto, auto, false, null, null, null);
        return new Cell(o.getStatus(), auto, true, o.getNote(), o.getUpdatedBy(), o.getUpdatedAt());
    }

    /** Ô của hồ sơ chuyên cần (18.x): chờ duyệt / bị từ chối = ABSENT. */
    public static Cell cell(SessionParticipant p, LocalDateTime sessionStart, StudentAttendanceOverride o) {
        Cell c = reportCell(p, sessionStart, o);
        String auto = attendanceOnly(c.autoStatus());
        return new Cell(c.overridden() ? c.status() : auto, auto, c.overridden(), c.note(), c.updatedBy(), c.updatedAt());
    }

    /** PENDING / REJECTED (hoặc lạ) → ABSENT. */
    public static String attendanceOnly(String status) {
        if (status == null) return "ABSENT";
        String s = status.toUpperCase(Locale.ROOT);
        return OVERRIDE_STATUSES.contains(s) ? s : "ABSENT";
    }

    /** Thống kê từ trạng thái cuối của các ô (mỗi phần tử = 1 buổi). */
    public static Stats stats(Collection<String> statuses) {
        int present = 0, late = 0, absent = 0, excused = 0;
        for (String raw : statuses) {
            switch (attendanceOnly(raw)) {
                case "PRESENT" -> present++;
                case "LATE" -> late++;
                case "EXCUSED" -> excused++;
                default -> absent++;
            }
        }
        int sessions = statuses.size();
        int counted = sessions - excused;
        Double rate = rate(present + late, counted);
        // atRisk so với tỉ lệ CHƯA làm tròn (0.795 vẫn < 80 %)
        Double exact = counted <= 0 ? null : (double) (present + late) / counted;
        return new Stats(sessions, present, late, absent, excused, rate, atRisk(sessions, absent, exact));
    }

    /** attended / counted, làm tròn 2 chữ số; counted ≤ 0 → null. */
    public static Double rate(long attended, long counted) {
        if (counted <= 0) return null;
        return round2((double) attended / counted);
    }

    public static boolean atRisk(int sessions, int absent, Double rate) {
        if (sessions < AT_RISK_MIN_SESSIONS) return false;
        return absent >= AT_RISK_ABSENT || (rate != null && rate < AT_RISK_RATE);
    }

    public static Double round2(double v) {
        return BigDecimal.valueOf(v).setScale(2, RoundingMode.HALF_UP).doubleValue();
    }
}
