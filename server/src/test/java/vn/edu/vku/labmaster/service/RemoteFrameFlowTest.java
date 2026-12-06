package vn.edu.vku.labmaster.service;

import org.junit.jupiter.api.Test;
import vn.edu.vku.labmaster.security.StompDestinations;

import java.util.concurrent.atomic.AtomicLong;

import static org.assertj.core.api.Assertions.assertThat;

/** v1.8.7: luồng hình Điều khiển từ xa – tối đa 2 khung trên đường, khung đến lúc đầy bị bỏ (độ trễ thấp). */
class RemoteFrameFlowTest {

    AtomicLong now = new AtomicLong(10_000);
    RemoteFrameFlow flow = new RemoteFrameFlow(now::get);

    @Test
    void oldAdminWithoutAck_neverDrops() {
        for (int i = 0; i < 50; i++) assertThat(flow.tryForward(7)).isTrue();
        assertThat(flow.dropped(7)).isZero();
    }

    @Test
    void withAck_atMostTwoInFlight_thenDropsUntilAck() {
        flow.ack(7);                              // Admin mới: bật kiểm soát
        assertThat(flow.tryForward(7)).isTrue();  // khung 1 đang đi
        assertThat(flow.tryForward(7)).isTrue();  // khung 2 đang đi
        assertThat(flow.tryForward(7)).isFalse(); // đường đầy → bỏ (không xếp hàng)
        assertThat(flow.tryForward(7)).isFalse();
        flow.ack(7);                              // khung 1 tới nơi
        assertThat(flow.tryForward(7)).isTrue();  // khung mới nhất được đi ngay
        assertThat(flow.dropped(7)).isEqualTo(2);
    }

    @Test
    void framesSentBeforeFirstAck_areCounted_noPermanentExtraQueue() {
        // Mạng chậm: ack đầu tiên tới sau khi đã có 5 khung lọt đi (chưa bật kiểm soát)
        for (int i = 0; i < 5; i++) assertThat(flow.tryForward(7)).isTrue();
        flow.ack(7);                              // khung 1 tới → còn 4 khung trên đường
        assertThat(flow.tryForward(7)).isFalse(); // vẫn > 2 → không gửi thêm
        flow.ack(7);
        flow.ack(7);                              // còn 2 khung
        assertThat(flow.tryForward(7)).isFalse();
        flow.ack(7);                              // còn 1 → được gửi đúng 1 khung
        assertThat(flow.tryForward(7)).isTrue();
        assertThat(flow.tryForward(7)).isFalse(); // trạng thái ổn định: tối đa 2 khung, không dư
    }

    @Test
    void lostAcks_reopenAfterOneSecond_neverFreezes() {
        flow.ack(7);
        flow.tryForward(7);
        flow.tryForward(7);
        assertThat(flow.tryForward(7)).isFalse();
        now.addAndGet(RemoteFrameFlow.STALE_MS + 1);
        assertThat(flow.tryForward(7)).isTrue();
    }

    @Test
    void perComputer_andReset() {
        flow.ack(7);
        flow.tryForward(7);
        flow.tryForward(7);
        assertThat(flow.tryForward(8)).isTrue(); // máy khác không bị ảnh hưởng
        flow.reset(7);
        assertThat(flow.tryForward(7)).isTrue(); // hết người xem → quên trạng thái
        assertThat(flow.tryForward(7)).isTrue();
    }

    @Test
    void ackDestinationWhitelisted_otherAppDestinationsNot() {
        assertThat(StompDestinations.parseSend("/app/remote/12/ack")).isEqualTo(12);
        assertThat(StompDestinations.parseSend("/app/remote/12/input")).isEqualTo(12);
        assertThat(StompDestinations.parseSend("/app/remote/12/other")).isNull();
        assertThat(StompDestinations.parseSend("/topic/remote/12")).isNull();
    }
}
