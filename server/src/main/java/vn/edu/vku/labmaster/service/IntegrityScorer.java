package vn.edu.vku.labmaster.service;

import vn.edu.vku.labmaster.entity.ExamViolation;
import vn.edu.vku.labmaster.entity.IntegrityVerdict;
import vn.edu.vku.labmaster.entity.ReviewStatus;
import vn.edu.vku.labmaster.entity.ViolationSeverity;
import vn.edu.vku.labmaster.entity.ViolationType;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.*;

/**
 * v1.15 – điểm rủi ro gian lận của 1 máy trong 1 ca thi (docs/05 Mục 14). Hàm THUẦN (không DB, không trạng thái).
 *
 * <ul>
 *   <li>Chỉ đếm vi phạm {@code severity = WARN} và {@code review_status ≠ DISMISSED}.</li>
 *   <li>Mỗi loại có n lần: điểm = w × (1 + 0.5 × (min(n,3) − 1)) → n=1: w; n=2: 1.5w; n≥3: 2w.</li>
 *   <li>Tổng làm tròn (HALF_UP), tối đa 100. Mức: 0 NONE, 1–29 LOW, 30–59 MEDIUM, ≥ 60 HIGH.</li>
 * </ul>
 */
public final class IntegrityScorer {

    private IntegrityScorer() {}

    /** Thứ tự cố định (cũng là thứ tự trả trong {@code weights} của docs/03 19.1). */
    public static final Map<String, Integer> WEIGHTS;

    static {
        Map<String, Integer> w = new LinkedHashMap<>();
        w.put(ViolationType.VM_DETECTED.name(), 40);
        w.put(ViolationType.MULTI_MONITOR.name(), 25);
        w.put(ViolationType.USB_DEVICE.name(), 25);
        w.put(ViolationType.TOOL_BLOCKED.name(), 20);
        w.put(ViolationType.AGENT_DISCONNECTED.name(), 10);
        w.put(ViolationType.FOCUS_LOST.name(), 10);
        WEIGHTS = Collections.unmodifiableMap(w);
    }

    public static final int MAX_SCORE = 100;

    public enum Level {
        NONE("Không có dấu hiệu"), LOW("Thấp"), MEDIUM("Trung bình"), HIGH("Cao");

        private final String label;

        Level(String label) { this.label = label; }

        public String label() { return label; }
    }

    /** 1 dòng phân tích: loại × số lần × điểm (chưa làm tròn, vd. 37.5). */
    public record Part(String type, int count, double points) {}

    /** @param counts số lần theo loại (chỉ WARN chưa DISMISSED), thứ tự theo {@link #WEIGHTS}. */
    public record Result(int score, Level level, Map<String, Integer> counts, List<Part> breakdown) {}

    /** Vi phạm có được tính điểm không. */
    public static boolean counts(ExamViolation v) {
        return v != null && v.getViolationType() != null
                && (v.getSeverity() == null || v.getSeverity() == ViolationSeverity.WARN)
                && v.getReviewStatus() != ReviewStatus.DISMISSED
                && !isReconnectFollowUp(v);
    }

    /**
     * 1 lần mất kết nối ghi 2 dòng AGENT_DISCONNECTED ("Mất kết nối…" lúc rớt + "Kết nối lại sau N giây…" lúc về).
     * Chỉ tính dòng rớt (1 sự cố = 1 lần); dòng "Kết nối lại" chỉ để giảng viên xem thời gian rời bài.
     */
    static boolean isReconnectFollowUp(ExamViolation v) {
        return v.getViolationType() == ViolationType.AGENT_DISCONNECTED
                && v.getDetails() != null && v.getDetails().startsWith("Kết nối lại");
    }

    public static Result score(Collection<ExamViolation> violations) {
        Map<String, Integer> n = new HashMap<>();
        if (violations != null) {
            for (ExamViolation v : violations) {
                if (counts(v)) n.merge(v.getViolationType().name(), 1, Integer::sum);
            }
        }
        return scoreCounts(n);
    }

    /** Tính từ bảng số lần theo loại (loại không có trọng số → bỏ qua). */
    public static Result scoreCounts(Map<String, Integer> countsByType) {
        Map<String, Integer> counts = new LinkedHashMap<>();
        List<Part> parts = new ArrayList<>();
        double total = 0;
        for (var e : WEIGHTS.entrySet()) {
            int c = countsByType == null ? 0 : countsByType.getOrDefault(e.getKey(), 0);
            if (c <= 0) continue;
            double pts = points(e.getValue(), c);
            counts.put(e.getKey(), c);
            parts.add(new Part(e.getKey(), c, pts));
            total += pts;
        }
        int score = (int) Math.min(MAX_SCORE, Math.round(total));
        return new Result(score, level(score), counts, parts);
    }

    /** w × (1 + 0.5 × (min(n,3) − 1)). */
    public static double points(int weight, int n) {
        if (n <= 0) return 0;
        return weight * (1 + 0.5 * (Math.min(n, 3) - 1));
    }

    public static Level level(int score) {
        if (score <= 0) return Level.NONE;
        if (score < 30) return Level.LOW;
        if (score < 60) return Level.MEDIUM;
        return Level.HIGH;
    }

    /** CHEATING + voidScore → 0; ngược lại điểm bài (có thể null nếu chưa nộp). Không sửa exam_submissions.score. */
    public static BigDecimal finalScore(BigDecimal score, IntegrityVerdict verdict, boolean voidScore) {
        if (verdict == IntegrityVerdict.CHEATING && voidScore) return BigDecimal.ZERO.setScale(2, RoundingMode.UNNECESSARY);
        return score;
    }
}
