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
                              long submissionCount) {}

    /** Kèm đáp án – chỉ dành cho giáo viên trên Admin App. */
    public record ExamDetail(Integer id, Integer roomId, String title, Integer durationMinutes, ExamStatus status,
                             LocalDateTime createdAt, LocalDateTime startedAt, LocalDateTime endedAt,
                             long submissionCount, JsonNode examData) {}

    public record StartResult(int dispatched, List<Integer> skippedOffline) {}

    public record SubmissionDto(Integer computerId, String computerName, String studentCode, String studentName,
                                Integer correctCount, Integer totalQuestions, BigDecimal score, boolean autoSubmitted,
                                LocalDateTime submittedAt) {}

    public record ViolationDto(Integer computerId, String computerName, ViolationType violationType, String details,
                               LocalDateTime detectedAt) {}

    public record NotSubmitted(Integer computerId, String computerName) {}

    public record ExamResults(Integer examId, String title, ExamStatus status, List<SubmissionDto> submissions,
                              List<ViolationDto> violations, List<NotSubmitted> notSubmitted) {}
}
