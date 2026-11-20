package vn.edu.vku.labmaster.entity;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.persistence.*;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;
import java.math.BigDecimal;
import java.time.LocalDateTime;

@Entity
@Table(name = "exam_submissions")
public class ExamSubmission {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "exam_id", nullable = false)
    private Integer examId;

    @Column(name = "computer_id", nullable = false)
    private Integer computerId;

    @Column(name = "student_code", nullable = false, length = 20)
    private String studentCode;

    @Column(name = "student_name", nullable = false, length = 100)
    private String studentName;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "answers_payload", columnDefinition = "jsonb")
    private JsonNode answersPayload;

    @Column(name = "correct_count")
    private Integer correctCount;

    @Column(name = "total_questions")
    private Integer totalQuestions;

    @Column(precision = 4, scale = 2)
    private BigDecimal score;

    @Column(name = "auto_submitted", nullable = false)
    private boolean autoSubmitted;

    @Column(name = "submitted_at")
    private LocalDateTime submittedAt;

    @PrePersist
    void prePersist() { if (submittedAt == null) submittedAt = LocalDateTime.now(); }

    public Long getId() { return id; }
    public Integer getExamId() { return examId; }
    public void setExamId(Integer examId) { this.examId = examId; }
    public Integer getComputerId() { return computerId; }
    public void setComputerId(Integer computerId) { this.computerId = computerId; }
    public String getStudentCode() { return studentCode; }
    public void setStudentCode(String studentCode) { this.studentCode = studentCode; }
    public String getStudentName() { return studentName; }
    public void setStudentName(String studentName) { this.studentName = studentName; }
    public JsonNode getAnswersPayload() { return answersPayload; }
    public void setAnswersPayload(JsonNode answersPayload) { this.answersPayload = answersPayload; }
    public Integer getCorrectCount() { return correctCount; }
    public void setCorrectCount(Integer correctCount) { this.correctCount = correctCount; }
    public Integer getTotalQuestions() { return totalQuestions; }
    public void setTotalQuestions(Integer totalQuestions) { this.totalQuestions = totalQuestions; }
    public BigDecimal getScore() { return score; }
    public void setScore(BigDecimal score) { this.score = score; }
    public boolean isAutoSubmitted() { return autoSubmitted; }
    public void setAutoSubmitted(boolean autoSubmitted) { this.autoSubmitted = autoSubmitted; }
    public LocalDateTime getSubmittedAt() { return submittedAt; }
}
