package vn.edu.vku.labmaster.entity;

import jakarta.persistence.*;
import java.time.LocalDateTime;

@Entity
@Table(name = "exam_violations")
public class ExamViolation {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "exam_id", nullable = false)
    private Integer examId;

    @Column(name = "computer_id", nullable = false)
    private Integer computerId;

    @Enumerated(EnumType.STRING)
    @Column(name = "violation_type", nullable = false, length = 50)
    private ViolationType violationType;

    @Column(columnDefinition = "TEXT")
    private String details;

    @Column(name = "detected_at")
    private LocalDateTime detectedAt;

    /** v1.15 – Agent sinh, nối với ảnh bằng chứng (exam_evidence.event_id). */
    @Column(name = "event_id", length = 40)
    private String eventId;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 8)
    private ViolationSeverity severity = ViolationSeverity.WARN;

    @Enumerated(EnumType.STRING)
    @Column(name = "review_status", nullable = false, length = 12)
    private ReviewStatus reviewStatus = ReviewStatus.PENDING;

    @Column(name = "reviewed_by")
    private Integer reviewedBy;

    @Column(name = "reviewed_at")
    private LocalDateTime reviewedAt;

    protected ExamViolation() {}

    public ExamViolation(Integer examId, Integer computerId, ViolationType type, String details) {
        this.examId = examId;
        this.computerId = computerId;
        this.violationType = type;
        this.details = details;
    }

    /** v1.15 – kèm eventId + mức (null → WARN). */
    public ExamViolation(Integer examId, Integer computerId, ViolationType type, String details, String eventId,
                         ViolationSeverity severity) {
        this(examId, computerId, type, details);
        this.eventId = eventId;
        this.severity = severity == null ? ViolationSeverity.WARN : severity;
    }

    @PrePersist
    void prePersist() { if (detectedAt == null) detectedAt = LocalDateTime.now(); }

    public Long getId() { return id; }
    public Integer getExamId() { return examId; }
    public Integer getComputerId() { return computerId; }
    public ViolationType getViolationType() { return violationType; }
    public String getDetails() { return details; }
    public LocalDateTime getDetectedAt() { return detectedAt; }
    public void setDetectedAt(LocalDateTime detectedAt) { this.detectedAt = detectedAt; }
    public void setId(Long id) { this.id = id; }
    public String getEventId() { return eventId; }
    public ViolationSeverity getSeverity() { return severity; }
    public ReviewStatus getReviewStatus() { return reviewStatus; }
    public void setReviewStatus(ReviewStatus reviewStatus) { this.reviewStatus = reviewStatus; }
    public Integer getReviewedBy() { return reviewedBy; }
    public void setReviewedBy(Integer reviewedBy) { this.reviewedBy = reviewedBy; }
    public LocalDateTime getReviewedAt() { return reviewedAt; }
    public void setReviewedAt(LocalDateTime reviewedAt) { this.reviewedAt = reviewedAt; }
}
