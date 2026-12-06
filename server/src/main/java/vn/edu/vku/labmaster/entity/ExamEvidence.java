package vn.edu.vku.labmaster.entity;

import jakarta.persistence.*;
import java.time.LocalDateTime;

/** v1.15 – ảnh bằng chứng (file JPEG trên đĩa: labmaster.evidence.dir/&lt;examId&gt;/&lt;id&gt;.jpg). */
@Entity
@Table(name = "exam_evidence")
public class ExamEvidence {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "exam_id", nullable = false)
    private Integer examId;

    @Column(name = "computer_id", nullable = false)
    private Integer computerId;

    @Column(name = "violation_id")
    private Long violationId;

    @Column(name = "event_id", length = 40)
    private String eventId;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 10)
    private EvidenceKind kind;

    @Column(name = "violation_type", length = 50)
    private String violationType;

    @Column(name = "file_name", nullable = false, length = 120)
    private String fileName;

    @Column(name = "size_bytes", nullable = false)
    private Integer sizeBytes;

    @Column(name = "foreground_process", length = 120)
    private String foregroundProcess;

    @Column(name = "foreground_title", length = 200)
    private String foregroundTitle;

    @Column
    private Integer screens;

    @Column(name = "requested_by")
    private Integer requestedBy;

    @Column(name = "captured_at")
    private LocalDateTime capturedAt;

    @Column(name = "received_at", nullable = false)
    private LocalDateTime receivedAt;

    public ExamEvidence() {}

    @PrePersist
    void prePersist() { if (receivedAt == null) receivedAt = LocalDateTime.now(); }

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }
    public Integer getExamId() { return examId; }
    public void setExamId(Integer examId) { this.examId = examId; }
    public Integer getComputerId() { return computerId; }
    public void setComputerId(Integer computerId) { this.computerId = computerId; }
    public Long getViolationId() { return violationId; }
    public void setViolationId(Long violationId) { this.violationId = violationId; }
    public String getEventId() { return eventId; }
    public void setEventId(String eventId) { this.eventId = eventId; }
    public EvidenceKind getKind() { return kind; }
    public void setKind(EvidenceKind kind) { this.kind = kind; }
    public String getViolationType() { return violationType; }
    public void setViolationType(String violationType) { this.violationType = violationType; }
    public String getFileName() { return fileName; }
    public void setFileName(String fileName) { this.fileName = fileName; }
    public Integer getSizeBytes() { return sizeBytes; }
    public void setSizeBytes(Integer sizeBytes) { this.sizeBytes = sizeBytes; }
    public String getForegroundProcess() { return foregroundProcess; }
    public void setForegroundProcess(String foregroundProcess) { this.foregroundProcess = foregroundProcess; }
    public String getForegroundTitle() { return foregroundTitle; }
    public void setForegroundTitle(String foregroundTitle) { this.foregroundTitle = foregroundTitle; }
    public Integer getScreens() { return screens; }
    public void setScreens(Integer screens) { this.screens = screens; }
    public Integer getRequestedBy() { return requestedBy; }
    public void setRequestedBy(Integer requestedBy) { this.requestedBy = requestedBy; }
    public LocalDateTime getCapturedAt() { return capturedAt; }
    public void setCapturedAt(LocalDateTime capturedAt) { this.capturedAt = capturedAt; }
    public LocalDateTime getReceivedAt() { return receivedAt; }
    public void setReceivedAt(LocalDateTime receivedAt) { this.receivedAt = receivedAt; }
}
