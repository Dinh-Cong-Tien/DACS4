package vn.edu.vku.labmaster.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.scheduling.TaskScheduler;
import vn.edu.vku.labmaster.config.LabmasterProperties;
import vn.edu.vku.labmaster.controller.BroadcastControllerAccess;
import vn.edu.vku.labmaster.dto.ApiException;
import vn.edu.vku.labmaster.repository.ComputerRoomRepository;
import vn.edu.vku.labmaster.security.AuthUser;
import vn.edu.vku.labmaster.security.RoomAccessService;
import vn.edu.vku.labmaster.tcp.RecordingSession;
import vn.edu.vku.labmaster.tcp.SessionRegistry;
import vn.edu.vku.labmaster.websocket.ComputerStatusPublisher;

import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/** v1.8.1 (docs/01 Mục 7.2): BROADCAST_START mang địa chỉ máy Admin để máy trạm khác mạng gửi gói chào ngược về. */
class BroadcastSendersTest {

    SessionRegistry registry = new SessionRegistry();
    ComputerRoomRepository rooms = mock(ComputerRoomRepository.class);
    RoomAccessService access = mock(RoomAccessService.class);
    LabmasterProperties props = mock(LabmasterProperties.class);
    BroadcastService svc = new BroadcastService(registry, new RoomLocks(), rooms, mock(ComputerStatusPublisher.class),
            mock(AuditService.class), mock(TaskScheduler.class), props, access);
    AuthUser teacher = new AuthUser(7, "teacher", "ROLE_TEACHER");
    AuthUser other = new AuthUser(8, "teacher2", "ROLE_TEACHER");
    RecordingSession pc1 = new RecordingSession(1, "00:00:00:00:00:01", 1, "PC01");

    @BeforeEach
    void setUp() {
        when(rooms.existsById(anyInt())).thenReturn(true);
        when(props.multicast()).thenReturn(new LabmasterProperties.Multicast("239.255.42.99", 5005));
        when(access.canAccessRoom(any(AuthUser.class), anyInt())).thenReturn(true);
        registry.register(pc1);
    }

    @Test
    void noSenders_payloadUnchanged() {
        svc.start(1, null, null, "u7:a", teacher);
        assertThat(svc.startPayload()).isEqualTo(Map.of("group", "239.255.42.99", "port", 5005));
    }

    @Test
    void senders_includedInPayload_andKeptForReconnect() {
        svc.start(1, null, null, "u7:a", teacher, new BroadcastService.Senders(List.of("100.73.249.82", "192.168.1.151"), 5006));
        Map<String, Object> p = svc.startPayload(); // StateRestorer dùng đúng payload này khi máy kết nối lại
        assertThat(p.get("senderHosts")).isEqualTo(List.of("100.73.249.82", "192.168.1.151"));
        assertThat(p.get("senderPort")).isEqualTo(5006);
        assertThat(new String(pc1.sent.get(pc1.sent.size() - 1).payload())).contains("\"senderPort\":5006").contains("100.73.249.82");
    }

    @Test
    void conflictingStart_keepsOwnersSenders() {
        svc.start(1, null, null, "u7:a", teacher, new BroadcastService.Senders(List.of("10.0.0.1"), 5006));
        assertThatThrownBy(() -> svc.start(1, null, null, "u8:b", other, new BroadcastService.Senders(List.of("10.0.0.2"), 5006)))
                .isInstanceOf(ApiException.class);
        assertThat(svc.startPayload().get("senderHosts")).isEqualTo(List.of("10.0.0.1"));
    }

    @Test
    void validation() {
        assertThat(BroadcastControllerAccess.senders(null, null)).isNull();
        assertThat(BroadcastControllerAccess.senders(List.of("100.73.249.82", "100.73.249.82"), 5006).hosts()).containsExactly("100.73.249.82");
        assertThatThrownBy(() -> BroadcastControllerAccess.senders(List.of("300.1.1.1"), 5006)).isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> BroadcastControllerAccess.senders(List.of("1.2.3.4"), 0)).isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> BroadcastControllerAccess.senders(List.of("1.2.3.4"), null)).isInstanceOf(ApiException.class);
    }
}
