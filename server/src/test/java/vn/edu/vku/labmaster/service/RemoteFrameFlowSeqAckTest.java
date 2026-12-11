package vn.edu.vku.labmaster.service;

import org.junit.jupiter.api.Test;

import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicLong;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * v1.19: ack kèm {@code seq} – khớp đúng khung. Trước đây (ack FIFO không seq): ack trễ sau khi "mở lại" 1 s lấy mốc của
 * khung MỚI → RTT giả rất nhỏ vào minRtt 20 s → hạ chất lượng oan; 2 người xem cùng máy → 2 ack / khung → cửa sổ vô tác dụng.
 */
class RemoteFrameFlowSeqAckTest {

    AtomicLong now = new AtomicLong(100_000);
    RemoteFrameFlow flow = new RemoteFrameFlow(now::get);
    long seq = 0;

    private long send() {
        long s = ++seq;
        assertThat(flow.tryForward(7, 1000, s)).isTrue();
        return s;
    }

    @Test
    void seqAck_givesTrueRtt_firstAckIncluded() {
        long a = send();
        now.addAndGet(90);
        flow.ack(7, a);
        RemoteFrameFlow.WindowStats w = flow.snapshot(7);
        assertThat(w.rttCount()).isEqualTo(1); // khung trước ack đầu tiên vẫn cho mẫu RTT (có seq)
        assertThat(w.rttMin()).isEqualTo(90);
    }

    @Test
    void lateAckAfterStaleReset_isIgnored_noFakeRtt() {
        long a = send();
        now.addAndGet(50);
        flow.ack(7, a);                  // bật kiểm soát, RTT 50
        flow.snapshot(7);
        long b = send();
        long c = send();                 // 2 khung trên đường, mạng đứng
        now.addAndGet(1_200);            // > STALE_MS không ack
        long d = ++seq;
        assertThat(flow.tryForward(7, 1000, d)).isTrue(); // mở lại: quên b, c
        now.addAndGet(30);
        flow.ack(7, b);                  // ack TRỄ của khung cũ → bỏ qua (không lấy mốc của d)
        flow.ack(7, c);
        RemoteFrameFlow.WindowStats w = flow.snapshot(7);
        assertThat(w.rttCount()).isZero();
        assertThat(w.minRtt20s()).isEqualTo(50); // không có mẫu giả 30 ms
        // d vẫn đang trên đường: 1 chỗ còn lại
        assertThat(flow.tryForward(7, 1000, ++seq)).isTrue();
        assertThat(flow.tryForward(7, 1000, ++seq)).isFalse();
        now.addAndGet(270);
        flow.ack(7, d);                  // ack thật của d → RTT 300
        assertThat(flow.snapshot(7).rttMin()).isEqualTo(300);
    }

    @Test
    void twoViewers_doubleAck_countedOnce_windowStillLimits() {
        long a = send();
        flow.ack(7, a);
        flow.ack(7, a);                  // người xem thứ hai ack CÙNG khung → bỏ qua
        long b = send();
        long c = send();
        flow.ack(7, b);
        flow.ack(7, b);                  // trùng
        assertThat(flow.tryForward(7, 1000, ++seq)).isTrue();   // c + khung mới = 2
        assertThat(flow.tryForward(7, 1000, ++seq)).isFalse();  // đầy (trước đây: ack đôi → luôn 0 → không bao giờ bỏ)
        assertThat(c).isPositive();
    }

    @Test
    void ackOfNewest_completesOlderSkippedFrames() {
        flow.ack(7, send());
        long b = send();
        long c = send();
        now.addAndGet(40);
        flow.ack(7, c);                  // điện thoại ack khung mới nhất đã vẽ → b coi như xong
        assertThat(flow.tryForward(7, 1000, ++seq)).isTrue();
        assertThat(flow.tryForward(7, 1000, ++seq)).isTrue();
        assertThat(flow.tryForward(7, 1000, ++seq)).isFalse();
        assertThat(b).isLessThan(c);
    }

    @Test
    void legacyAckWithoutSeq_stillFifo() {
        flow.ack(7);
        assertThat(flow.tryForward(7)).isTrue();
        assertThat(flow.tryForward(7)).isTrue();
        assertThat(flow.tryForward(7)).isFalse();
        flow.ack(7);
        assertThat(flow.tryForward(7)).isTrue();
    }

    @Test
    void ackSeqParser() {
        assertThat(vn.edu.vku.labmaster.websocket.RemoteInputController.ackSeq(b("{\"seq\":123}"))).isEqualTo(123);
        assertThat(vn.edu.vku.labmaster.websocket.RemoteInputController.ackSeq(b("{ \"seq\" : 7 }"))).isEqualTo(7);
        assertThat(vn.edu.vku.labmaster.websocket.RemoteInputController.ackSeq(b("{}"))).isEqualTo(-1);
        assertThat(vn.edu.vku.labmaster.websocket.RemoteInputController.ackSeq(b("{\"seq\":-5}"))).isEqualTo(-1);
        assertThat(vn.edu.vku.labmaster.websocket.RemoteInputController.ackSeq(b("{\"seq\":\"x\"}"))).isEqualTo(-1);
        assertThat(vn.edu.vku.labmaster.websocket.RemoteInputController.ackSeq(new byte[0])).isEqualTo(-1);
        assertThat(vn.edu.vku.labmaster.websocket.RemoteInputController.ackSeq(null)).isEqualTo(-1);
    }

    private static byte[] b(String s) {
        return s.getBytes(StandardCharsets.UTF_8);
    }
}
