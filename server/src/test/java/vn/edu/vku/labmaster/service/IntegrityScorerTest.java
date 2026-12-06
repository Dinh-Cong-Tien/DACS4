package vn.edu.vku.labmaster.service;

import org.junit.jupiter.api.Test;
import vn.edu.vku.labmaster.entity.*;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/** v1.15 – IntegrityScorer (docs/05 Mục 14): trọng số, hệ số n=1/2/3+, trần 100, loại INFO/DISMISSED, mức. */
class IntegrityScorerTest {

    static ExamViolation v(ViolationType t) {
        return new ExamViolation(7, 5, t, null, null, ViolationSeverity.WARN);
    }

    static List<ExamViolation> many(ViolationType t, int n) {
        List<ExamViolation> l = new ArrayList<>();
        for (int i = 0; i < n; i++) l.add(v(t));
        return l;
    }

    @Test
    void weights_matchContract_inFixedOrder() {
        assertThat(IntegrityScorer.WEIGHTS).containsExactly(
                Map.entry("VM_DETECTED", 40), Map.entry("MULTI_MONITOR", 25), Map.entry("USB_DEVICE", 25),
                Map.entry("TOOL_BLOCKED", 20), Map.entry("AGENT_DISCONNECTED", 10), Map.entry("FOCUS_LOST", 10));
        for (var e : IntegrityScorer.WEIGHTS.entrySet()) {
            assertThat(IntegrityScorer.score(List.of(v(ViolationType.valueOf(e.getKey())))).score()).isEqualTo(e.getValue());
        }
    }

    @Test
    void multiplier_n1_n2_n3plus() {
        assertThat(IntegrityScorer.score(many(ViolationType.FOCUS_LOST, 1)).score()).isEqualTo(10);
        assertThat(IntegrityScorer.score(many(ViolationType.FOCUS_LOST, 2)).score()).isEqualTo(15);
        assertThat(IntegrityScorer.score(many(ViolationType.FOCUS_LOST, 3)).score()).isEqualTo(20);
        assertThat(IntegrityScorer.score(many(ViolationType.FOCUS_LOST, 9)).score()).isEqualTo(20);
        // 1.5 × 25 = 37.5 → làm tròn 38
        assertThat(IntegrityScorer.score(many(ViolationType.USB_DEVICE, 2)).score()).isEqualTo(38);
        IntegrityScorer.Result r = IntegrityScorer.score(many(ViolationType.USB_DEVICE, 2));
        assertThat(r.breakdown()).containsExactly(new IntegrityScorer.Part("USB_DEVICE", 2, 37.5));
        assertThat(r.counts()).containsExactly(Map.entry("USB_DEVICE", 2));
    }

    @Test
    void sumOfTypes_cappedAt100() {
        List<ExamViolation> l = new ArrayList<>();
        l.addAll(many(ViolationType.FOCUS_LOST, 3));  // 20
        l.addAll(many(ViolationType.USB_DEVICE, 1));  // 25
        assertThat(IntegrityScorer.score(l).score()).isEqualTo(45);
        assertThat(IntegrityScorer.score(l).level()).isEqualTo(IntegrityScorer.Level.MEDIUM);
        l.addAll(many(ViolationType.VM_DETECTED, 3));    // 80
        l.addAll(many(ViolationType.MULTI_MONITOR, 3));  // 50
        assertThat(IntegrityScorer.score(l).score()).isEqualTo(100);
        assertThat(IntegrityScorer.score(l).level()).isEqualTo(IntegrityScorer.Level.HIGH);
    }

    @Test
    void infoAndDismissed_excluded_confirmedAndPendingCounted() {
        ExamViolation info = new ExamViolation(7, 5, ViolationType.TOOL_BLOCKED, "Khi phát đề đã tắt 2 chương trình", null,
                ViolationSeverity.INFO);
        ExamViolation dismissed = v(ViolationType.VM_DETECTED);
        dismissed.setReviewStatus(ReviewStatus.DISMISSED);
        ExamViolation confirmed = v(ViolationType.FOCUS_LOST);
        confirmed.setReviewStatus(ReviewStatus.CONFIRMED);
        ExamViolation pending = v(ViolationType.FOCUS_LOST);
        IntegrityScorer.Result r = IntegrityScorer.score(List.of(info, dismissed, confirmed, pending));
        assertThat(r.score()).isEqualTo(15);
        assertThat(r.counts()).containsExactly(Map.entry("FOCUS_LOST", 2));
        assertThat(IntegrityScorer.score(List.of(info, dismissed)).score()).isZero();
        assertThat(IntegrityScorer.score(List.of(info, dismissed)).level()).isEqualTo(IntegrityScorer.Level.NONE);
        assertThat(IntegrityScorer.score(null).score()).isZero();
    }

    @Test
    void levelThresholds() {
        assertThat(IntegrityScorer.level(0)).isEqualTo(IntegrityScorer.Level.NONE);
        assertThat(IntegrityScorer.level(1)).isEqualTo(IntegrityScorer.Level.LOW);
        assertThat(IntegrityScorer.level(29)).isEqualTo(IntegrityScorer.Level.LOW);
        assertThat(IntegrityScorer.level(30)).isEqualTo(IntegrityScorer.Level.MEDIUM);
        assertThat(IntegrityScorer.level(59)).isEqualTo(IntegrityScorer.Level.MEDIUM);
        assertThat(IntegrityScorer.level(60)).isEqualTo(IntegrityScorer.Level.HIGH);
        assertThat(IntegrityScorer.level(100)).isEqualTo(IntegrityScorer.Level.HIGH);
        assertThat(IntegrityScorer.Level.NONE.label()).isEqualTo("Không có dấu hiệu");
        assertThat(IntegrityScorer.Level.MEDIUM.label()).isEqualTo("Trung bình");
    }

    @Test
    void finalScore_voidOnlyWithCheating() {
        BigDecimal s = new BigDecimal("8.00");
        assertThat(IntegrityScorer.finalScore(s, IntegrityVerdict.CHEATING, true)).isEqualByComparingTo("0");
        assertThat(IntegrityScorer.finalScore(null, IntegrityVerdict.CHEATING, true)).isEqualByComparingTo("0");
        assertThat(IntegrityScorer.finalScore(s, IntegrityVerdict.CHEATING, false)).isEqualTo(s);
        assertThat(IntegrityScorer.finalScore(s, IntegrityVerdict.WARNING, true)).isEqualTo(s);
        assertThat(IntegrityScorer.finalScore(s, null, false)).isEqualTo(s);
        assertThat(IntegrityScorer.finalScore(null, null, false)).isNull();
    }

    @org.junit.jupiter.api.Test
    void disconnect_thenReconnect_countsAsOneIncident() {
        var down = new ExamViolation(7, 5, ViolationType.AGENT_DISCONNECTED, "Mất kết nối với máy chủ", null, ViolationSeverity.WARN);
        var back = new ExamViolation(7, 5, ViolationType.AGENT_DISCONNECTED,
                "Kết nối lại sau 40 giây – máy đã RỜI bài thi (Kiosk tự mở sau 15 s mất kết nối), có thể đã tra cứu", null, ViolationSeverity.WARN);
        var r = IntegrityScorer.score(List.of(down, back));
        assertThat(r.score()).isEqualTo(10);
        assertThat(r.counts().get("AGENT_DISCONNECTED")).isEqualTo(1);
        var down2 = new ExamViolation(7, 5, ViolationType.AGENT_DISCONNECTED, "Mất kết nối với máy chủ", null, ViolationSeverity.WARN);
        assertThat(IntegrityScorer.score(List.of(down, back, down2)).score()).isEqualTo(15);
    }
}
