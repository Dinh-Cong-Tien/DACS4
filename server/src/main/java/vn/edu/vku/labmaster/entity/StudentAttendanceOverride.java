package vn.edu.vku.labmaster.entity;

import jakarta.persistence.*;

import java.io.Serializable;
import java.time.LocalDateTime;
import java.util.Objects;

/**
 * Sửa tay chuyên cần theo người (v1.13 – bảng student_attendance_overrides, docs/02 bảng 28): ghi đè trạng thái tự động
 * của 1 người trong danh sách lớp ở 1 buổi có lớp. Khác {@link AttendanceOverride} (theo máy + tài khoản Windows).
 * PK ghép (session_id, student_code); mã lưu chữ hoa như danh sách lớp.
 */
@Entity
@Table(name = "student_attendance_overrides")
@IdClass(StudentAttendanceOverride.Key.class)
public class StudentAttendanceOverride {

    @Id
    @Column(name = "session_id", nullable = false)
    private Integer sessionId;

    @Id
    @Column(name = "student_code", nullable = false, length = 20)
    private String studentCode;

    /** PRESENT | LATE | ABSENT | EXCUSED (CHECK trong DB). */
    @Column(nullable = false, length = 10)
    private String status;

    @Column(length = 200)
    private String note;

    @Column(name = "updated_by")
    private Integer updatedBy;

    @Column(name = "updated_at", nullable = false)
    private LocalDateTime updatedAt;

    protected StudentAttendanceOverride() {}

    public StudentAttendanceOverride(Integer sessionId, String studentCode) {
        this.sessionId = sessionId;
        this.studentCode = studentCode;
    }

    @PrePersist
    void prePersist() { if (updatedAt == null) updatedAt = LocalDateTime.now(); }

    public Integer getSessionId() { return sessionId; }
    public String getStudentCode() { return studentCode; }
    public String getStatus() { return status; }
    public void setStatus(String status) { this.status = status; }
    public String getNote() { return note; }
    public void setNote(String note) { this.note = note; }
    public Integer getUpdatedBy() { return updatedBy; }
    public void setUpdatedBy(Integer updatedBy) { this.updatedBy = updatedBy; }
    public LocalDateTime getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(LocalDateTime updatedAt) { this.updatedAt = updatedAt; }

    /** Khóa ghép cho @IdClass. */
    public static class Key implements Serializable {
        private Integer sessionId;
        private String studentCode;

        public Key() {}

        public Key(Integer sessionId, String studentCode) {
            this.sessionId = sessionId;
            this.studentCode = studentCode;
        }

        @Override
        public boolean equals(Object o) {
            return o instanceof Key k && Objects.equals(sessionId, k.sessionId) && Objects.equals(studentCode, k.studentCode);
        }

        @Override
        public int hashCode() {
            return Objects.hash(sessionId, studentCode);
        }
    }
}
