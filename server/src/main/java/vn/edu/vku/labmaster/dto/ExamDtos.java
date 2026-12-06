package vn.edu.vku.labmaster.dto;

import com.fasterxml.jackson.databind.JsonNode;
import vn.edu.vku.labmaster.entity.ExamStatus;
import vn.edu.vku.labmaster.entity.ViolationType;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;

/** DTO ca thi theo docs/03 Mục 4 (không trả Entity ra REST). */
public final class ExamDtos {

    private ExamDtos() {}

    public record CreateExamRequest(Integer roomId, String title, Integer durationMinutes, JsonNode examData) {}

    public record CreatedExam(Integer id, ExamStatus status) {}

    public record ExamSummary(Integer id, Integer roomId, String title, Integer durationMinutes, ExamStatus status,
                              LocalDateTime createdAt, LocalDateTime startedAt, LocalDateTime endedAt,
                              long submissionCount, String mode, Integer variantCount,
                              String createdByUsername) {}

    /** Kèm đáp án – chỉ dành cho giáo viên trên Admin App. */
    public record ExamDetail(Integer id, Integer roomId, String title, Integer durationMinutes, ExamStatus status,
                             LocalDateTime createdAt, LocalDateTime startedAt, LocalDateTime endedAt,
                             long submissionCount, JsonNode examData, String createdByUsername) {}

    public record StartResult(int dispatched, List<Integer> skippedOffline) {}

    /** v1.17: + variantCode (null nếu không phải chế độ MÃ ĐỀ). v1.15: + riskScore, riskLevel, verdict (null = chưa kết luận), voidScore, finalScore (docs/03 4.6, Mục 19). */
    public record SubmissionDto(Integer computerId, String computerName, String studentCode, String studentName,
                                Integer correctCount, Integer totalQuestions, BigDecimal score, boolean autoSubmitted,
                                LocalDateTime submittedAt, int riskScore, String riskLevel, String verdict,
                                boolean voidScore, BigDecimal finalScore, Integer variantCode) {}

    public record ViolationDto(Integer computerId, String computerName, ViolationType violationType, String details,
                               LocalDateTime detectedAt) {}

    public record NotSubmitted(Integer computerId, String computerName) {}

    public record ExamResults(Integer examId, String title, ExamStatus status, List<SubmissionDto> submissions,
                              List<ViolationDto> violations, List<NotSubmitted> notSubmitted) {}

    // ---------------------------------------------------------------- v1.9 phân tích sau thi (docs/03 Mục 4.7)

    public record HistogramBin(int from, int to, int count) {}

    public record TopAnswer(String text, int count) {}

    /** {@code correctAnswer}: chuỗi chữ cái gốc (câu chọn) hoặc mảng đáp án chấp nhận (câu điền). */
    /** v1.17: + topic, difficulty, bankId (null nếu câu không có). */
    public record QuestionStat(long id, String type, String question, double points, int attempts, int correct,
                               int blank, double correctRate, JsonNode correctAnswer,
                               java.util.Map<String, Integer> distribution, List<TopAnswer> topAnswers,
                               String topic, String difficulty, Integer bankId) {}

    public record AnswerCell(String value, boolean correct) {}

    public record AnalyticsRow(Integer computerId, String computerName, String studentCode, String studentName,
                               BigDecimal score, Long durationSeconds, java.util.Map<String, AnswerCell> answers) {}

    public record ExamAnalytics(Integer examId, int submissions, double maxPoints, BigDecimal avgScore,
                                BigDecimal medianScore, BigDecimal minScore, BigDecimal maxScore,
                                long avgDurationSeconds, List<HistogramBin> histogram, List<QuestionStat> questions,
                                List<AnalyticsRow> rows, List<VariantStat> byVariant, List<TopicStat> byTopic) {}

    // ---------------------------------------------------------------- v1.17 ngân hàng câu hỏi / mã đề (docs/03 Mục 21)

    public record VariantStat(int variantCode, int submissions, BigDecimal avgScore, BigDecimal minScore,
                              BigDecimal maxScore) {}

    public record TopicStat(String topic, int attempts, double correctRate) {}

    /** 21.8 – tạo ca thi từ ngân hàng. {@code difficulty} null = mọi độ khó; {@code points} null = giữ điểm từng câu. */
    public record MatrixRow(String topic, String difficulty, Integer count, Double points) {}

    public record FromBankRequest(Integer roomId, String title, Integer durationMinutes, List<MatrixRow> matrix,
                                  String mode, Integer variantCount) {}

    public record SectionInfo(String name, int pick, int poolSize) {}

    public record VariantAssignmentDto(Integer computerId, String computerName, int variantCode, Short seatRow,
                                       Short seatCol) {}

    public record LayoutSize(int rows, int cols) {}

    /** 21.10 – {@code planned = true}: ca chưa bắt đầu, {@code assignments} là dự kiến theo sơ đồ hiện tại. */
    public record ExamVariantsView(String mode, int count, boolean planned, List<SectionInfo> sections,
                                   List<VariantAssignmentDto> assignments, LayoutSize layout) {}

    /** 21.11 – {@code options} theo thứ tự hiển thị; {@code correctAnswer} = chữ cái HIỂN THỊ (câu điền: mảng). */
    public record PreviewQuestion(int displayIndex, long id, String type, String question, List<String> options,
                                  JsonNode correctAnswer, double points, String topic, String difficulty, String image) {}

    public record ExamPreview(Integer variantCode, Integer computerId, List<PreviewQuestion> questions) {}
}
