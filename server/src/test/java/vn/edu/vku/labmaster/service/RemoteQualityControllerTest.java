package vn.edu.vku.labmaster.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import vn.edu.vku.labmaster.service.RemoteQualityController.Mode;
import vn.edu.vku.labmaster.tcp.Opcode;
import vn.edu.vku.labmaster.tcp.RecordingSession;
import vn.edu.vku.labmaster.tcp.SessionRegistry;
import vn.edu.vku.labmaster.websocket.ComputerStatusPublisher;

import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicLong;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

/** v1.18 – RemoteQualityController (contract §5.2 / §5.3): luật hạ / nâng mức, chế độ cố định, nhớ chế độ. */
class RemoteQualityControllerTest {

    AtomicLong now = new AtomicLong(1_000_000);
    RemoteFrameFlow flow = new RemoteFrameFlow(now::get);
    ComputerStatusPublisher publisher = mock(ComputerStatusPublisher.class);
    RemoteQualityController ctl = new RemoteQualityController(flow, publisher, now::get);
    RecordingSession pc = new RecordingSession(12, "AA:BB:CC:DD:EE:12", 1, "LAB01-PC12");
    long windowStart;

    @BeforeEach
    void setUp() {
        flow.ack(12); // Admin mới (gửi ack) → bật kiểm soát + đo RTT
    }

    /** Khung đầu tiên của phiên: mở cửa sổ đánh giá. */
    private void begin() {
        windowStart = now.get();
        ctl.onFrame(pc);
    }

    /** 1 cửa sổ 2 s: {@code frames} khung forward + ack sau {@code rtt} ms, rồi {@code drops} khung bị bỏ; kết thúc bằng onFrame. */
    private void window(int frames, long rtt, int drops) {
        for (int i = 0; i < frames; i++) {
            flow.tryForward(12, 20_480);
            now.addAndGet(rtt);
            flow.ack(12);
        }
        if (drops > 0) {
            int w = flow.window(12);
            for (int i = 0; i < w; i++) flow.tryForward(12, 20_480);
            for (int i = 0; i < drops; i++) assertThat(flow.tryForward(12, 20_480)).isFalse();
            now.addAndGet(rtt);
            for (int i = 0; i < w; i++) flow.ack(12);
        }
        windowStart += RemoteQualityController.WINDOW_MS;
        now.set(windowStart);
        ctl.onFrame(pc);
    }

    private void good() {
        window(10, 30, 0);
    }

    private Map<String, Object> lastEvent() {
        @SuppressWarnings("unchecked")
        ArgumentCaptor<Map<String, Object>> ev = ArgumentCaptor.forClass(Map.class);
        verify(publisher, atLeastOnce()).send(eq("/topic/remote/12/info"), eq(1), ev.capture());
        List<Map<String, Object>> all = ev.getAllValues();
        return all.get(all.size() - 1);
    }

    private int sentQualityLevel() {
        return pc.last(Opcode.REMOTE_QUALITY).json().get("level").asInt();
    }

    @Test
    void queueingDelay_stepsDownOneLevel_sendsRemoteQuality_andPublishesQualityEvent() {
        begin();
        good();                       // minRtt 30 ms
        assertThat(ctl.level(12)).isZero();
        assertThat(pc.last(Opcode.REMOTE_QUALITY)).isNull(); // không đổi → không gửi
        window(9, 200, 0);            // q = 200 − 30 = 170 ≥ 150 → xấu
        assertThat(ctl.level(12)).isEqualTo(1);
        assertThat(pc.last(Opcode.REMOTE_QUALITY).json().get("mode").asText()).isEqualTo("AUTO");
        assertThat(sentQualityLevel()).isEqualTo(1);
        Map<String, Object> e = lastEvent();
        assertThat(e).containsEntry("type", "QUALITY").containsEntry("computerId", 12).containsEntry("mode", "AUTO")
                .containsEntry("level", 1).containsEntry("rttMs", 200L).containsEntry("queueMs", 170L)
                .containsEntry("deliveredFps", 4.5).containsEntry("droppedPct", 0L).containsEntry("kbps", 90L)
                .containsEntry("agentLevel", null).containsEntry("width", null).containsEntry("height", null)
                .containsKey("window");
        window(9, 200, 0);
        window(9, 200, 0);
        window(9, 200, 0);
        window(9, 200, 0);
        assertThat(ctl.level(12)).isEqualTo(RemoteQualityController.MAX_LEVEL); // tối đa 4
    }

    @Test
    void manyDropsWithModerateQueue_stepsDown_butDropsAloneDoNot() {
        begin();
        good();
        window(4, 30, 6);             // bỏ 60% nhưng q ≈ 0 (LAN, chỉ chậm hiển thị) → không hạ
        assertThat(ctl.level(12)).isZero();
        window(4, 100, 6);            // bỏ ≥ 50% và q = 70 ≥ 60 → hạ
        assertThat(ctl.level(12)).isEqualTo(1);
    }

    @Test
    void noRttSamples_oldAdmin_neverChangesLevel() {
        RemoteFrameFlow oldFlow = new RemoteFrameFlow(now::get); // không bao giờ ack
        RemoteQualityController c = new RemoteQualityController(oldFlow, publisher, now::get);
        c.onFrame(pc);
        for (int w = 0; w < 6; w++) {
            for (int i = 0; i < 40; i++) oldFlow.tryForward(12, 50_000);
            now.addAndGet(2000);
            c.onFrame(pc);
        }
        assertThat(c.level(12)).isZero();
        assertThat(pc.last(Opcode.REMOTE_QUALITY)).isNull();
        assertThat(lastEvent()).containsEntry("rttMs", null).containsEntry("queueMs", null).containsEntry("level", 0);
    }

    @Test
    void lessThanTwoSeconds_noEvaluation() {
        begin();
        flow.tryForward(12, 1);
        now.addAndGet(1999);
        flow.ack(12);
        ctl.onFrame(pc);
        verifyNoInteractions(publisher);
    }

    @Test
    void stepsUpAfterThreeGoodWindows_whenTargetNotRecentlyFailed() {
        begin();
        good();
        window(9, 200, 0);            // → 1
        assertThat(ctl.level(12)).isEqualTo(1);
        windowStart += RemoteQualityController.FAIL_MEMORY_MS; // lần hạ đã quá 60 s
        now.set(windowStart);
        good();
        good();
        assertThat(ctl.level(12)).isEqualTo(1);
        good();                       // cửa sổ tốt thứ 3
        assertThat(ctl.level(12)).isZero();
        assertThat(sentQualityLevel()).isZero();
    }

    @Test
    void recentFailure_needsEightGoodWindows_antiOscillation() {
        begin();
        good();
        window(9, 200, 0);            // → 1, failedAt[0] = now
        for (int i = 0; i < 7; i++) good();
        assertThat(ctl.level(12)).isEqualTo(1);
        good();                       // cửa sổ tốt thứ 8 (< 60 s sau lần hạ)
        assertThat(ctl.level(12)).isZero();
    }

    @Test
    void mediumWindow_resetsGoodStreak() {
        begin();
        good();
        window(9, 200, 0);            // → 1
        windowStart += RemoteQualityController.FAIL_MEMORY_MS;
        now.set(windowStart);
        good();
        good();
        window(9, 100, 0);            // q = 70: không tốt không xấu → goodWindows = 0
        good();
        good();
        assertThat(ctl.level(12)).isEqualTo(1);
        good();
        assertThat(ctl.level(12)).isZero();
    }

    @Test
    void fixedModes_setLevelOfMode_andIgnoreNetwork() {
        ctl.setMode(pc, Mode.LOW);
        assertThat(pc.last(Opcode.REMOTE_QUALITY).json().get("mode").asText()).isEqualTo("LOW");
        assertThat(sentQualityLevel()).isEqualTo(4);
        assertThat(lastEvent()).containsEntry("mode", "LOW").containsEntry("level", 4);
        begin();
        for (int i = 0; i < 4; i++) good();
        assertThat(ctl.level(12)).isEqualTo(4);
        ctl.setMode(pc, Mode.BALANCED);
        assertThat(sentQualityLevel()).isEqualTo(2);
        begin();
        window(9, 400, 0);
        assertThat(ctl.level(12)).isEqualTo(2);
        ctl.setMode(pc, Mode.HIGH);
        assertThat(ctl.level(12)).isZero();
        ctl.setMode(pc, Mode.AUTO);   // AUTO → bắt đầu lại từ mức 0
        assertThat(pc.last(Opcode.REMOTE_QUALITY).json().get("mode").asText()).isEqualTo("AUTO");
        assertThat(sentQualityLevel()).isZero();
    }

    @Test
    void modeRemembered_afterViewersGone_levelForgotten() {
        ctl.setMode(pc, Mode.LOW);
        ctl.reset(12);                // hết người xem
        assertThat(ctl.mode(12)).isEqualTo(Mode.LOW);
        assertThat(ctl.level(12)).isEqualTo(4);
        pc.sent.clear();
        ctl.onStartRemote(pc);        // phiên mới
        assertThat(pc.last(Opcode.REMOTE_QUALITY).json().get("mode").asText()).isEqualTo("LOW");
        assertThat(sentQualityLevel()).isEqualTo(4);
    }

    @Test
    void newSessionInAuto_startsAtLevelZero() {
        begin();
        good();
        window(9, 200, 0);
        window(9, 300, 0);
        assertThat(ctl.level(12)).isEqualTo(2);
        ctl.reset(12);
        assertThat(ctl.level(12)).isZero();
        ctl.onStartRemote(pc);
        assertThat(sentQualityLevel()).isZero();
        assertThat(lastEvent()).containsEntry("level", 0).containsEntry("mode", "AUTO");
    }

    @Test
    void agentQuality_carriedInEvents_untilReset() {
        ctl.onAgentQuality(12, Map.of("level", 3, "width", 1024, "height", 576));
        ctl.onStartRemote(pc);
        assertThat(lastEvent()).containsEntry("agentLevel", 3).containsEntry("width", 1024).containsEntry("height", 576);
        ctl.reset(12);
        ctl.onStartRemote(pc);
        assertThat(lastEvent()).containsEntry("agentLevel", null);
    }

    @Test
    void closedSession_noRemoteQualitySent() {
        pc.close();
        ctl.setMode(pc, Mode.LOW);
        assertThat(pc.sent).isEmpty();
    }

    @Test
    void sessionManager_sendsQualityRightAfterStartRemote_andResetsOnLastViewer() {
        SessionRegistry registry = new SessionRegistry();
        registry.register(pc);
        RemoteSessionManager remote = new RemoteSessionManager(registry);
        remote.setV118(ctl);
        remote.addViewer("c1", 12, pc, 2);
        assertThat(pc.sent).extracting(RecordingSession.Sent::opcode).containsExactly(Opcode.START_REMOTE, Opcode.REMOTE_QUALITY);
        begin();
        good();
        window(9, 200, 0);
        assertThat(ctl.level(12)).isEqualTo(1);
        pc.sent.clear();
        remote.addViewer("c2", 12, pc, 3); // người xem thứ 2: mức hiện tại của phiên
        assertThat(pc.sent).extracting(RecordingSession.Sent::opcode).containsExactly(Opcode.START_REMOTE, Opcode.REMOTE_QUALITY);
        assertThat(sentQualityLevel()).isEqualTo(1);
        remote.removeViewer("c1", 12);
        assertThat(ctl.level(12)).isEqualTo(1);
        remote.removeViewer("c2", 12);     // hết người xem → quên mức
        assertThat(ctl.level(12)).isZero();
    }
}
