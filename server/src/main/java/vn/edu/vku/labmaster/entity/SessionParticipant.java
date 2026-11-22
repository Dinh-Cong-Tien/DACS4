package vn.edu.vku.labmaster.entity;

import jakarta.persistence.*;

import java.time.LocalDateTime;

/**
 * Người vào buổi (v1.8 – bảng session_participants), khóa (session_id, student_code). status ∈ PENDING / ADMITTED /
 * REJECTED. left_at == null = đang ở máy computer_id. in_roster = mã có trong danh sách lớp của buổi; verified = đã xác
 * thực bằng PIN. Không quan hệ JPA, chỉ cột id.
 */
@Entity
@Table(name = "session_participants")
public class SessionParticipant {
    public static final String PENDING = "PENDING";
    public static final String ADMITTED = "ADMITTED";
    public static final String REJECTED = "REJECTED";

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Integer id;

    @Column(name = "session_id", nullable = false)
    private Integer sessionId;

    @Column(name = "student_code", nullable = false, length = 20)
    private String studentCode;

    @Column(name = "full_name", nullable = false, length = 100)
    private String fullName;

    @Column(name = "student_id")
    private Integer studentId;

    @Column(name = "computer_id")
    private Integer computerId;

    @Column(nullable = false, length = 10)
    private String status;

    @Column(name = "in_roster", nullable = false)
    private boolean inRoster;

    @Column(nullable = false)
    private boolean verified;

    @Column(name = "joined_at", nullable = false)
    private LocalDateTime joinedAt;

    @Column(name = "admitted_at")
    private LocalDateTime admittedAt;

    @Column(name = "decided_by")
    private Integer decidedBy;

    @Column(name = "left_at")
    private LocalDateTime leftAt;

    protected SessionParticipant() {}

    public SessionParticipant(Integer sessionId, String studentCode, String fullName, String status, LocalDateTime joinedAt) {
        this.sessionId = sessionId;
        this.studentCode = studentCode;
        this.fullName = fullName;
        this.status = status;
        this.joinedAt = joinedAt;
    }

    public Integer getId() { return id; }
    public Integer getSessionId() { return sessionId; }
    public String getStudentCode() { return studentCode; }
    public String getFullName() { return fullName; }
    public void setFullName(String fullName) { this.fullName = fullName; }
    public Integer getStudentId() { return studentId; }
    public void setStudentId(Integer studentId) { this.studentId = studentId; }
    public Integer getComputerId() { return computerId; }
    public void setComputerId(Integer computerId) { this.computerId = computerId; }
    public String getStatus() { return status; }
    public void setStatus(String status) { this.status = status; }
    public boolean isInRoster() { return inRoster; }
    public void setInRoster(boolean inRoster) { this.inRoster = inRoster; }
    public boolean isVerified() { return verified; }
    public void setVerified(boolean verified) { this.verified = verified; }
    public LocalDateTime getJoinedAt() { return joinedAt; }
    public LocalDateTime getAdmittedAt() { return admittedAt; }
    public void setAdmittedAt(LocalDateTime admittedAt) { this.admittedAt = admittedAt; }
    public Integer getDecidedBy() { return decidedBy; }
    public void setDecidedBy(Integer decidedBy) { this.decidedBy = decidedBy; }
    public LocalDateTime getLeftAt() { return leftAt; }
    public void setLeftAt(LocalDateTime leftAt) { this.leftAt = leftAt; }
    public boolean isAtMachine() { return leftAt == null && computerId != null; }
}
