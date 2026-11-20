package vn.edu.vku.labmaster.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.Pageable;
import org.springframework.test.util.ReflectionTestUtils;
import vn.edu.vku.labmaster.dto.AlertDtos.AlertDto;
import vn.edu.vku.labmaster.dto.AlertDtos.AlertEvent;
import vn.edu.vku.labmaster.dto.AlertDtos.AlertRuleUpdate;
import vn.edu.vku.labmaster.entity.AlertMetric;
import vn.edu.vku.labmaster.entity.AlertRule;
import vn.edu.vku.labmaster.entity.AlertStatus;
import vn.edu.vku.labmaster.entity.ResourceAlert;
import vn.edu.vku.labmaster.repository.AlertRuleRepository;
import vn.edu.vku.labmaster.repository.ComputerRepository;
import vn.edu.vku.labmaster.repository.ResourceAlertRepository;
import vn.edu.vku.labmaster.repository.SystemMetricRepository;
import vn.edu.vku.labmaster.repository.UserRepository;
import vn.edu.vku.labmaster.security.AuthUser;
import vn.edu.vku.labmaster.tcp.RecordingSession;
import vn.edu.vku.labmaster.websocket.ComputerStatusPublisher;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicLong;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/** Hồi quy các lỗi tìm thấy khi review v1.3 (AlertService / MetricService). */
class AlertServiceRegressionTest {

    AlertRuleRepository rules = mock(AlertRuleRepository.class);
    ResourceAlertRepository alerts = mock(ResourceAlertRepository.class);
    ComputerRepository computers = mock(ComputerRepository.class);
    UserRepository users = mock(UserRepository.class);
    ComputerStatusPublisher publisher = mock(ComputerStatusPublisher.class);
    AuditService audit = mock(AuditService.class);
    AtomicLong now = new AtomicLong(50_000_000);
    AlertRule cpuRule = new AlertRule(AlertMetric.CPU, new BigDecimal("90.00"), 0, true);
    List<ResourceAlert> saved = new ArrayList<>();
    AlertService svc;
    AuthUser admin = new AuthUser(1, "admin", "ROLE_ADMIN");
    AuthUser teacher = new AuthUser(2, "teacher", "ROLE_TEACHER");

    @BeforeEach
    void setUp() {
        when(rules.findAll()).thenReturn(List.of(cpuRule,
                new AlertRule(AlertMetric.RAM, new BigDecimal("90.00"), 60, true),
                new AlertRule(AlertMetric.DISK, new BigDecimal("95.00"), 0, true)));
        when(rules.findById(AlertMetric.CPU)).thenReturn(Optional.of(cpuRule));
        when(alerts.save(any(ResourceAlert.class))).thenAnswer(inv -> {
            ResourceAlert a = inv.getArgument(0);
            ReflectionTestUtils.setField(a, "id", (long) (saved.size() + 1));
            ReflectionTestUtils.setField(a, "startedAt", LocalDateTime.now());
            saved.add(a);
            return a;
        });
        when(alerts.findById(anyLong())).thenAnswer(inv -> saved.stream()
                .filter(a -> a.getId().equals(inv.getArgument(0))).findFirst());
        when(alerts.resolve(anyLong(), any(), any())).thenReturn(1);
        when(computers.findAllById(any())).thenReturn(List.of());
        svc = new AlertService(rules, alerts, computers, users, publisher, audit, now::get);
        svc.onStartup();
    }

    private List<AlertEvent> events() {
        var cap = org.mockito.ArgumentCaptor.forClass(Object.class);
        verify(publisher, atLeast(0)).send(eq(AlertService.TOPIC), any(), cap.capture());
        return cap.getAllValues().stream().map(o -> (AlertEvent) o).toList();
    }

    /** Lỗi: mẫu đến trễ sau khi máy đã bị dọn (onDisconnect) mở cảnh báo DISK (duration 0) cho máy OFFLINE → OPEN mãi. */
    @Test
    void metricFromClosedSession_neverOpensAlert() {
        svc.onMetrics(7, 10, 10, 99, () -> false);
        assertThat(saved).isEmpty();
        verify(alerts, never()).save(any());
    }

    @Test
    void metricService_skipsClosedSession_entirely() {
        SystemMetricRepository metricRepo = mock(SystemMetricRepository.class);
        AlertService alertSvc = mock(AlertService.class);
        MetricService ms = new MetricService(metricRepo, publisher, alertSvc);
        RecordingSession s = new RecordingSession(7, "02:00:00:00:00:07", 1, "PC07");
        s.close();
        ms.record(s, 50, 50, 99);
        assertThat(ms.latest(7)).isNull();           // không hồi sinh latest vừa forget
        verifyNoInteractions(alertSvc, metricRepo);
        verify(publisher, never()).send(eq("/topic/computers/metrics"), any(), any());
    }

    @Test
    void metricService_passesLivenessCheck_evaluatedLater() {
        AlertService alertSvc = mock(AlertService.class);
        MetricService ms = new MetricService(mock(SystemMetricRepository.class), publisher, alertSvc);
        RecordingSession s = new RecordingSession(8, "02:00:00:00:00:08", 1, "PC08");
        ms.record(s, 50, 50, 99);
        var cap = org.mockito.ArgumentCaptor.forClass(java.util.function.BooleanSupplier.class);
        verify(alertSvc).onMetrics(eq(8), eq(50.0), eq(50.0), eq(99.0), cap.capture());
        assertThat(cap.getValue().getAsBoolean()).isTrue();
        s.close(); // phiên bị đóng trong lúc chờ khóa của AlertService → kiểm tra trong khóa thấy false
        assertThat(cap.getValue().getAsBoolean()).isFalse();
    }

    /** Lỗi: DB còn cảnh báo OPEN mà bộ nhớ không biết → INSERT vi phạm uq_alert_open lặp lại mỗi 2 giây, không bao giờ đóng. */
    @Test
    void duplicateOpenInDb_isAdopted_insteadOfFailingEveryReport() {
        ResourceAlert existing = new ResourceAlert(3, AlertMetric.CPU, new BigDecimal("90.00"), new BigDecimal("93.00"));
        ReflectionTestUtils.setField(existing, "id", 77L);
        doThrow(new DataIntegrityViolationException("uq_alert_open")).when(alerts).save(any(ResourceAlert.class));
        when(alerts.findOpen(3, AlertMetric.CPU)).thenReturn(Optional.of(existing));

        svc.onMetrics(3, 95, 10, 10);
        svc.onMetrics(3, 96, 10, 10);
        svc.onMetrics(3, 97, 10, 10);
        verify(alerts, times(1)).save(any()); // lần sau đã nhận lại #77, không INSERT nữa
        assertThat(events()).isEmpty();       // không đẩy OPENED trùng

        svc.onMetrics(3, 20, 10, 10);
        verify(alerts).resolve(eq(77L), argThat(b -> b.compareTo(new BigDecimal("97.00")) == 0), any());
    }

    /** REST hiện đỉnh mới nhất (bộ nhớ) cho cảnh báo còn OPEN – DB chỉ có giá trị lúc mở. */
    @Test
    void openAlertDto_showsLivePeak() {
        svc.onMetrics(1, 91, 10, 10);
        svc.onMetrics(1, 98.6, 10, 10);
        assertThat(saved).hasSize(1);
        when(alerts.findOpenNewestFirst(any(Pageable.class))).thenReturn(List.of(saved.get(0)));
        AlertDto dto = svc.list("OPEN", null, 100).get(0);
        assertThat(dto.peakPercent()).isEqualTo(98.6);
        assertThat(dto.status()).isEqualTo("OPEN");
    }

    @Test
    void openList_usesOpenOnlyQueries() {
        svc.list("open", null, 100);
        svc.list("OPEN", 5, 9999);
        verify(alerts).findOpenNewestFirst(argThat(p -> p.getPageSize() == 100));
        verify(alerts).findOpenByComputerNewestFirst(eq(5), argThat(p -> p.getPageSize() == 500));
    }

    /** Hai người xác nhận cùng lúc: chỉ người thắng UPDATE có điều kiện mới đẩy ACKED + ghi audit. */
    @Test
    void ack_onlyWinnerPublishes_andAudits() {
        svc.onMetrics(4, 99, 10, 10);
        ResourceAlert a = saved.get(0);
        clearInvocations(publisher);

        when(alerts.acknowledge(eq(a.getId()), anyInt(), any())).thenReturn(0); // người khác vừa xác nhận trước
        svc.acknowledge(a.getId(), teacher);
        verify(publisher, never()).send(eq(AlertService.TOPIC), any(), any());
        verify(audit, never()).log(any(), any(), eq("ACK_ALERT"), any());

        when(alerts.acknowledge(eq(a.getId()), anyInt(), any())).thenReturn(1);
        svc.acknowledge(a.getId(), teacher);
        assertThat(events()).extracting(AlertEvent::event).containsExactly("ACKED");
        verify(audit).log(eq(2), eq(4), eq("ACK_ALERT"), eq("CPU #" + a.getId()));
    }

    /** Tắt quy tắc rồi mẫu metrics tới ngay: không mở lại (quy tắc đọc trong khóa). */
    @Test
    void disableRule_thenMetric_doesNotReopen() {
        svc.onMetrics(1, 99, 10, 10);
        assertThat(saved).hasSize(1);
        when(alerts.findByStatusAndMetric(AlertStatus.OPEN, AlertMetric.CPU)).thenReturn(List.of());
        cpuRule.setEnabled(false);
        svc.updateRule("CPU", new AlertRuleUpdate(null, null, false), admin);
        svc.onMetrics(1, 99, 10, 10);
        assertThat(saved).hasSize(1);
        verify(alerts).resolve(eq(1L), any(), any());
    }

    @Test
    void trackerOpenPeak() {
        AlertTracker t = new AlertTracker();
        AlertTracker.Rule r = new AlertTracker.Rule(90, 0, true);
        assertThat(t.observe(1, AlertMetric.CPU, r, 95, 0).kind()).isEqualTo(AlertTracker.Kind.OPEN);
        assertThat(t.openPeak(1, AlertMetric.CPU, 5)).isNull(); // chưa opened
        t.opened(1, AlertMetric.CPU, 5, 95);
        t.observe(1, AlertMetric.CPU, r, 97.5, 1);
        assertThat(t.openPeak(1, AlertMetric.CPU, 5)).isEqualTo(97.5);
        assertThat(t.openPeak(1, AlertMetric.CPU, 6)).isNull();  // id khác
        assertThat(t.openPeak(1, AlertMetric.RAM, 5)).isNull();
        t.observe(1, AlertMetric.CPU, r, 10, 2);                 // đóng
        assertThat(t.openPeak(1, AlertMetric.CPU, 5)).isNull();
    }
}
