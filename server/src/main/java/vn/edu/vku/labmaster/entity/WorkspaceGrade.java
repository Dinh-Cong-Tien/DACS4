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
 * v1.16 – kết quả máy chấm + điểm sửa tay của 1 bài nộp (bảng workspace_grades), khóa (workspace_id, computer_id).
 * Mọi chỗ ghi đi qua {@code GradingService} trong khóa theo (bài tập, máy) → không mất cập nhật giữa máy chấm và
 * giảng viên sửa điểm.
 */
@Entity
@Table(name = "workspace_grades")
@IdClass(WorkspaceGrade.Key.class)
public class WorkspaceGrade {

    public static class Key implements Serializable {
        private Integer workspaceId;
        private Integer computerId;

        public Key() {}

        public Key(Integer workspaceId, Integer computerId) {
            this.workspaceId = workspaceId;
            this.computerId = computerId;
        }

        @Override
        public boolean equals(Object o) {
            return o instanceof Key k && Objects.equals(workspaceId, k.workspaceId) && Objects.equals(computerId, k.computerId);
        }

        @Override
        public int hashCode() { return Objects.hash(workspaceId, computerId); }
    }

    @Id
    @Column(name = "workspace_id", nullable = false)
    private Integer workspaceId;

    @Id
    @Column(name = "computer_id", nullable = false)
    private Integer computerId;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 16)
    private GradeStatus status;

    @Column(precision = 6, scale = 2)
    private BigDecimal score;

    @Column(name = "max_score", precision = 6, scale = 2)
    private BigDecimal maxScore;

    private Integer passed;

    private Integer total;

    @Column(name = "compile_output", columnDefinition = "TEXT")
    private String compileOutput;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(columnDefinition = "jsonb")
    private JsonNode results;

    @Column(name = "main_class", length = 200)
    private String mainClass;

    @Column(name = "submission_hash", length = 64)
    private String submissionHash;

    @Column(name = "graded_at")
    private LocalDateTime gradedAt;

    @Column(name = "override_score", precision = 6, scale = 2)
    private BigDecimal overrideScore;

    @Column(name = "override_note", length = 500)
    private String overrideNote;

    @Column(name = "override_by")
    private Integer overrideBy;

    @Column(name = "override_at")
    private LocalDateTime overrideAt;

    protected WorkspaceGrade() {}

    public WorkspaceGrade(Integer workspaceId, Integer computerId) {
        this.workspaceId = workspaceId;
        this.computerId = computerId;
    }

    /** Điểm cuối = điểm sửa tay nếu có, ngược lại điểm máy chấm. */
    public BigDecimal finalScore() {
        return overrideScore != null ? overrideScore : score;
    }

    public Integer getWorkspaceId() { return workspaceId; }
    public Integer getComputerId() { return computerId; }
    public GradeStatus getStatus() { return status; }
    public void setStatus(GradeStatus status) { this.status = status; }
    public BigDecimal getScore() { return score; }
    public void setScore(BigDecimal score) { this.score = score; }
    public BigDecimal getMaxScore() { return maxScore; }
    public void setMaxScore(BigDecimal maxScore) { this.maxScore = maxScore; }
    public Integer getPassed() { return passed; }
    public void setPassed(Integer passed) { this.passed = passed; }
    public Integer getTotal() { return total; }
    public void setTotal(Integer total) { this.total = total; }
    public String getCompileOutput() { return compileOutput; }
    public void setCompileOutput(String compileOutput) { this.compileOutput = compileOutput; }
    public JsonNode getResults() { return results; }
    public void setResults(JsonNode results) { this.results = results; }
    public String getMainClass() { return mainClass; }
    public void setMainClass(String mainClass) { this.mainClass = mainClass; }
    public String getSubmissionHash() { return submissionHash; }
    public void setSubmissionHash(String submissionHash) { this.submissionHash = submissionHash; }
    public LocalDateTime getGradedAt() { return gradedAt; }
    public void setGradedAt(LocalDateTime gradedAt) { this.gradedAt = gradedAt; }
    public BigDecimal getOverrideScore() { return overrideScore; }
    public void setOverrideScore(BigDecimal overrideScore) { this.overrideScore = overrideScore; }
    public String getOverrideNote() { return overrideNote; }
    public void setOverrideNote(String overrideNote) { this.overrideNote = overrideNote; }
    public Integer getOverrideBy() { return overrideBy; }
    public void setOverrideBy(Integer overrideBy) { this.overrideBy = overrideBy; }
    public LocalDateTime getOverrideAt() { return overrideAt; }
    public void setOverrideAt(LocalDateTime overrideAt) { this.overrideAt = overrideAt; }
}
