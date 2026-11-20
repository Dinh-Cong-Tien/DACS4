package vn.edu.vku.labmaster.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;
import vn.edu.vku.labmaster.dto.AlertDtos.AlertEvent;
import vn.edu.vku.labmaster.dto.AlertDtos.AlertRuleUpdate;
import vn.edu.vku.labmaster.dto.ApiException;
import vn.edu.vku.labmaster.entity.AlertMetric;
import vn.edu.vku.labmaster.entity.AlertRule;
import vn.edu.vku.labmaster.entity.AlertStatus;
import vn.edu.vku.labmaster.entity.ResourceAlert;
import vn.edu.vku.labmaster.repository.AlertRuleRepository;
import vn.edu.vku.labmaster.repository.ComputerRepository;
import vn.edu.vku.labmaster.repository.ResourceAlertRepository;
import vn.edu.vku.labmaster.repository.UserRepository;
import vn.edu.vku.labmaster.security.AuthUser;
import vn.edu.vku.labmaster.websocket.ComputerStatusPublisher;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicLong;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/** AlertService (v1.3) với repository giả + đồng hồ giả: mở / đóng / mất kết nối / tắt quy tắc / kiểm tra dữ liệu. */
class AlertServiceTest {

    AlertRuleRepository rules = mock(AlertRuleRepository.class);
    ResourceAlertRepository alerts = mock(ResourceAlertRepository.class);
    ComputerRepository computers = mock(ComputerRepository.class);
    UserRepository users = mock(UserRepository.class);
    ComputerStatusPublisher publisher = mock(ComputerStatusPublisher.class);
    AuditService audit = mock(AuditService.class);
    AtomicLong now = new AtomicLong(10_000_000);
    AlertRule cpuRule = new AlertRule(AlertMetric.CPU, new BigDecimal("90.00"), 60, true);
    List<ResourceAlert> saved = new ArrayList<>();
    AlertService svc;

    @BeforeEach
    void setUp() {
        when(rules.findAll()).thenReturn(List.of(cpuRule,
                new AlertRule(AlertMetric.RAM, new BigDecimal("90.00"), 60, true),
                new AlertRule(AlertMetric.DISK, new BigDecimal("95.00"), 0, true)));
        when(rules.findById(AlertMetric.CPU)).thenReturn(Optional.of(cpuRule));
        when(alerts.save(any(ResourceAlert.class))).thenAnswer(inv -> {
            ResourceAlert a = inv.getArgument(0);
            ReflectionTestUtils.setField(a, "id", (long) (saved.size() + 1));
            ReflectionTestUtils.setField(a, "startedAt", java.time.LocalDateTime.now());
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

    private List<String> events() {
        var cap = org.mockito.ArgumentCaptor.forClass(Object.class);
        verify(publisher, atLeast(0)).send(eq(AlertService.TOPIC), any(), cap.capture());
        return cap.getAllValues().stream().map(o -> ((AlertEvent) o).event()).toList();
    }

    @Test
    void startup_resolvesAllOpen() {
        verify(alerts).resolveAllOpen(any());
    }

    @Test
    void cpuAboveThresholdFor60s_opensOnce_thenResolvesBelowHysteresis() {
        svc.onMetrics(1, 95, 10, 10);
        now.addAndGet(58_000);
        svc.onMetrics(1, 96, 10, 10);
        assertThat(saved).isEmpty();
        now.addAndGet(2_000);
        svc.onMetrics(1, 97, 10, 10);
        assertThat(saved).hasSize(1);
        assertThat(saved.get(0).getMetric()).isEqualTo(AlertMetric.CPU);
        assertThat(saved.get(0).getPeakPercent()).isEqualByComparingTo("97.00");
        assertThat(saved.get(0).getThresholdPercent()).isEqualByComparingTo("90.00");
        now.addAndGet(2_000);
        svc.onMetrics(1, 99.1, 10, 10);   // đỉnh mới
        svc.onMetrics(1, 86, 10, 10);     // trong dải trễ
        assertThat(saved).hasSize(1);
        verify(alerts, never()).resolve(anyLong(), any(), any());
        svc.onMetrics(1, 50, 10, 10);
        verify(alerts).resolve(eq(1L), argThat(b -> b.compareTo(new BigDecimal("99.10")) == 0), any());
        assertThat(events()).containsExactly("OPENED", "RESOLVED");
    }

    @Test
    void disk_zeroDuration_opensImmediately() {
        svc.onMetrics(1, 10, 10, 96);
        assertThat(saved).extracting(ResourceAlert::getMetric).containsExactly(AlertMetric.DISK);
    }

    @Test
    void disconnect_resolvesOpenAlerts() {
        svc.onMetrics(3, 10, 10, 99);
        assertThat(saved).hasSize(1);
        svc.onDisconnect(3);
        verify(alerts).resolve(eq(1L), any(), any());
        svc.onDisconnect(3); // lần 2: không còn gì để đóng
        verify(alerts, times(1)).resolve(anyLong(), any(), any());
    }

    @Test
    void disablingRule_resolvesOpenAlerts_andStopsNewOnes() {
        cpuRule.setDurationSeconds(0);
        svc.updateRule("cpu", new AlertRuleUpdate(null, 0, null), new AuthUser(1, "admin", "ROLE_ADMIN"));
        svc.onMetrics(1, 95, 10, 10);
        assertThat(saved).hasSize(1);
        when(alerts.findByStatusAndMetric(AlertStatus.OPEN, AlertMetric.CPU)).thenReturn(List.of());
        svc.updateRule("CPU", new AlertRuleUpdate(null, null, false), new AuthUser(1, "admin", "ROLE_ADMIN"));
        verify(alerts).resolve(eq(1L), any(), any());
        svc.onMetrics(1, 100, 10, 10);
        assertThat(saved).hasSize(1); // quy tắc tắt → không mở mới
        verify(audit, times(2)).log(eq(1), isNull(), eq("UPDATE_ALERT_RULE"), anyString());
    }

    @Test
    void ruleValidation() {
        AuthUser admin = new AuthUser(1, "admin", "ROLE_ADMIN");
        assertThatThrownBy(() -> svc.updateRule("CPU", new AlertRuleUpdate(49.9, 60, true), admin))
                .isInstanceOf(ApiException.class).extracting(e -> ((ApiException) e).status().value()).isEqualTo(400);
        assertThatThrownBy(() -> svc.updateRule("CPU", new AlertRuleUpdate(100.1, 60, true), admin))
                .extracting(e -> ((ApiException) e).status().value()).isEqualTo(400);
        assertThatThrownBy(() -> svc.updateRule("CPU", new AlertRuleUpdate(90.0, 3601, true), admin))
                .extracting(e -> ((ApiException) e).status().value()).isEqualTo(400);
        assertThatThrownBy(() -> svc.updateRule("CPU", new AlertRuleUpdate(90.0, -1, true), admin))
                .extracting(e -> ((ApiException) e).status().value()).isEqualTo(400);
        assertThatThrownBy(() -> svc.updateRule("GPU", new AlertRuleUpdate(90.0, 60, true), admin))
                .extracting(e -> ((ApiException) e).status().value()).isEqualTo(404);
        assertThat(svc.updateRule("CPU", new AlertRuleUpdate(50.0, 3600, true), admin).thresholdPercent()).isEqualTo(50.0);
        assertThatThrownBy(() -> svc.list("CLOSED", null, 100))
                .extracting(e -> ((ApiException) e).status().value()).isEqualTo(400);
    }
}
