package vn.edu.vku.labmaster.entity;

import jakarta.persistence.*;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import java.time.LocalDateTime;

/**
 * Trạng thái nhận đề / nộp bài của 1 máy cho 1 bài tập (v1.10 – bảng workspace_submissions), khóa
 * (workspace_id, computer_id). late_seconds = submitted_at − deadline_at (âm = sớm). Nộp lại ghi đè cùng dòng.
 */
@Entity
@Table(name = "workspace_submissions")
public class WorkspaceSubmission {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Integer id;

    @Column(name = "workspace_id", nullable = false)
    private Integer workspaceId;

    @Column(name = "computer_id", nullable = false)
    private Integer computerId;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 16)
    private WorkspaceSubmissionState state = WorkspaceSubmissionState.SENT;

    @Column(length = 200)
    private String detail;

    @Column(name = "student_code", length = 20)
    private String studentCode;

    @Column(name = "student_name", length = 100)
    private String studentName;

    @Column(name = "downloaded_at")
    private LocalDateTime downloadedAt;

    @Column(name = "submitted_at")
    private LocalDateTime submittedAt;

    @Column(name = "late_seconds")
    private Integer lateSeconds;

    @Column(name = "file_size")
    private Long fileSize;

    @Column(name = "file_count")
    private Integer fileCount;

    @JdbcTypeCode(SqlTypes.CHAR)
    @Column(name = "file_sha256", length = 64)
    private String fileSha256;

    @Column(name = "updated_at", nullable = false)
    private LocalDateTime updatedAt;

    protected WorkspaceSubmission() {}

    public WorkspaceSubmission(Integer workspaceId, Integer computerId) {
        this.workspaceId = workspaceId;
        this.computerId = computerId;
    }

    @PrePersist
    @PreUpdate
    void touch() { updatedAt = LocalDateTime.now(); }

    public Integer getId() { return id; }
    public Integer getWorkspaceId() { return workspaceId; }
    public Integer getComputerId() { return computerId; }
    public WorkspaceSubmissionState getState() { return state; }
    public void setState(WorkspaceSubmissionState state) { this.state = state; }
    public String getDetail() { return detail; }
    public void setDetail(String detail) { this.detail = detail; }
    public String getStudentCode() { return studentCode; }
    public void setStudentCode(String studentCode) { this.studentCode = studentCode; }
    public String getStudentName() { return studentName; }
    public void setStudentName(String studentName) { this.studentName = studentName; }
    public LocalDateTime getDownloadedAt() { return downloadedAt; }
    public void setDownloadedAt(LocalDateTime downloadedAt) { this.downloadedAt = downloadedAt; }
    public LocalDateTime getSubmittedAt() { return submittedAt; }
    public void setSubmittedAt(LocalDateTime submittedAt) { this.submittedAt = submittedAt; }
    public Integer getLateSeconds() { return lateSeconds; }
    public void setLateSeconds(Integer lateSeconds) { this.lateSeconds = lateSeconds; }
    public Long getFileSize() { return fileSize; }
    public void setFileSize(Long fileSize) { this.fileSize = fileSize; }
    public Integer getFileCount() { return fileCount; }
    public void setFileCount(Integer fileCount) { this.fileCount = fileCount; }
    public String getFileSha256() { return fileSha256; }
    public void setFileSha256(String fileSha256) { this.fileSha256 = fileSha256; }
    public LocalDateTime getUpdatedAt() { return updatedAt; }
}
