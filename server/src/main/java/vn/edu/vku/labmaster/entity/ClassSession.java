package vn.edu.vku.labmaster.entity;

import jakarta.persistence.*;

import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;

/** Buổi học (v1.6 – bảng class_sessions). Mỗi phòng tối đa 1 buổi đang mở (ended_at null). */
@Entity
@Table(name = "class_sessions")
public class ClassSession {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Integer id;

    @Column(name = "room_id", nullable = false)
    private Integer roomId;

    @Column(nullable = false, length = 150)
    private String title;

    @Column(name = "started_by")
    private Integer startedBy;

    @Column(name = "started_at", nullable = false)
    private LocalDateTime startedAt;

    @Column(name = "ended_by")
    private Integer endedBy;

    @Column(name = "ended_at")
    private LocalDateTime endedAt;

    protected ClassSession() {}

    public ClassSession(Integer roomId, String title, Integer startedBy, LocalDateTime startedAt) {
        this.roomId = roomId;
        this.title = title;
        this.startedBy = startedBy;
        this.startedAt = startedAt;
    }

    @PrePersist
    void prePersist() { if (startedAt == null) startedAt = LocalDateTime.now().truncatedTo(ChronoUnit.MICROS); }

    public Integer getId() { return id; }
    public void setId(Integer id) { this.id = id; }
    public Integer getRoomId() { return roomId; }
    public String getTitle() { return title; }
    public Integer getStartedBy() { return startedBy; }
    public LocalDateTime getStartedAt() { return startedAt; }
    public Integer getEndedBy() { return endedBy; }
    public LocalDateTime getEndedAt() { return endedAt; }
    public void end(Integer userId, LocalDateTime at) {
        this.endedBy = userId;
        this.endedAt = at;
    }
    public boolean isActive() { return endedAt == null; }
}
