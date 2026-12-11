package vn.edu.vku.labmaster.service;

import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;
import vn.edu.vku.labmaster.entity.Computer;
import vn.edu.vku.labmaster.entity.ComputerStatus;
import vn.edu.vku.labmaster.repository.ComputerRepository;
import vn.edu.vku.labmaster.repository.ComputerRoomRepository;
import vn.edu.vku.labmaster.repository.SystemMetricRepository;
import vn.edu.vku.labmaster.tcp.RecordingSession;
import vn.edu.vku.labmaster.tcp.SessionRegistry;
import vn.edu.vku.labmaster.websocket.ComputerStatusPublisher;

import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

/**
 * v1.19: Agent cũ báo nhầm MAC card ảo VMware (00:50:56:…); Agent mới báo MAC Wi-Fi thật → Server phải nhận lại máy cũ
 * (giữ chỗ ngồi / lịch sử), không tạo máy thứ 2 trùng tên. Lỗi thấy thật trên Neon 11/12: DESKTOP-93QRENQ có 2 dòng
 * (VMnet1 rồi VMnet8).
 */
class ComputerMacAdoptTest {

    ComputerRepository repo = mock(ComputerRepository.class);
    ComputerRoomRepository rooms = mock(ComputerRoomRepository.class);
    SessionRegistry registry = new SessionRegistry();
    ComputerService svc = new ComputerService(repo, rooms, registry,
            new MetricService(mock(SystemMetricRepository.class), mock(ComputerStatusPublisher.class), mock(AlertService.class)),
            mock(RoomLocks.class), mock(ComputerStatusPublisher.class), mock(ExamService.class), null,
            mock(ThumbnailService.class), mock(AlertService.class));

    {
        when(repo.save(any(Computer.class))).thenAnswer(inv -> inv.getArgument(0));
        when(repo.findByMacAddress(any())).thenReturn(Optional.empty());
        when(rooms.existsById(any())).thenReturn(true);
    }

    private static Computer pc(int id, String name, String mac, ComputerStatus st) {
        Computer c = new Computer();
        ReflectionTestUtils.setField(c, "id", id);
        c.setRoomId(1);
        c.setComputerName(name);
        c.setMacAddress(mac);
        c.setStatus(st);
        ReflectionTestUtils.setField(c, "seatRow", (short) 2);
        return c;
    }

    @Test
    void virtualMacRow_sameName_offline_isAdopted_keepsIdAndSeat() {
        Computer old = pc(614, "DESKTOP-93QRENQ", "00:50:56:C0:00:01", ComputerStatus.OFFLINE);
        Computer dup = pc(633, "DESKTOP-93QRENQ", "00:50:56:C0:00:08", ComputerStatus.OFFLINE);
        when(repo.findByComputerNameIgnoreCaseOrderByIdAsc("DESKTOP-93QRENQ")).thenReturn(List.of(old, dup));
        Computer c = svc.upsertOnHandshake("A4:C3:F0:11:22:33", "DESKTOP-93QRENQ", "192.168.1.151", 5, "1.19", null);
        assertThat(c.getId()).isEqualTo(614);
        assertThat(c.getMacAddress()).isEqualTo("A4:C3:F0:11:22:33");
        assertThat(c.getRoomId()).isEqualTo(1);          // không đổi phòng theo roomId khai báo
        assertThat(c.getSeatRow()).isEqualTo((short) 2); // giữ chỗ ngồi
    }

    @Test
    void realMacRow_orOnlineRow_isNotAdopted_newComputerCreated() {
        Computer real = pc(5, "PC05", "A4:C3:F0:00:00:05", ComputerStatus.OFFLINE);       // 2 máy thật trùng tên
        Computer online = pc(6, "PC05", "00:50:56:00:00:06", ComputerStatus.ONLINE);     // đang online
        Computer liveSession = pc(7, "PC05", "00:50:56:00:00:07", ComputerStatus.OFFLINE);
        registry.register(new RecordingSession(7, "00:50:56:00:00:07", 1, "PC05"));      // phiên vẫn sống
        when(repo.findByComputerNameIgnoreCaseOrderByIdAsc("PC05")).thenReturn(List.of(real, online, liveSession));
        Computer c = svc.upsertOnHandshake("A4:C3:F0:99:99:99", "PC05", "10.0.0.5", 1, "1.19", null);
        assertThat(c.getId()).isNull(); // máy mới
        assertThat(c.getMacAddress()).isEqualTo("A4:C3:F0:99:99:99");
    }

    @Test
    void newMacItselfVirtual_neverAdopts() {
        Computer old = pc(9, "PC09", "00:00:00:00:00:00", ComputerStatus.OFFLINE);
        when(repo.findByComputerNameIgnoreCaseOrderByIdAsc("PC09")).thenReturn(List.of(old));
        Computer c = svc.upsertOnHandshake("00:50:56:C0:00:09", "PC09", "10.0.0.9", 1, "1.19", null);
        assertThat(c.getId()).isNull();
    }

    @Test
    void isVirtualMac_rules() {
        assertThat(ComputerService.isVirtualMac("00:50:56:C0:00:01")).isTrue();
        assertThat(ComputerService.isVirtualMac("08-00-27-aa-bb-cc")).isTrue();
        assertThat(ComputerService.isVirtualMac("00:15:5d:01:02:03")).isTrue();
        assertThat(ComputerService.isVirtualMac("00:00:00:00:00:00")).isTrue();
        assertThat(ComputerService.isVirtualMac(null)).isTrue();
        assertThat(ComputerService.isVirtualMac("A4:C3:F0:11:22:33")).isFalse();
        assertThat(ComputerService.isVirtualMac("00:93:37:E4:24:C9")).isFalse();
    }
}
