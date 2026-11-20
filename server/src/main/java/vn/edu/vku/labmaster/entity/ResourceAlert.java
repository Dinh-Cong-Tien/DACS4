package vn.edu.vku.labmaster.entity;

import jakarta.persistence.*;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;

/** Cảnh báo CPU/RAM/Disk vượt ngưỡng (v1.3) – bảng resource_alerts. */
@Entity
@Table(name = "resource_alerts")
public class ResourceAlert {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "computer_id", nullable = false)
    private Integer computerId;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 10)
    private AlertMetric metric;

    @Column(name = "threshold_percent", nullable = false, precision = 5, scale = 2)
    private BigDecimal thresholdPercent;

    @Column(name = "peak_percent", nullable = false, precision = 5, scale = 2)
    private BigDecimal peakPercent;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 12)
    private AlertStatus status = AlertStatus.OPEN;

    @Column(name = "acknowledged_by")
    private Integer acknowledgedBy;

    @Column(name = "acknowledged_at")
    private LocalDateTime acknowledgedAt;

    @Column(name = "started_at", nullable = false)
    private LocalDateTime startedAt;

    @Column(name = "resolved_at")
    private LocalDateTime resolvedAt;

    protected ResourceAlert() {}

    public ResourceAlert(Integer computerId, AlertMetric metric, BigDecimal thresholdPercent, BigDecimal peakPercent) {
        this.computerId = computerId;
        this.metric = metric;
        this.thresholdPercent = thresholdPercent;
        this.peakPercent = peakPercent;
    }

    @PrePersist
    void prePersist() { // cắt về micro giây = độ chính xác của TIMESTAMP → payload STOMP trùng với REST
        if (startedAt == null) startedAt = LocalDateTime.now().truncatedTo(ChronoUnit.MICROS);
    }

    public Long getId() { return id; }
    public Integer getComputerId() { return computerId; }
    public AlertMetric getMetric() { return metric; }
    public BigDecimal getThresholdPercent() { return thresholdPercent; }
    public BigDecimal getPeakPercent() { return peakPercent; }
    public AlertStatus getStatus() { return status; }
    public Integer getAcknowledgedBy() { return acknowledgedBy; }
    public LocalDateTime getAcknowledgedAt() { return acknowledgedAt; }
    public LocalDateTime getStartedAt() { return startedAt; }
    public LocalDateTime getResolvedAt() { return resolvedAt; }
}
