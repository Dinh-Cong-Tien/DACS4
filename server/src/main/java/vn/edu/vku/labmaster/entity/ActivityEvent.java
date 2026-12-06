package vn.edu.vku.labmaster.entity;

import jakarta.persistence.*;

import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;

/**
 * Sự kiện dòng thời gian của 1 máy (v1.12 – bảng activity_events, docs/02). Giữ 30 ngày.
 * Cột {@code at} ánh xạ vào trường {@code occurredAt} (tránh từ khóa trong HQL).
 */
@Entity
@Table(name = "activity_events")
public class ActivityEvent {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "computer_id", nullable = false)
    private Integer computerId;

    @Column(name = "room_id")
    private Integer roomId;

    @Column(name = "session_id")
    private Integer sessionId;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 16)
    private ActivityType type;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 5)
    private ActivitySeverity severity;

    @Column(length = 300)
    private String detail;

    @Column(name = "at", nullable = false)
    private LocalDateTime occurredAt;

    protected ActivityEvent() {}

    public ActivityEvent(Integer computerId, Integer roomId, Integer sessionId, ActivityType type,
                         ActivitySeverity severity, String detail, LocalDateTime occurredAt) {
        this.computerId = computerId;
        this.roomId = roomId;
        this.sessionId = sessionId;
        this.type = type;
        this.severity = severity == null ? ActivitySeverity.INFO : severity;
        this.detail = detail;
        this.occurredAt = occurredAt;
    }

    @PrePersist
    void prePersist() { if (occurredAt == null) occurredAt = LocalDateTime.now().truncatedTo(ChronoUnit.MICROS); }

    public Long getId() { return id; }
    public Integer getComputerId() { return computerId; }
    public Integer getRoomId() { return roomId; }
    public Integer getSessionId() { return sessionId; }
    public ActivityType getType() { return type; }
    public ActivitySeverity getSeverity() { return severity; }
    public String getDetail() { return detail; }
    public LocalDateTime getOccurredAt() { return occurredAt; }
}
