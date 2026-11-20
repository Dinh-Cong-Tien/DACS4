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

    protected ExamViolation() {}

    public ExamViolation(Integer examId, Integer computerId, ViolationType type, String details) {
        this.examId = examId;
        this.computerId = computerId;
        this.violationType = type;
        this.details = details;
    }

    @PrePersist
    void prePersist() { if (detectedAt == null) detectedAt = LocalDateTime.now(); }

    public Long getId() { return id; }
    public Integer getExamId() { return examId; }
    public Integer getComputerId() { return computerId; }
    public ViolationType getViolationType() { return violationType; }
    public String getDetails() { return details; }
    public LocalDateTime getDetectedAt() { return detectedAt; }
}
