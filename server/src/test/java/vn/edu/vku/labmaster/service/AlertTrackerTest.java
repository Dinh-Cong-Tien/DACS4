package vn.edu.vku.labmaster.service;

import org.junit.jupiter.api.Test;
import vn.edu.vku.labmaster.entity.AlertMetric;
import vn.edu.vku.labmaster.service.AlertTracker.Decision;
import vn.edu.vku.labmaster.service.AlertTracker.Kind;
import vn.edu.vku.labmaster.service.AlertTracker.Rule;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/** Máy trạng thái cảnh báo (v1.3) với đồng hồ giả: thời gian vượt ngưỡng, hysteresis, tắt quy tắc, mất kết nối. */
class AlertTrackerTest {

    static final Rule CPU90_60S = new Rule(90, 60, true);
    final AlertTracker t = new AlertTracker();
    long now = 1_000_000;

    private Decision cpu(int computer, double v) {
        return t.observe(computer, AlertMetric.CPU, CPU90_60S, v, now);
    }

    @Test
    void opensOnlyAfterDuration() {
        assertThat(cpu(1, 95).kind()).isEqualTo(Kind.NONE);   // bắt đầu vượt
        now += 30_000;
        assertThat(cpu(1, 97).kind()).isEqualTo(Kind.NONE);   // mới 30s
        now += 29_999;
        assertThat(cpu(1, 96).kind()).isEqualTo(Kind.NONE);   // 59.999s
        now += 1;
        Decision d = cpu(1, 93);                               // đủ 60s
        assertThat(d.kind()).isEqualTo(Kind.OPEN);
        assertThat(d.peak()).isEqualTo(93);
        assertThat(d.metric()).isEqualTo(AlertMetric.CPU);
    }

    @Test
    void dropBelowHysteresisResetsTimer() {
        cpu(1, 95);
        now += 50_000;
        cpu(1, 84.9);                       // < 90 − 5 → reset
        now += 20_000;
        assertThat(cpu(1, 95).kind()).isEqualTo(Kind.NONE); // đếm lại từ đầu
        now += 59_000;
        assertThat(cpu(1, 95).kind()).isEqualTo(Kind.NONE);
        now += 1_000;
        assertThat(cpu(1, 95).kind()).isEqualTo(Kind.OPEN);
    }

    @Test
    void anySampleBelowThresholdResetsTimer_beforeOpen() {
        // Phải vượt ngưỡng LIÊN TỤC: 86–89% kéo dài rồi một mẫu 90% không được mở ngay.
        cpu(1, 95);
        now += 30_000;
        cpu(1, 87);                         // < 90 khi chưa OPEN → đếm lại
        now += 30_000;
        assertThat(cpu(1, 91).kind()).isEqualTo(Kind.NONE);
        now += 60_000;
        assertThat(cpu(1, 92).kind()).isEqualTo(Kind.OPEN);
    }

    @Test
    void zeroDurationOpensImmediately() {
        Rule disk = new Rule(95, 0, true);
        assertThat(t.observe(1, AlertMetric.DISK, disk, 95, now).kind()).isEqualTo(Kind.OPEN);
        assertThat(t.observe(2, AlertMetric.DISK, disk, 94.9, now).kind()).isEqualTo(Kind.NONE);
    }

    @Test
    void openTracksPeak_andResolvesOnlyBelowHysteresis() {
        Rule r = new Rule(90, 0, true);
        assertThat(t.observe(1, AlertMetric.CPU, r, 92, now).kind()).isEqualTo(Kind.OPEN);
        t.opened(1, AlertMetric.CPU, 42L, 92);
        assertThat(t.isOpen(1, AlertMetric.CPU)).isTrue();
        assertThat(t.observe(1, AlertMetric.CPU, r, 99.5, now).kind()).isEqualTo(Kind.NONE); // không mở trùng
        assertThat(t.observe(1, AlertMetric.CPU, r, 86, now).kind()).isEqualTo(Kind.NONE);   // trong dải trễ
        assertThat(t.observe(1, AlertMetric.CPU, r, 85, now).kind()).isEqualTo(Kind.NONE);   // = ngưỡng − 5: chưa đóng
        Decision d = t.observe(1, AlertMetric.CPU, r, 84.9, now);
        assertThat(d.kind()).isEqualTo(Kind.RESOLVE);
        assertThat(d.alertId()).isEqualTo(42L);
        assertThat(d.peak()).isEqualTo(99.5);
        assertThat(t.isOpen(1, AlertMetric.CPU)).isFalse();
        // vượt lại → cảnh báo mới
        assertThat(t.observe(1, AlertMetric.CPU, r, 91, now).kind()).isEqualTo(Kind.OPEN);
    }

    @Test
    void notOpenedIfCallerFailedToPersist_retriesNextReport() {
        Rule r = new Rule(90, 0, true);
        assertThat(t.observe(1, AlertMetric.CPU, r, 92, now).kind()).isEqualTo(Kind.OPEN);
        // lớp gọi lưu DB thất bại → không gọi opened() → báo cáo sau thử lại
        assertThat(t.observe(1, AlertMetric.CPU, r, 92, now + 2000).kind()).isEqualTo(Kind.OPEN);
    }

    @Test
    void disabledRule_neverOpens_andClearMetricResolvesOpen() {
        Rule off = new Rule(90, 0, false);
        assertThat(t.observe(1, AlertMetric.CPU, off, 100, now).kind()).isEqualTo(Kind.NONE);

        Rule on = new Rule(90, 0, true);
        t.observe(1, AlertMetric.CPU, on, 95, now);
        t.opened(1, AlertMetric.CPU, 7L, 95);
        t.observe(2, AlertMetric.RAM, on, 95, now);
        t.opened(2, AlertMetric.RAM, 8L, 95);

        List<Decision> r = t.clearMetric(AlertMetric.CPU);
        assertThat(r).extracting(Decision::alertId).containsExactly(7L);
        assertThat(t.isOpen(1, AlertMetric.CPU)).isFalse();
        assertThat(t.isOpen(2, AlertMetric.RAM)).isTrue(); // chỉ số khác không bị ảnh hưởng
    }

    @Test
    void disconnectResolvesAllOpenOfComputer_andClearsState() {
        Rule on = new Rule(90, 0, true);
        t.observe(1, AlertMetric.CPU, on, 95, now);
        t.opened(1, AlertMetric.CPU, 1L, 95);
        t.observe(1, AlertMetric.RAM, on, 97, now);
        t.opened(1, AlertMetric.RAM, 2L, 97);
        t.observe(1, AlertMetric.DISK, CPU90_60S, 99, now); // đang đếm, chưa mở
        t.observe(2, AlertMetric.CPU, on, 95, now);
        t.opened(2, AlertMetric.CPU, 3L, 95);

        List<Decision> r = t.clearComputer(1);
        assertThat(r).extracting(Decision::alertId).containsExactlyInAnyOrder(1L, 2L);
        assertThat(r).allMatch(d -> d.kind() == Kind.RESOLVE);
        assertThat(t.trackedComputers()).isEqualTo(1);
        // máy 1 kết nối lại: bộ đếm thời gian bắt đầu lại từ đầu
        assertThat(t.observe(1, AlertMetric.DISK, CPU90_60S, 99, now + 59_000).kind()).isEqualTo(Kind.NONE);
        assertThat(t.clearComputer(1)).isEmpty();
    }
}
