package vn.edu.vku.labmaster.service;

import org.junit.jupiter.api.Test;

import java.util.ArrayDeque;
import java.util.concurrent.atomic.AtomicLong;

import static org.assertj.core.api.Assertions.assertThat;

/** v1.18: RTT Server → Admin → ack, cửa sổ in-flight theo độ trễ nền (BDP) và thống kê cửa sổ của RemoteFrameFlow. */
class RemoteFrameFlowRttTest {

    AtomicLong now = new AtomicLong(100_000);
    RemoteFrameFlow flow = new RemoteFrameFlow(now::get);

    /** 1 khung forward rồi ack sau {@code rtt} ms. */
    private void roundTrip(long rtt) {
        assertThat(flow.tryForward(7, 1000)).isTrue();
        now.addAndGet(rtt);
        flow.ack(7);
    }

    @Test
    void rttSample_fromForwardToAck_andSnapshotReadsThenResets() {
        flow.ack(7);   // Admin mới: bật kiểm soát
        roundTrip(80);
        roundTrip(120);
        RemoteFrameFlow.WindowStats w = flow.snapshot(7);
        assertThat(w.forwarded()).isEqualTo(2);
        assertThat(w.bytesForwarded()).isEqualTo(2000);
        assertThat(w.rttCount()).isEqualTo(2);
        assertThat(w.rttSum()).isEqualTo(200);
        assertThat(w.rttMin()).isEqualTo(80);
        assertThat(w.minRtt20s()).isEqualTo(80);
        assertThat(w.avgRtt()).isEqualTo(100.0);
        RemoteFrameFlow.WindowStats empty = flow.snapshot(7);
        assertThat(empty.forwarded()).isZero();
        assertThat(empty.hasRtt()).isFalse();
        assertThat(empty.minRtt20s()).isEqualTo(80); // minRtt 20 s KHÔNG bị xóa theo cửa sổ
    }

    /**
     * Mô phỏng theo thời gian: máy trạm gửi 1 khung / {@code frameMs}; mỗi khung được forward qua đường truyền NỐI TIẾP mất
     * {@code xferMs} ms / khung (băng thông) + {@code propMs} ms trễ lan truyền, rồi ack. Trả cửa sổ cuối + số khung tới nơi.
     */
    private int[] simulate(long frameMs, long xferMs, long propMs, long durationMs) {
        ArrayDeque<Long> acks = new ArrayDeque<>();
        long linkFree = now.get(), end = now.get() + durationMs, nextFrame = now.get(), delivered = 0;
        int maxInFlight = 0;
        flow.ack(7); // Admin mới: bật kiểm soát
        while (now.get() < end) {
            long t = now.get();
            while (!acks.isEmpty() && acks.peekFirst() <= t) { acks.pollFirst(); flow.ack(7); delivered++; }
            if (t >= nextFrame) {
                nextFrame += frameMs;
                if (flow.tryForward(7, 1000)) {
                    linkFree = Math.max(linkFree, t) + xferMs;
                    acks.addLast(linkFree + propMs);
                    maxInFlight = Math.max(maxInFlight, acks.size());
                }
            }
            now.addAndGet(5);
        }
        return new int[]{flow.window(7), (int) delivered, maxInFlight};
    }

    @Test
    void windowFormula_bdpFromMeasuredRate() {
        assertThat(RemoteFrameFlow.windowFor(-1, 10)).isEqualTo(2);   // chưa có mẫu RTT
        assertThat(RemoteFrameFlow.windowFor(200, 0)).isEqualTo(2);   // chưa có tốc độ
        assertThat(RemoteFrameFlow.windowFor(20, 20)).isEqualTo(2);   // LAN
        assertThat(RemoteFrameFlow.windowFor(250, 4)).isEqualTo(2);   // mạng chậm băng thông: minRtt = thời gian truyền 1 khung
        assertThat(RemoteFrameFlow.windowFor(280, 4)).isEqualTo(2);   // … + chút trễ
        assertThat(RemoteFrameFlow.windowFor(230, 8)).isEqualTo(3);   // VPN, đang bị cửa sổ 2 giới hạn → nới
        assertThat(RemoteFrameFlow.windowFor(230, 12)).isEqualTo(4);  // … cửa sổ 3 → nới tiếp
        assertThat(RemoteFrameFlow.windowFor(2000, 20)).isEqualTo(4); // kẹp tối đa
    }

    @Test
    void vpnHighDelayEnoughBandwidth_windowGrowsToFour_moreFrames() {
        int[] r = simulate(50, 5, 160, 6000);
        assertThat(r[0]).isEqualTo(4);
        assertThat(r[1]).isGreaterThan(6 * 12); // ≥ 12 khung/giây (cửa sổ 2 chỉ được ~6)
    }

    @Test
    void bandwidthLimited_windowStaysTwo_noExtraQueueing() {
        // khung 280 KB qua 1,1 MB/s ≈ 250 ms / khung (lỗi d17: fps mục tiêu 20 × minRtt 250 ms → cửa sổ 4 → trễ ~1,1 s)
        int[] r = simulate(50, 250, 5, 6000);
        assertThat(r[0]).isEqualTo(2);
        RemoteFrameFlow.WindowStats w = flow.snapshot(7);
        assertThat(w.avgRtt()).isLessThan(560); // ≤ 2 khung trên đường ≈ 2 × 250 ms + trễ
    }

    @Test
    void lanRtt_keepsTwoInFlight() {
        flow.ack(7);
        roundTrip(20);
        assertThat(flow.window(7)).isEqualTo(2);
        assertThat(flow.tryForward(7, 1)).isTrue();
        assertThat(flow.tryForward(7, 1)).isTrue();
        assertThat(flow.tryForward(7, 1)).isFalse();
    }

    @Test
    void windowFour_atMostFourInFlight_extraFramesDropped() {
        int[] r = simulate(50, 5, 160, 6000);
        assertThat(r[2]).isEqualTo(4);                       // đường chở tối đa đúng 4 khung
        long before = flow.dropped(7);
        int sent = 0;
        while (sent < 10 && flow.tryForward(7, 1)) sent++;   // lấp nốt chỗ trống (không tiến thời gian)
        assertThat(sent).isLessThanOrEqualTo(4);
        assertThat(flow.dropped(7)).isEqualTo(before + 1);   // khung kế tiếp bị bỏ
    }

    @Test
    void minRttExpiresAfterTwentySeconds_windowBackToTwo() {
        simulate(50, 5, 160, 6000);
        assertThat(flow.window(7)).isEqualTo(4);
        now.addAndGet(RemoteFrameFlow.MIN_RTT_SPAN_MS + RemoteFrameFlow.RTT_BUCKET_MS);
        assertThat(flow.window(7)).isEqualTo(2);
        assertThat(flow.snapshot(7).minRtt20s()).isEqualTo(-1);
    }

    @Test
    void framesBeforeFirstAck_giveNoRttSamples_laterFramesDo() {
        flow.tryForward(7, 1);
        flow.tryForward(7, 1);
        now.addAndGet(500);
        flow.ack(7);  // ack khung đi trước kiểm soát → không có thời điểm → không lấy mẫu
        flow.ack(7);
        assertThat(flow.snapshot(7).hasRtt()).isFalse();
        roundTrip(40);
        RemoteFrameFlow.WindowStats w = flow.snapshot(7);
        assertThat(w.rttCount()).isEqualTo(1);
        assertThat(w.rttSum()).isEqualTo(40);
    }

    @Test
    void staleReopen_clearsPendingTimestamps() {
        flow.ack(7);
        flow.tryForward(7, 1);
        flow.tryForward(7, 1);                       // 2 khung, ack bị mất
        now.addAndGet(RemoteFrameFlow.STALE_MS + 1);
        assertThat(flow.tryForward(7, 1)).isTrue();  // mở lại, quên 2 khung cũ
        now.addAndGet(30);
        flow.ack(7);
        RemoteFrameFlow.WindowStats w = flow.snapshot(7);
        assertThat(w.rttCount()).isEqualTo(1);
        assertThat(w.rttSum()).isEqualTo(30);        // không phải 1031 ms của khung cũ
    }

    @Test
    void oldAdminWithoutAck_noTimestampsKept_noRtt() {
        for (int i = 0; i < 200; i++) assertThat(flow.tryForward(7, 10)).isTrue();
        RemoteFrameFlow.WindowStats w = flow.snapshot(7);
        assertThat(w.forwarded()).isEqualTo(200);
        assertThat(w.bytesForwarded()).isEqualTo(2000);
        assertThat(w.hasRtt()).isFalse();
        assertThat(w.window()).isEqualTo(2);
    }
}
