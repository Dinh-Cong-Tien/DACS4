package vn.edu.vku.labmaster.service;

import org.junit.jupiter.api.Test;
import vn.edu.vku.labmaster.dto.ApiException;
import vn.edu.vku.labmaster.dto.ComputerDtos.MetricHistory;
import vn.edu.vku.labmaster.entity.Computer;
import vn.edu.vku.labmaster.repository.SystemMetricRepository;
import vn.edu.vku.labmaster.service.MetricHistoryService.Range;

import java.math.BigDecimal;
import java.sql.Timestamp;
import java.time.LocalDateTime;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/** Lịch sử metrics (v1.3): kiểm tra range + kích thước bucket + ánh xạ dòng kết quả. */
class MetricHistoryServiceTest {

    @Test
    void rangeParsing_andBucketSizes() {
        assertThat(Range.parse(null)).isEqualTo(Range.H1);
        assertThat(Range.parse("")).isEqualTo(Range.H1);
        assertThat(Range.parse("1h").bucketSeconds).isEqualTo(30);
        assertThat(Range.parse("6h").bucketSeconds).isEqualTo(120);
        assertThat(Range.parse("24H").bucketSeconds).isEqualTo(300);
        assertThat(Range.parse("7d").bucketSeconds).isEqualTo(1800);
        for (String bad : List.of("2h", "1d", "30d", "abc", "1 h", "-1h")) {
            assertThatThrownBy(() -> Range.parse(bad)).isInstanceOf(ApiException.class)
                    .extracting(e -> ((ApiException) e).status().value()).isEqualTo(400);
        }
    }

    @Test
    void invalidRange_is400_beforeLookup_unknownComputer_is404() {
        SystemMetricRepository repo = mock(SystemMetricRepository.class);
        ComputerService computers = mock(ComputerService.class);
        when(computers.require(99)).thenThrow(ApiException.notFound("Không tìm thấy máy #99"));
        MetricHistoryService svc = new MetricHistoryService(repo, computers);
        assertThatThrownBy(() -> svc.history(99, "5m"))
                .extracting(e -> ((ApiException) e).status().value()).isEqualTo(400);
        assertThatThrownBy(() -> svc.history(99, "1h"))
                .extracting(e -> ((ApiException) e).status().value()).isEqualTo(404);
        verifyNoInteractions(repo);
    }

    @Test
    void mapsRows_toPoints() {
        SystemMetricRepository repo = mock(SystemMetricRepository.class);
        ComputerService computers = mock(ComputerService.class);
        when(computers.require(1)).thenReturn(mock(Computer.class));
        LocalDateTime t = LocalDateTime.of(2026, 11, 11, 9, 30);
        when(repo.history(eq(1), any(), eq(120))).thenReturn(List.<Object[]>of(
                new Object[]{Timestamp.valueOf(t), new BigDecimal("35.5"), new BigDecimal("60.0"), new BigDecimal("45.1"),
                        new BigDecimal("52.0"), new BigDecimal("61.2")},
                new Object[]{t.plusMinutes(2), null, new BigDecimal("1.0"), null, null, new BigDecimal("1.0")}));
        MetricHistory h = new MetricHistoryService(repo, computers).history(1, "6h");
        assertThat(h.computerId()).isEqualTo(1);
        assertThat(h.range()).isEqualTo("6h");
        assertThat(h.bucketSeconds()).isEqualTo(120);
        assertThat(h.points()).hasSize(2);
        assertThat(h.points().get(0).t()).isEqualTo(t);
        assertThat(h.points().get(0).cpu()).isEqualTo(35.5);
        assertThat(h.points().get(0).ramMax()).isEqualTo(61.2);
        assertThat(h.points().get(1).cpu()).isNull();
    }
}
