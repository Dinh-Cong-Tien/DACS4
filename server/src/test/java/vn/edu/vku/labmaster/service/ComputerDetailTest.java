package vn.edu.vku.labmaster.service;

import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;
import vn.edu.vku.labmaster.dto.ApiException;
import vn.edu.vku.labmaster.dto.ComputerDtos.ComputerDto;
import vn.edu.vku.labmaster.entity.Computer;
import vn.edu.vku.labmaster.entity.ComputerStatus;
import vn.edu.vku.labmaster.repository.ComputerRepository;
import vn.edu.vku.labmaster.repository.ComputerRoomRepository;
import vn.edu.vku.labmaster.repository.SystemMetricRepository;
import vn.edu.vku.labmaster.tcp.RecordingSession;
import vn.edu.vku.labmaster.tcp.SessionRegistry;
import vn.edu.vku.labmaster.websocket.ComputerStatusPublisher;

import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.*;

/** GET /api/v1/computers/{id} (v1.3): cùng DTO với danh sách theo phòng, kèm metrics sống nếu online; không có → 404. */
class ComputerDetailTest {

    ComputerRepository repo = mock(ComputerRepository.class);
    SessionRegistry registry = new SessionRegistry();
    MetricService metrics = new MetricService(mock(SystemMetricRepository.class), mock(ComputerStatusPublisher.class),
            mock(AlertService.class));
    ComputerService svc = new ComputerService(repo, mock(ComputerRoomRepository.class), registry, metrics,
            mock(RoomLocks.class), mock(ComputerStatusPublisher.class), mock(ExamService.class), null,
            mock(ThumbnailService.class), mock(AlertService.class));

    private Computer computer(int id) {
        Computer c = new Computer();
        ReflectionTestUtils.setField(c, "id", id);
        c.setRoomId(1);
        c.setComputerName("LAB01-PC0" + id);
        c.setMacAddress("02:00:00:00:00:0" + id);
        c.setStatus(ComputerStatus.ONLINE);
        return c;
    }

    @Test
    void online_includesLatestMetrics() {
        when(repo.findById(3)).thenReturn(Optional.of(computer(3)));
        RecordingSession s = new RecordingSession(3, "02:00:00:00:00:03", 1, "LAB01-PC03");
        registry.register(s);
        metrics.record(s, 35.55, 60, 45.1);
        ComputerDto dto = svc.computer(3);
        assertThat(dto.id()).isEqualTo(3);
        assertThat(dto.roomId()).isEqualTo(1);
        assertThat(dto.computerName()).isEqualTo("LAB01-PC03");
        assertThat(dto.latestMetrics()).isNotNull();
        assertThat(dto.latestMetrics().ramPercent()).isEqualTo(60.0);
    }

    @Test
    void offline_hasNullMetrics() {
        when(repo.findById(4)).thenReturn(Optional.of(computer(4)));
        assertThat(svc.computer(4).latestMetrics()).isNull();
    }

    @Test
    void unknown_is404() {
        when(repo.findById(99)).thenReturn(Optional.empty());
        assertThatThrownBy(() -> svc.computer(99)).isInstanceOf(ApiException.class)
                .extracting(e -> ((ApiException) e).status().value()).isEqualTo(404);
    }
}
