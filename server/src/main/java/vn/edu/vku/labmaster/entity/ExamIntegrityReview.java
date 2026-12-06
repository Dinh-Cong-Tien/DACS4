package vn.edu.vku.labmaster.entity;

import jakarta.persistence.*;
import java.io.Serializable;
import java.time.LocalDateTime;
import java.util.Objects;

/** v1.15 – kết luận gian lận, 1 dòng / (ca thi, máy). Không có dòng = chưa kết luận. */
@Entity
@Table(name = "exam_integrity_reviews")
@IdClass(ExamIntegrityReview.Key.class)
public class ExamIntegrityReview {

    public static class Key implements Serializable {
        private Integer examId;
        private Integer computerId;

        public Key() {}

        public Key(Integer examId, Integer computerId) {
            this.examId = examId;
            this.computerId = computerId;
        }

        @Override
        public boolean equals(Object o) {
            return o instanceof Key k && Objects.equals(examId, k.examId) && Objects.equals(computerId, k.computerId);
        }

        @Override
        public int hashCode() { return Objects.hash(examId, computerId); }
    }

    @Id
    @Column(name = "exam_id", nullable = false)
    private Integer examId;

    @Id
    @Column(name = "computer_id", nullable = false)
    private Integer computerId;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 10)
    private IntegrityVerdict verdict;

    @Column(name = "void_score", nullable = false)
    private boolean voidScore;

    @Column(length = 500)
    private String note;

    @Column(name = "reviewed_by")
    private Integer reviewedBy;

    @Column(name = "reviewed_at", nullable = false)
    private LocalDateTime reviewedAt;

    public ExamIntegrityReview() {}

    public ExamIntegrityReview(Integer examId, Integer computerId) {
        this.examId = examId;
        this.computerId = computerId;
    }

    public Integer getExamId() { return examId; }
    public Integer getComputerId() { return computerId; }
    public IntegrityVerdict getVerdict() { return verdict; }
    public void setVerdict(IntegrityVerdict verdict) { this.verdict = verdict; }
    public boolean isVoidScore() { return voidScore; }
    public void setVoidScore(boolean voidScore) { this.voidScore = voidScore; }
    public String getNote() { return note; }
    public void setNote(String note) { this.note = note; }
    public Integer getReviewedBy() { return reviewedBy; }
    public void setReviewedBy(Integer reviewedBy) { this.reviewedBy = reviewedBy; }
    public LocalDateTime getReviewedAt() { return reviewedAt; }
    public void setReviewedAt(LocalDateTime reviewedAt) { this.reviewedAt = reviewedAt; }
}
