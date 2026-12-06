package vn.edu.vku.labmaster.entity;

import jakarta.persistence.*;

import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;

/**
 * Giơ tay cần hỗ trợ (v1.11 – bảng hand_raises). {@code lowered_at} null = đang giơ; unique index phần
 * {@code uq_hand_open} → mỗi máy tối đa 1 lần giơ tay đang mở. Thứ tự hàng chờ = {@code raised_at} (rồi id).
 * {@code lowered_reason} ∈ SELF / TEACHER / SESSION_END / OFFLINE. Không quan hệ JPA, chỉ cột id.
 */
@Entity
@Table(name = "hand_raises")
public class HandRaise {
    public static final String SELF = "SELF";
    public static final String TEACHER = "TEACHER";
    public static final String SESSION_END = "SESSION_END";
    public static final String OFFLINE = "OFFLINE";

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "room_id", nullable = false)
    private Integer roomId;

    @Column(name = "computer_id", nullable = false)
    private Integer computerId;

    @Column(name = "session_id")
    private Integer sessionId;

    @Column(name = "student_code", length = 20)
    private String studentCode;

    @Column(name = "student_name", length = 100)
    private String studentName;

    @Column(length = 100)
    private String note;

    @Column(name = "raised_at", nullable = false)
    private LocalDateTime raisedAt;

    @Column(name = "lowered_at")
    private LocalDateTime loweredAt;

    @Column(name = "lowered_reason", length = 12)
    private String loweredReason;

    @Column(name = "lowered_by")
    private Integer loweredBy;

    protected HandRaise() {}

    public HandRaise(Integer roomId, Integer computerId, Integer sessionId, LocalDateTime raisedAt) {
        this.roomId = roomId;
        this.computerId = computerId;
        this.sessionId = sessionId;
        this.raisedAt = raisedAt;
    }

    @PrePersist
    void prePersist() {
        if (raisedAt == null) raisedAt = LocalDateTime.now().truncatedTo(ChronoUnit.MICROS);
    }

    /** Hạ tay (đã hạ rồi → giữ nguyên, idempotent). */
    public void lower(LocalDateTime at, String reason, Integer by) {
        if (loweredAt != null) return;
        this.loweredAt = at;
        this.loweredReason = reason;
        this.loweredBy = by;
    }

    public boolean isOpen() { return loweredAt == null; }
    public Long getId() { return id; }
    public Integer getRoomId() { return roomId; }
    public Integer getComputerId() { return computerId; }
    public Integer getSessionId() { return sessionId; }
    public String getStudentCode() { return studentCode; }
    public void setStudentCode(String studentCode) { this.studentCode = studentCode; }
    public String getStudentName() { return studentName; }
    public void setStudentName(String studentName) { this.studentName = studentName; }
    public String getNote() { return note; }
    public void setNote(String note) { this.note = note; }
    public LocalDateTime getRaisedAt() { return raisedAt; }
    public LocalDateTime getLoweredAt() { return loweredAt; }
    public String getLoweredReason() { return loweredReason; }
    public Integer getLoweredBy() { return loweredBy; }
}
