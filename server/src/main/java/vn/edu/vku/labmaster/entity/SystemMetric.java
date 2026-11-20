package vn.edu.vku.labmaster.entity;

import jakarta.persistence.*;
import java.math.BigDecimal;
import java.time.LocalDateTime;

@Entity
@Table(name = "system_metrics")
public class SystemMetric {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "computer_id", nullable = false)
    private Integer computerId;

    @Column(name = "cpu_percent", precision = 5, scale = 2)
    private BigDecimal cpuPercent;

    @Column(name = "ram_percent", precision = 5, scale = 2)
    private BigDecimal ramPercent;

    @Column(name = "disk_percent", precision = 5, scale = 2)
    private BigDecimal diskPercent;

    @Column(name = "recorded_at")
    private LocalDateTime recordedAt;

    protected SystemMetric() {}

    public SystemMetric(Integer computerId, BigDecimal cpu, BigDecimal ram, BigDecimal disk) {
        this.computerId = computerId;
        this.cpuPercent = cpu;
        this.ramPercent = ram;
        this.diskPercent = disk;
    }

    @PrePersist
    void prePersist() { if (recordedAt == null) recordedAt = LocalDateTime.now(); }

    public Long getId() { return id; }
}
