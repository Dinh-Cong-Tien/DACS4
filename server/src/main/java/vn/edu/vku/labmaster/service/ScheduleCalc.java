package vn.edu.vku.labmaster.service;

import java.time.DayOfWeek;
import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.List;

/**
 * Tính toán lịch hẹn giờ – hàm THUẦN, không đụng DB/đồng hồ hệ thống (v1.6 – F3). Mọi mốc là giờ địa phương.
 * Bitmask ngày: T2=1, T3=2, T4=4, T5=8, T6=16, T7=32, CN=64 (= 1 &lt;&lt; (DayOfWeek.getValue() - 1)).
 */
public final class ScheduleCalc {

    private ScheduleCalc() {}

    /** Quá hạn hơn khoảng này (Server tắt / vừa bật lại) → ghi "Bỏ lỡ", KHÔNG chạy bù. */
    public static final Duration GRACE = Duration.ofMinutes(5);

    public enum Decision { NONE, RUN, MISSED }

    /** Kết quả: quyết định + mốc due tương ứng (null nếu NONE). */
    public record Due(Decision decision, LocalDateTime due) {
        static final Due NONE = new Due(Decision.NONE, null);
    }

    public static int bit(DayOfWeek d) {
        return 1 << (d.getValue() - 1);
    }

    /** [1..7] (1 = T2 … 7 = CN) → bitmask; rỗng/null → 0. */
    public static int toMask(List<Integer> days) {
        int m = 0;
        if (days != null) for (Integer d : days) if (d != null && d >= 1 && d <= 7) m |= 1 << (d - 1);
        return m;
    }

    public static List<Integer> fromMask(Integer mask) {
        List<Integer> out = new ArrayList<>();
        if (mask == null) return out;
        for (int d = 1; d <= 7; d++) if ((mask & (1 << (d - 1))) != 0) out.add(d);
        return out;
    }

    /** Mốc chạy gần nhất ≤ now (null nếu chưa có). Đúng một trong mask / runDate khác null. */
    public static LocalDateTime lastDue(Integer mask, LocalDate runDate, LocalTime time, LocalDateTime now) {
        if (runDate != null) {
            LocalDateTime d = runDate.atTime(time);
            return d.isAfter(now) ? null : d;
        }
        if (mask == null || mask == 0) return null;
        for (int back = 0; back <= 7; back++) {
            LocalDate day = now.toLocalDate().minusDays(back);
            if ((mask & bit(day.getDayOfWeek())) == 0) continue;
            LocalDateTime d = day.atTime(time);
            if (!d.isAfter(now)) return d;
        }
        return null;
    }

    /** Mốc chạy kế tiếp > now (null nếu không còn – lịch một lần đã qua). */
    public static LocalDateTime nextDue(Integer mask, LocalDate runDate, LocalTime time, LocalDateTime now) {
        if (runDate != null) {
            LocalDateTime d = runDate.atTime(time);
            return d.isAfter(now) ? d : null;
        }
        if (mask == null || mask == 0) return null;
        for (int fwd = 0; fwd <= 7; fwd++) {
            LocalDate day = now.toLocalDate().plusDays(fwd);
            if ((mask & bit(day.getDayOfWeek())) == 0) continue;
            LocalDateTime d = day.atTime(time);
            if (d.isAfter(now)) return d;
        }
        return null;
    }

    /**
     * @param lastRunAt lần chạy / bỏ lỡ gần nhất (null = chưa từng)
     * @param baseline  mốc tạo / sửa lịch: due trước mốc này KHÔNG chạy bù và không tính là bỏ lỡ
     */
    public static Due decide(Integer mask, LocalDate runDate, LocalTime time, LocalDateTime lastRunAt, LocalDateTime baseline,
                             LocalDateTime now) {
        LocalDateTime due = lastDue(mask, runDate, time, now);
        if (due == null) return Due.NONE;
        if (lastRunAt != null && !lastRunAt.isBefore(due)) return Due.NONE;
        if (baseline != null && due.isBefore(baseline)) return Due.NONE;
        if (Duration.between(due, now).compareTo(GRACE) > 0) return new Due(Decision.MISSED, due);
        return new Due(Decision.RUN, due);
    }

    /**
     * nextRunAt cho UI: mốc đang chờ chạy (đã tới nhưng runner chưa kịp chạy, trong 5 phút) hoặc mốc kế tiếp.
     * Tắt / lịch một lần đã chạy-bỏ lỡ → null.
     */
    public static LocalDateTime nextRunAt(boolean enabled, Integer mask, LocalDate runDate, LocalTime time, LocalDateTime lastRunAt,
                                          LocalDateTime baseline, LocalDateTime now) {
        if (!enabled) return null;
        Due d = decide(mask, runDate, time, lastRunAt, baseline, now);
        if (d.decision() == Decision.RUN) return d.due();
        LocalDateTime next = nextDue(mask, runDate, time, now);
        if (next != null && lastRunAt != null && !lastRunAt.isBefore(next)) return null;
        return next;
    }
}
