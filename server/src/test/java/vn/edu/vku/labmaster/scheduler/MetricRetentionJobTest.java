package vn.edu.vku.labmaster.scheduler;

import org.junit.jupiter.api.Test;
import org.springframework.dao.QueryTimeoutException;
import vn.edu.vku.labmaster.repository.ResourceAlertRepository;
import vn.edu.vku.labmaster.repository.SystemMetricRepository;

import static org.assertj.core.api.Assertions.assertThatCode;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class MetricRetentionJobTest {

    /** Lỗi: xóa system_metrics ném lỗi → bước dọn resource_alerts bị bỏ qua (2 bước phải độc lập). */
    @Test
    void alertPurgeRuns_evenIfMetricPurgeFails() {
        SystemMetricRepository metrics = mock(SystemMetricRepository.class);
        ResourceAlertRepository alerts = mock(ResourceAlertRepository.class);
        when(metrics.deleteOlderThan(any())).thenThrow(new QueryTimeoutException("lock timeout"));
        assertThatCode(() -> new MetricRetentionJob(metrics, alerts).purge()).doesNotThrowAnyException();
        verify(alerts).deleteResolvedOlderThan(any());
    }
}
