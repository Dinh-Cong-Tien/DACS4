package vn.edu.vku.labmaster.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.scheduling.TaskScheduler;
import vn.edu.vku.labmaster.config.LabmasterProperties;
import vn.edu.vku.labmaster.repository.ComputerRoomRepository;
import vn.edu.vku.labmaster.security.AuthUser;
import vn.edu.vku.labmaster.security.RoomAccessService;
import vn.edu.vku.labmaster.tcp.Opcode;
import vn.edu.vku.labmaster.tcp.RecordingSession;
import vn.edu.vku.labmaster.tcp.SessionRegistry;
import vn.edu.vku.labmaster.websocket.ComputerStatusPublisher;

import java.util.Map;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/** v1.6: chiếu màn hình giáo viên cho cả phòng hoặc chỉ các máy đã chọn. */
class BroadcastTargetTest {

    SessionRegistry registry = new SessionRegistry();
    ComputerRoomRepository rooms = mock(ComputerRoomRepository.class);
    RoomAccessService access = mock(RoomAccessService.class);
    LabmasterProperties props = mock(LabmasterProperties.class);
    BroadcastService svc = new BroadcastService(registry, new RoomLocks(), rooms, mock(ComputerStatusPublisher.class),
            mock(AuditService.class), mock(TaskScheduler.class), props, access);

    AuthUser teacher = new AuthUser(7, "teacher", "ROLE_TEACHER");
    RecordingSession pc1 = new RecordingSession(1, "00:00:00:00:00:01", 1, "PC01");
    RecordingSession pc2 = new RecordingSession(2, "00:00:00:00:00:02", 1, "PC02");
    RecordingSession pc3 = new RecordingSession(3, "00:00:00:00:00:03", 1, "PC03");
    RecordingSession other = new RecordingSession(9, "00:00:00:00:00:09", 2, "PC09");

    @BeforeEach
    void setUp() {
        when(rooms.existsById(anyInt())).thenReturn(true);
        when(props.multicast()).thenReturn(new LabmasterProperties.Multicast("239.255.42.99", 5005));
        when(access.canAccessRoom(any(AuthUser.class), anyInt())).thenReturn(true);
        registry.register(pc1);
        registry.register(pc2);
        registry.register(pc3);
        registry.register(other);
    }

    private long count(RecordingSession s, int op) {
        return s.sent.stream().filter(x -> x.opcode() == op).count();
    }

    @Test
    void wholeRoom_whenNoTargets() {
        Map<String, Object> r = svc.start(1, null, "u7:a", teacher);
        assertThat(r.get("dispatched")).isEqualTo(3);
        assertThat(count(pc1, Opcode.BROADCAST_START) + count(pc2, Opcode.BROADCAST_START) + count(pc3, Opcode.BROADCAST_START)).isEqualTo(3);
        assertThat(count(other, Opcode.BROADCAST_START)).isZero();
        assertThat(svc.isActiveFor(1, 3)).isTrue();
    }

    @Test
    void selectedOnly_startAndStopTouchOnlyTargets() {
        Map<String, Object> r = svc.start(1, Set.of(1, 2), "u7:a", teacher);
        assertThat(r.get("dispatched")).isEqualTo(2);
        assertThat(count(pc1, Opcode.BROADCAST_START)).isEqualTo(1);
        assertThat(count(pc3, Opcode.BROADCAST_START)).isZero();
        // máy không được chọn kết nối lại → không bị kéo vào buổi chiếu
        assertThat(svc.isActiveFor(1, 2)).isTrue();
        assertThat(svc.isActiveFor(1, 3)).isFalse();

        svc.stop("u7:a", false, teacher);
        assertThat(count(pc1, Opcode.BROADCAST_STOP)).isEqualTo(1);
        assertThat(count(pc2, Opcode.BROADCAST_STOP)).isEqualTo(1);
        assertThat(count(pc3, Opcode.BROADCAST_STOP)).isZero();
    }

    @Test
    void restartWithSmallerSelection_releasesDroppedMachines() {
        svc.start(1, null, "u7:a", teacher);           // cả phòng
        svc.start(1, Set.of(2), "u7:a", teacher);      // thu hẹp còn PC02
        assertThat(count(pc1, Opcode.BROADCAST_STOP)).isEqualTo(1);
        assertThat(count(pc3, Opcode.BROADCAST_STOP)).isEqualTo(1);
        assertThat(count(pc2, Opcode.BROADCAST_STOP)).isZero();
        assertThat(count(pc2, Opcode.BROADCAST_START)).isEqualTo(2);
    }
}
