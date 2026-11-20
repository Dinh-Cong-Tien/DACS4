package vn.edu.vku.labmaster.entity;

import jakarta.persistence.*;
import java.time.LocalDateTime;

@Entity
@Table(name = "audit_logs")
public class AuditLog {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "user_id")
    private Integer userId;

    @Column(name = "target_computer_id")
    private Integer targetComputerId;

    @Column(nullable = false, length = 50)
    private String action;

    @Column(columnDefinition = "TEXT")
    private String details;

    @Column(name = "created_at")
    private LocalDateTime createdAt;

    protected AuditLog() {}

    public AuditLog(Integer userId, Integer targetComputerId, String action, String details) {
        this.userId = userId;
        this.targetComputerId = targetComputerId;
        this.action = action;
        this.details = details;
    }

    @PrePersist
    void prePersist() { if (createdAt == null) createdAt = LocalDateTime.now(); }

    public Long getId() { return id; }
    public Integer getUserId() { return userId; }
    public Integer getTargetComputerId() { return targetComputerId; }
    public String getAction() { return action; }
    public String getDetails() { return details; }
    public LocalDateTime getCreatedAt() { return createdAt; }
}
