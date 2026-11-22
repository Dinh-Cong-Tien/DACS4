package vn.edu.vku.labmaster.entity;

import jakarta.persistence.*;

import java.time.LocalDateTime;

/**
 * Sửa tay điểm danh (v1.7 – bảng attendance_overrides): người quản lý đổi trạng thái 1 dòng báo cáo, vd. "Vắng" → "Vắng có
 * phép" khi người dùng đã xin nghỉ. Khóa = (buổi, máy, tài khoản Windows) giống dòng báo cáo; dòng "Vắng" dùng {@code ""}.
 */
@Entity
@Table(name = "attendance_overrides")
public class AttendanceOverride {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Integer id;

    @Column(name = "session_id", nullable = false)
    private Integer sessionId;

    @Column(name = "computer_id", nullable = false)
    private Integer computerId;

    @Column(name = "windows_user", nullable = false, length = 100)
    private String windowsUser = "";

    @Column(nullable = false, length = 10)
    private String status;

    @Column(length = 200)
    private String note;

    @Column(name = "updated_by")
    private Integer updatedBy;

    @Column(name = "updated_at", nullable = false)
    private LocalDateTime updatedAt;

    protected AttendanceOverride() {}

    public AttendanceOverride(Integer sessionId, Integer computerId, String windowsUser) {
        this.sessionId = sessionId;
        this.computerId = computerId;
        this.windowsUser = windowsUser == null ? "" : windowsUser;
    }

    public Integer getId() { return id; }
    public Integer getSessionId() { return sessionId; }
    public Integer getComputerId() { return computerId; }
    public String getWindowsUser() { return windowsUser; }
    public String getStatus() { return status; }
    public void setStatus(String status) { this.status = status; }
    public String getNote() { return note; }
    public void setNote(String note) { this.note = note; }
    public Integer getUpdatedBy() { return updatedBy; }
    public void setUpdatedBy(Integer updatedBy) { this.updatedBy = updatedBy; }
    public LocalDateTime getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(LocalDateTime updatedAt) { this.updatedAt = updatedAt; }
}
