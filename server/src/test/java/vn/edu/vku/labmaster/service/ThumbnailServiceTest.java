package vn.edu.vku.labmaster.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import vn.edu.vku.labmaster.repository.ComputerRoomRepository;
import vn.edu.vku.labmaster.tcp.Opcode;
import vn.edu.vku.labmaster.tcp.RecordingSession;
import vn.edu.vku.labmaster.tcp.SessionRegistry;
import vn.edu.vku.labmaster.websocket.ComputerStatusPublisher;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

/** Lưới giám sát màn hình – docs/03 Mục 2.7. */
class ThumbnailServiceTest {

    SessionRegistry registry = new SessionRegistry();
    ComputerRoomRepository rooms = mock(ComputerRoomRepository.class);
    ComputerStatusPublisher publisher = mock(ComputerStatusPublisher.class);
    ThumbnailService svc = new ThumbnailService(registry, rooms, publisher, mock(AuditService.class));

    RecordingSession pc1 = new RecordingSession(1, "00:00:00:00:00:01", 1, "PC01");
    RecordingSession pc2 = new RecordingSession(2, "00:00:00:00:00:02", 2, "PC02");

    @BeforeEach
    void setUp() {
        when(rooms.existsById(anyInt())).thenReturn(true);
        registry.register(pc1);
        registry.register(pc2);
    }

    private long count(RecordingSession s, int opcode) {
        return s.sent.stream().filter(x -> x.opcode() == opcode).count();
    }

    @Test
    void firstWatcherStarts_secondDoesNot_lastStops() {
        svc.start(1, "admin-A", 1);
        svc.start(1, "admin-B", 1);
        svc.start(1, "admin-A", 1); // idempotent
        assertThat(count(pc1, Opcode.START_THUMBNAILS)).isEqualTo(1);
        assertThat(pc1.last(Opcode.START_THUMBNAILS).json().path("intervalMs").asInt()).isEqualTo(1500); // ≤ 10 máy
        assertThat(count(pc2, Opcode.START_THUMBNAILS)).isZero(); // phòng khác

        svc.stop(1, "admin-A");
        assertThat(count(pc1, Opcode.STOP_THUMBNAILS)).isZero(); // còn admin-B
        svc.removeClient("admin-B"); // WebSocket ngắt
        assertThat(count(pc1, Opcode.STOP_THUMBNAILS)).isEqualTo(1);
        assertThat(svc.isWatched(1)).isFalse();
    }

    @Test
    void switchingRoom_stopsOldRoom() {
        svc.start(1, "admin-A", 1);
        svc.start(2, "admin-A", 1);
        assertThat(count(pc1, Opcode.STOP_THUMBNAILS)).isEqualTo(1);
        assertThat(count(pc2, Opcode.START_THUMBNAILS)).isEqualTo(1);
    }

    @Test
    void frames_onlyForwardedWhenWatched_andWithinSizeLimit() {
        byte[] jpeg = {(byte) 0xFF, (byte) 0xD8, 1, 2, 3};
        svc.onFrame(pc1, jpeg); // chưa ai xem
        verify(publisher, never()).send(any(), any(), any());

        svc.start(1, "admin-A", 1);
        svc.onFrame(pc1, new byte[ThumbnailService.MAX_BYTES + 1]); // quá 64 KB
        verify(publisher, never()).send(any(), any(), any());

        svc.onFrame(pc1, jpeg);
        verify(publisher).send(eq("/topic/rooms/1/thumbnails"), eq(1), any());
        assertThat(svc.snapshot(1)).hasSize(1);
        assertThat(svc.snapshot(1).get(0).get("jpegBase64")).isEqualTo("/9gBAgM=");

        svc.forget(1); // máy mất kết nối
        assertThat(svc.snapshot(1)).isEmpty();
    }

    @Test
    void lastWatcherLeaving_clearsCachedImages() {
        svc.start(1, "admin-A", 1);
        svc.onFrame(pc1, new byte[]{1, 2});
        svc.stop(1, "admin-A");
        svc.start(1, "admin-A", 1);
        assertThat(svc.snapshot(1)).isEmpty();
    }

    @Test
    void adaptiveParams_byOnlineCount() {
        assertThat(ThumbnailService.paramsFor(1)).containsEntry("intervalMs", 1500).containsEntry("width", 360);
        assertThat(ThumbnailService.paramsFor(10)).containsEntry("intervalMs", 1500);
        assertThat(ThumbnailService.paramsFor(11)).containsEntry("intervalMs", 2000).containsEntry("width", 320);
        assertThat(ThumbnailService.paramsFor(30)).containsEntry("intervalMs", 2000);
        assertThat(ThumbnailService.paramsFor(31)).containsEntry("intervalMs", 3000).containsEntry("width", 288);
    }

    @Test
    void computerOnline_sendsStartOnlyWhenWatched_andResendsRoomOnTierChange() {
        svc.onComputerOnline(pc1); // phòng 1 chưa ai xem
        assertThat(count(pc1, Opcode.START_THUMBNAILS)).isZero();

        svc.start(1, "admin-A", 1);
        assertThat(count(pc1, Opcode.START_THUMBNAILS)).isEqualTo(1);
        // thêm 10 máy vào phòng 1 → 11 máy: bậc 2 s / 320 px → gửi lại cả phòng
        RecordingSession last = null;
        for (int i = 10; i < 20; i++) {
            last = new RecordingSession(i, String.format("00:00:00:00:01:%02d", i), 1, "PC" + i);
            registry.register(last);
        }
        svc.onComputerOnline(last);
        assertThat(count(pc1, Opcode.START_THUMBNAILS)).isEqualTo(2);
        assertThat(pc1.last(Opcode.START_THUMBNAILS).json().path("intervalMs").asInt()).isEqualTo(2000);
        assertThat(last.last(Opcode.START_THUMBNAILS).json().path("width").asInt()).isEqualTo(320);
        // cùng bậc → chỉ gửi cho máy vừa vào
        RecordingSession extra = new RecordingSession(30, "00:00:00:00:02:30", 1, "PC30");
        registry.register(extra);
        svc.onComputerOnline(extra);
        assertThat(count(pc1, Opcode.START_THUMBNAILS)).isEqualTo(2);
        assertThat(count(extra, Opcode.START_THUMBNAILS)).isEqualTo(1);
    }

    @Test
    void computerOffline_stepsTierBackDown_whenRoomShrinks() {
        // v1.19: phòng 11 máy (bậc 2 s) → 1 máy rời còn 10 → phải về bậc 1,5 s / 360 px
        java.util.List<RecordingSession> extras = new java.util.ArrayList<>();
        for (int i = 10; i < 20; i++) {
            RecordingSession s = new RecordingSession(i, String.format("00:00:00:00:01:%02d", i), 1, "PC" + i);
            registry.register(s);
            extras.add(s);
        }
        svc.start(1, "admin-A", 1);
        assertThat(pc1.last(Opcode.START_THUMBNAILS).json().path("intervalMs").asInt()).isEqualTo(2000);

        RecordingSession leaving = extras.get(0);
        registry.unregister(leaving);
        leaving.close();
        svc.onComputerOffline(1);
        assertThat(count(pc1, Opcode.START_THUMBNAILS)).isEqualTo(2);
        assertThat(pc1.last(Opcode.START_THUMBNAILS).json().path("intervalMs").asInt()).isEqualTo(1500);
        assertThat(pc1.last(Opcode.START_THUMBNAILS).json().path("width").asInt()).isEqualTo(360);

        // cùng bậc → không gửi lại; phòng không ai xem → không gửi
        registry.unregister(extras.get(1));
        svc.onComputerOffline(1);
        assertThat(count(pc1, Opcode.START_THUMBNAILS)).isEqualTo(2);
        svc.onComputerOffline(2);
        assertThat(count(pc2, Opcode.START_THUMBNAILS)).isZero();
    }
}
