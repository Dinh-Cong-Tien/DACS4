package vn.edu.vku.labmaster.entity;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.persistence.*;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import java.io.Serializable;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.Objects;

/**
 * v1.16 – 1 cặp bài giống nhau của bài tập (bảng workspace_similarity), luôn {@code computerA < computerB}.
 * Mức chỉ là gợi ý "cần xem" – quyết định thuộc về giảng viên ({@code review_*}, ADR-019).
 */
@Entity
@Table(name = "workspace_similarity")
@IdClass(WorkspaceSimilarity.Key.class)
public class WorkspaceSimilarity {

    public static class Key implements Serializable {
        private Integer workspaceId;
        private Integer computerA;
        private Integer computerB;

        public Key() {}

        public Key(Integer workspaceId, Integer computerA, Integer computerB) {
            this.workspaceId = workspaceId;
            this.computerA = computerA;
            this.computerB = computerB;
        }

        @Override
        public boolean equals(Object o) {
            return o instanceof Key k && Objects.equals(workspaceId, k.workspaceId)
                    && Objects.equals(computerA, k.computerA) && Objects.equals(computerB, k.computerB);
        }

        @Override
        public int hashCode() { return Objects.hash(workspaceId, computerA, computerB); }
    }

    @Id
    @Column(name = "workspace_id", nullable = false)
    private Integer workspaceId;

    @Id
    @Column(name = "computer_a", nullable = false)
    private Integer computerA;

    @Id
    @Column(name = "computer_b", nullable = false)
    private Integer computerB;

    @Column(nullable = false, precision = 4, scale = 3)
    private BigDecimal structural;

    @Column(nullable = false, precision = 4, scale = 3)
    private BigDecimal verbatim;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 8)
    private SimilarityLevel level;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(columnDefinition = "jsonb", nullable = false)
    private JsonNode reasons;

    @Enumerated(EnumType.STRING)
    @Column(name = "review_status", nullable = false, length = 12)
    private SimilarityReview reviewStatus = SimilarityReview.PENDING;

    @Column(name = "review_note", length = 500)
    private String reviewNote;

    @Column(name = "reviewed_by")
    private Integer reviewedBy;

    @Column(name = "reviewed_at")
    private LocalDateTime reviewedAt;

    @Column(name = "computed_at", nullable = false)
    private LocalDateTime computedAt;

    protected WorkspaceSimilarity() {}

    public WorkspaceSimilarity(Integer workspaceId, Integer computerA, Integer computerB) {
        this.workspaceId = workspaceId;
        this.computerA = computerA;
        this.computerB = computerB;
    }

    public Integer getWorkspaceId() { return workspaceId; }
    public Integer getComputerA() { return computerA; }
    public Integer getComputerB() { return computerB; }
    public BigDecimal getStructural() { return structural; }
    public void setStructural(BigDecimal structural) { this.structural = structural; }
    public BigDecimal getVerbatim() { return verbatim; }
    public void setVerbatim(BigDecimal verbatim) { this.verbatim = verbatim; }
    public SimilarityLevel getLevel() { return level; }
    public void setLevel(SimilarityLevel level) { this.level = level; }
    public JsonNode getReasons() { return reasons; }
    public void setReasons(JsonNode reasons) { this.reasons = reasons; }
    public SimilarityReview getReviewStatus() { return reviewStatus; }
    public void setReviewStatus(SimilarityReview reviewStatus) { this.reviewStatus = reviewStatus; }
    public String getReviewNote() { return reviewNote; }
    public void setReviewNote(String reviewNote) { this.reviewNote = reviewNote; }
    public Integer getReviewedBy() { return reviewedBy; }
    public void setReviewedBy(Integer reviewedBy) { this.reviewedBy = reviewedBy; }
    public LocalDateTime getReviewedAt() { return reviewedAt; }
    public void setReviewedAt(LocalDateTime reviewedAt) { this.reviewedAt = reviewedAt; }
    public LocalDateTime getComputedAt() { return computedAt; }
    public void setComputedAt(LocalDateTime computedAt) { this.computedAt = computedAt; }
}
