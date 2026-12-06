package vn.edu.vku.labmaster.scheduler;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import vn.edu.vku.labmaster.repository.AppBlockEventRepository;
import vn.edu.vku.labmaster.repository.ResourceAlertRepository;
import vn.edu.vku.labmaster.repository.SystemMetricRepository;

import java.time.LocalDateTime;

/**
 * Xóa lịch sử hiệu năng cũ hơn 7 ngày, cảnh báo đã đóng cũ hơn 30 ngày và (v1.6) sự kiện chặn ứng dụng cũ hơn 30 ngày,
 * 3 giờ sáng mỗi ngày (docs/02 Mục 6). v1.12: activity_events / app_usage cũ hơn 30 ngày.
 */
@Component
public class MetricRetentionJob {

    private static final Logger log = LoggerFactory.getLogger(MetricRetentionJob.class);

    private final SystemMetricRepository repo;
    private final ResourceAlertRepository alerts;
    private AppBlockEventRepository appBlocks;

    /** v1.6 (setter – giữ test cũ): dọn app_block_events cũ hơn 30 ngày. */
    @org.springframework.beans.factory.annotation.Autowired
    public void setAppBlocks(AppBlockEventRepository appBlocks) {
        this.appBlocks = appBlocks;
    }

    private vn.edu.vku.labmaster.repository.ActivityEventRepository activityEvents;
    private vn.edu.vku.labmaster.repository.AppUsageRepository appUsage;

    /** v1.12 (setter – giữ test cũ): dọn activity_events / app_usage cũ hơn 30 ngày (docs/02 Mục 6). */
    @org.springframework.beans.factory.annotation.Autowired
    public void setV112(vn.edu.vku.labmaster.repository.ActivityEventRepository activityEvents,
                        vn.edu.vku.labmaster.repository.AppUsageRepository appUsage) {
        this.activityEvents = activityEvents;
        this.appUsage = appUsage;
    }

    public MetricRetentionJob(SystemMetricRepository repo, ResourceAlertRepository alerts) {
        this.repo = repo;
        this.alerts = alerts;
    }

    @Scheduled(cron = "0 0 3 * * *")
    public void purge() {
        // 2 bước độc lập: lỗi xóa metrics (vd. khóa bảng, DB chập chờn) không được làm bỏ qua bước dọn cảnh báo
        try {
            int n = repo.deleteOlderThan(LocalDateTime.now().minusDays(7));
            log.info("Đã xóa {} dòng system_metrics cũ hơn 7 ngày", n);
        } catch (Exception e) {
            log.error("Không xóa được system_metrics cũ: {}", e.toString());
        }
        try {
            int a = alerts.deleteResolvedOlderThan(LocalDateTime.now().minusDays(30));
            log.info("Đã xóa {} cảnh báo tài nguyên RESOLVED cũ hơn 30 ngày", a);
        } catch (Exception e) {
            log.error("Không xóa được cảnh báo tài nguyên cũ: {}", e.toString());
        }
        if (appBlocks != null) {
            try {
                int b = appBlocks.deleteOlderThan(LocalDateTime.now().minusDays(30));
                log.info("Đã xóa {} sự kiện chặn ứng dụng cũ hơn 30 ngày", b);
            } catch (Exception e) {
                log.error("Không xóa được app_block_events cũ: {}", e.toString());
            }
        }
        if (activityEvents != null) {
            try {
                int n = activityEvents.deleteOlderThan(LocalDateTime.now().minusDays(30));
                log.info("Đã xóa {} sự kiện dòng thời gian cũ hơn 30 ngày", n);
            } catch (Exception e) {
                log.error("Không xóa được activity_events cũ: {}", e.toString());
            }
        }
        if (appUsage != null) {
            try {
                int n = appUsage.deleteOlderThan(LocalDateTime.now().minusDays(30));
                log.info("Đã xóa {} đoạn dùng ứng dụng cũ hơn 30 ngày", n);
            } catch (Exception e) {
                log.error("Không xóa được app_usage cũ: {}", e.toString());
            }
        }
    }
}
