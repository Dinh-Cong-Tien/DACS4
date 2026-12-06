package vn.edu.vku.labmaster.entity;

import jakarta.persistence.*;

import java.time.LocalDateTime;

/**
 * Một đoạn liên tục dùng 1 ứng dụng ở phía trước (v1.12 – bảng app_usage, docs/02). Chỉ ghi đoạn ≥ 5 giây. Giữ 30 ngày.
 */
@Entity
@Table(name = "app_usage")
public class AppUsage {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "computer_id", nullable = false)
    private Integer computerId;

    @Column(name = "room_id")
    private Integer roomId;

    @Column(name = "session_id")
    private Integer sessionId;

    @Column(name = "process_name", nullable = false, length = 80)
    private String processName;

    @Column(name = "window_title", length = 200)
    private String windowTitle;

    @Column(name = "started_at", nullable = false)
    private LocalDateTime startedAt;

    @Column(name = "ended_at", nullable = false)
    private LocalDateTime endedAt;

    @Column(nullable = false)
    private Integer seconds;

    protected AppUsage() {}

    public AppUsage(Integer computerId, Integer roomId, Integer sessionId, String processName, String windowTitle,
                    LocalDateTime startedAt, LocalDateTime endedAt, int seconds) {
        this.computerId = computerId;
        this.roomId = roomId;
        this.sessionId = sessionId;
        this.processName = processName;
        this.windowTitle = windowTitle;
        this.startedAt = startedAt;
        this.endedAt = endedAt;
        this.seconds = Math.max(0, seconds);
    }

    public Long getId() { return id; }
    public Integer getComputerId() { return computerId; }
    public Integer getRoomId() { return roomId; }
    public Integer getSessionId() { return sessionId; }
    public String getProcessName() { return processName; }
    public String getWindowTitle() { return windowTitle; }
    public LocalDateTime getStartedAt() { return startedAt; }
    public LocalDateTime getEndedAt() { return endedAt; }
    public Integer getSeconds() { return seconds; }
}
