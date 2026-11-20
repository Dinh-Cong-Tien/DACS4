package vn.edu.vku.labmaster.entity;

import jakarta.persistence.*;
import java.math.BigDecimal;
import java.time.LocalDateTime;

/** Ngưỡng cảnh báo tài nguyên (v1.3) – bảng alert_rules, 1 dòng / chỉ số. */
@Entity
@Table(name = "alert_rules")
public class AlertRule {
    @Id
    @Enumerated(EnumType.STRING)
    @Column(length = 10)
    private AlertMetric metric;

    @Column(name = "threshold_percent", nullable = false, precision = 5, scale = 2)
    private BigDecimal thresholdPercent;

    @Column(name = "duration_seconds", nullable = false)
    private int durationSeconds;

    @Column(nullable = false)
    private boolean enabled;

    @Column(name = "updated_at")
    private LocalDateTime updatedAt;

    protected AlertRule() {}

    public AlertRule(AlertMetric metric, BigDecimal thresholdPercent, int durationSeconds, boolean enabled) {
        this.metric = metric;
        this.thresholdPercent = thresholdPercent;
        this.durationSeconds = durationSeconds;
        this.enabled = enabled;
    }

    @PrePersist
    @PreUpdate
    void touch() { updatedAt = LocalDateTime.now(); }

    public AlertMetric getMetric() { return metric; }
    public BigDecimal getThresholdPercent() { return thresholdPercent; }
    public int getDurationSeconds() { return durationSeconds; }
    public boolean isEnabled() { return enabled; }
    public LocalDateTime getUpdatedAt() { return updatedAt; }
    public void setThresholdPercent(BigDecimal thresholdPercent) { this.thresholdPercent = thresholdPercent; }
    public void setDurationSeconds(int durationSeconds) { this.durationSeconds = durationSeconds; }
    public void setEnabled(boolean enabled) { this.enabled = enabled; }
}
