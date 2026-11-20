package vn.edu.vku.labmaster.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.scheduling.TaskScheduler;
import vn.edu.vku.labmaster.config.LabmasterProperties;
import vn.edu.vku.labmaster.dto.ApiException;
import vn.edu.vku.labmaster.repository.ComputerRoomRepository;
import vn.edu.vku.labmaster.security.AuthUser;
import vn.edu.vku.labmaster.security.RoomAccessService;
import vn.edu.vku.labmaster.tcp.Opcode;
import vn.edu.vku.labmaster.tcp.RecordingSession;
import vn.edu.vku.labmaster.tcp.SessionRegistry;
import vn.edu.vku.labmaster.websocket.ComputerStatusPublisher;

import java.util.List;
import java.util.Map;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/** v1.6 F1 – chiếu màn hình SINH VIÊN cho cả lớp: loại máy nguồn khỏi danh sách nhận + nhãn START_REMOTE {showcase}. */
class ShowcaseBroadcastTest {

    SessionRegistry registry = new SessionRegistry();
    ComputerRoomRepository rooms = mock(ComputerRoomRepository.class);
    RoomAccessService access = mock(RoomAccessService.class);
    LabmasterProperties props = mock(LabmasterProperties.class);
    ComputerStatusPublisher publisher = mock(ComputerStatusPublisher.class);
    AuditService audit = mock(AuditService.class);
    ShowcaseState showcase = new ShowcaseState();
    RemoteSessionManager remote = new RemoteSessionManager(registry);
    BroadcastService svc = new BroadcastService(registry, new RoomLocks(), rooms, publisher, audit, mock(TaskScheduler.class),
            props, access, remote, showcase);

    AuthUser teacher = new AuthUser(7, "teacher", "ROLE_TEACHER");
    RecordingSession pc1 = new RecordingSession(1, "00:00:00:00:00:01", 1, "PC01");
    RecordingSession pc2 = new RecordingSession(2, "00:00:00:00:00:02", 1, "PC02");
    RecordingSession pc3 = new RecordingSession(3, "00:00:00:00:00:03", 1, "PC03");
    BroadcastService.Source src2 = new BroadcastService.Source(2, "PC02");

    @BeforeEach
    void setUp() {
        remote.setShowcase(showcase);
        when(rooms.existsById(anyInt())).thenReturn(true);
        when(props.multicast()).thenReturn(new LabmasterProperties.Multicast("239.255.42.99", 5005));
        when(access.canAccessRoom(any(AuthUser.class), anyInt())).thenReturn(true);
        registry.register(pc1);
        registry.register(pc2);
        registry.register(pc3);
    }

    private static long count(RecordingSession s, int op) {
        return s.sent.stream().filter(x -> x.opcode() == op).count();
    }

    private static List<Boolean> showcaseFlags(RecordingSession s) {
        return s.sent.stream().filter(x -> x.opcode() == Opcode.START_REMOTE)
                .map(x -> x.payload().length > 0 && x.json().path("showcase").asBoolean()).toList();
    }

    @Test
    void wholeRoom_excludesSource_andLabelsIt() {
        Map<String, Object> r = svc.start(1, null, src2, "u7:a", teacher);
        assertThat(r.get("dispatched")).isEqualTo(2);
        assertThat(r).containsEntry("source", "STUDENT").containsEntry("sourceComputerId", 2).containsEntry("sourceComputerName", "PC02");
        assertThat(count(pc1, Opcode.BROADCAST_START)).isEqualTo(1);
        assertThat(count(pc3, Opcode.BROADCAST_START)).isEqualTo(1);
        assertThat(count(pc2, Opcode.BROADCAST_START)).isZero();
        assertThat(showcaseFlags(pc2)).containsExactly(true);
        // máy nguồn kết nối lại → vẫn KHÔNG bị kéo vào buổi chiếu; máy khác thì có
        assertThat(svc.isActiveFor(1, 2)).isFalse();
        assertThat(svc.isActiveFor(1, 3)).isTrue();
        assertThat(showcase.isSource(2)).isTrue();
        verify(audit).log(eq(7), isNull(), eq("BROADCAST_START"), contains("source=PC02"));
    }

    @Test
    void selectedTargets_sourceRemovedFromSet() {
        Map<String, Object> r = svc.start(1, Set.of(1, 2), src2, "u7:a", teacher);
        assertThat(r.get("dispatched")).isEqualTo(1);
        assertThat(r.get("computerIds")).isEqualTo(new java.util.TreeSet<>(Set.of(1)));
        assertThat(count(pc2, Opcode.BROADCAST_START)).isZero();
        assertThat(count(pc3, Opcode.BROADCAST_START)).isZero();
    }

    @Test
    void onlySourceSelected_is400() {
        assertThatThrownBy(() -> svc.start(1, Set.of(2), src2, "u7:a", teacher))
                .isInstanceOf(ApiException.class).hasMessageContaining("máy nguồn");
        assertThat(showcase.source()).isNull();
    }

    @Test
    void teacherSource_publishesTeacher() {
        Map<String, Object> r = svc.start(1, null, "u7:a", teacher);
        assertThat(r).containsEntry("source", "TEACHER").containsEntry("sourceComputerId", null);
        @SuppressWarnings("unchecked")
        ArgumentCaptor<Object> ev = ArgumentCaptor.forClass(Object.class);
        verify(publisher).send(eq("/topic/broadcast"), eq(1), ev.capture());
        assertThat((Map<String, Object>) ev.getValue()).containsEntry("source", "TEACHER").containsKey("sourceComputerName");
    }

    @Test
    void remoteStartDuringShowcase_keepsShowcaseLabel() {
        svc.start(1, null, src2, "u7:a", teacher);
        remote.addViewer("u7:a", 2, pc2, 7);   // Admin App mở Remote SAU khi bắt đầu chiếu
        remote.addViewer("u7:a", 3, pc3, 7);   // máy khác: START_REMOTE 0 byte như cũ
        assertThat(showcaseFlags(pc2)).containsExactly(true, true);
        assertThat(pc3.last(Opcode.START_REMOTE).payload()).isEmpty();
    }

    @Test
    void stop_withViewers_sendsShowcaseFalse() {
        remote.addViewer("u7:a", 2, pc2, 7);
        svc.start(1, null, src2, "u7:a", teacher);
        svc.stop("u7:a", false, teacher);
        assertThat(showcaseFlags(pc2)).containsExactly(false, true, false);
        assertThat(showcase.source()).isNull();
        assertThat(count(pc2, Opcode.BROADCAST_STOP)).isZero();
        assertThat(count(pc1, Opcode.BROADCAST_STOP)).isEqualTo(1);
    }

    @Test
    void stop_withoutViewers_sendsNothingToSource() {
        svc.start(1, null, src2, "u7:a", teacher);
        int before = pc2.sent.size();
        svc.stop("u7:a", false, teacher);
        assertThat(pc2.sent).hasSize(before);
    }

    @Test
    void switchSource_oldSourceBecomesReceiver_newSourceReleased() {
        remote.addViewer("u7:a", 2, pc2, 7);
        remote.addViewer("u7:a", 3, pc3, 7);
        svc.start(1, null, src2, "u7:a", teacher);
        svc.start(1, null, new BroadcastService.Source(3, "PC03"), "u7:a", teacher);
        assertThat(count(pc3, Opcode.BROADCAST_STOP)).isEqualTo(1);      // từ người xem → máy nguồn
        assertThat(count(pc2, Opcode.BROADCAST_START)).isEqualTo(1);     // nguồn cũ thành máy nhận
        assertThat(showcaseFlags(pc2)).endsWith(false);                  // nhãn nguồn cũ trả về thường
        assertThat(showcaseFlags(pc3)).endsWith(true);
        assertThat(showcase.source()).isEqualTo(3);
    }

    @Test
    void revoke_releasesSource() {
        remote.addViewer("u7:a", 2, pc2, 7);
        svc.start(1, null, src2, "u7:a", teacher);
        when(access.canAccessRoom(eq(7), eq(1))).thenReturn(false);
        assertThat(svc.revokeIfOwnerLostAccess()).isTrue();
        assertThat(showcaseFlags(pc2)).endsWith(false);
        assertThat(showcase.source()).isNull();
    }

    /** v1.7: đổi nguồn ngược về giáo viên mà không dừng phiên – máy nguồn cũ thành máy nhận, nhãn trả về thường. */
    @Test
    void switchStudentBackToTeacher_keepsSession() {
        remote.addViewer("u7:a", 2, pc2, 7);
        svc.start(1, null, src2, "u7:a", teacher);
        long stopsPc1 = count(pc1, Opcode.BROADCAST_STOP);
        Map<String, Object> r = svc.start(1, null, null, "u7:a", teacher);
        assertThat(r).containsEntry("source", "TEACHER");
        assertThat(count(pc2, Opcode.BROADCAST_START)).isEqualTo(1);    // nguồn cũ giờ nhận hình giáo viên
        assertThat(showcaseFlags(pc2)).endsWith(false);
        assertThat(showcase.source()).isNull();
        assertThat(count(pc1, Opcode.BROADCAST_STOP)).isEqualTo(stopsPc1); // máy đang xem không bị đóng cửa sổ
        assertThat(svc.isActiveFor(1, 2)).isTrue();
    }
}
