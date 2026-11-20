package vn.edu.vku.labmaster.entity;

import jakarta.persistence.*;

import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;

/** Ứng dụng bị chặn (v1.6 – bảng app_block_events, từ gói APP_BLOCKED 0x0061). */
@Entity
@Table(name = "app_block_events")
public class AppBlockEvent {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "computer_id", nullable = false)
    private Integer computerId;

    @Column(name = "room_id")
    private Integer roomId;

    @Column(name = "process_name", nullable = false, length = 64)
    private String processName;

    @Column(name = "window_title", length = 200)
    private String windowTitle;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 10)
    private AppBlockAction action;

    @Column(length = 200)
    private String error;

    @Column(name = "created_at", nullable = false)
    private LocalDateTime createdAt;

    protected AppBlockEvent() {}

    public AppBlockEvent(Integer computerId, Integer roomId, String processName, String windowTitle,
                         AppBlockAction action, String error) {
        this.computerId = computerId;
        this.roomId = roomId;
        this.processName = processName;
        this.windowTitle = windowTitle;
        this.action = action;
        this.error = error;
    }

    @PrePersist
    void prePersist() { if (createdAt == null) createdAt = LocalDateTime.now().truncatedTo(ChronoUnit.MICROS); }

    public Long getId() { return id; }
    public Integer getComputerId() { return computerId; }
    public Integer getRoomId() { return roomId; }
    public String getProcessName() { return processName; }
    public String getWindowTitle() { return windowTitle; }
    public AppBlockAction getAction() { return action; }
    public String getError() { return error; }
    public LocalDateTime getCreatedAt() { return createdAt; }
}
