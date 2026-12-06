package vn.edu.vku.labmaster.dto;

import com.fasterxml.jackson.annotation.JsonUnwrapped;
import vn.edu.vku.labmaster.entity.ExamStatus;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

/** v1.15 – chống gian lận: điểm rủi ro + bằng chứng + xem xét (docs/03 Mục 19). */
public final class IntegrityDtos {

    private IntegrityDtos() {}

    /** 19.1 – 1 người (1 máy) trong ca thi. */
    public record IntegrityStudent(Integer computerId, String computerName, String studentCode, String studentName,
                                   boolean submitted, BigDecimal score, BigDecimal finalScore, int riskScore,
                                   String riskLevel, Map<String, Integer> counts, int pendingCount, int evidenceCount,
                                   LocalDateTime lastViolationAt, String verdict, boolean voidScore,
                                   String verdictNote, String reviewedBy, LocalDateTime reviewedAt) {}

    public record IntegritySummary(int high, int medium, int low, int none, int pendingReviews, int evidenceCount,
                                   int cheating) {}

    /** 19.1 {@code GET /exams/{id}/integrity}. */
    public record IntegrityOverview(Integer examId, ExamStatus examStatus, LocalDateTime startedAt,
                                    Map<String, Integer> weights, IntegritySummary summary,
                                    List<IntegrityStudent> students) {}

    public record BreakdownItem(String type, int count, double points) {}

    /** Ảnh bằng chứng (không kèm byte – tải qua 19.3). {@code requestedBy} = username (MANUAL), null với VIOLATION. */
    public record EvidenceDto(Long id, String kind, String violationType, LocalDateTime capturedAt,
                              LocalDateTime receivedAt, String foregroundProcess, String foregroundTitle,
                              Integer screens, Integer sizeBytes, String requestedBy) {}

    public record IntegrityEvent(Long id, String type, String severity, String details, LocalDateTime detectedAt,
                                 Long offsetSeconds, String reviewStatus, String reviewedBy, LocalDateTime reviewedAt,
                                 List<EvidenceDto> evidence) {}

    /** 19.2 – các trường của {@link IntegrityStudent} (trải phẳng) + phân tích, dòng thời gian, ảnh theo yêu cầu. */
    public record IntegrityDetail(@JsonUnwrapped IntegrityStudent student, List<BreakdownItem> breakdown,
                                  List<IntegrityEvent> events, List<EvidenceDto> manualEvidence) {}

    /** 19.4 body. */
    public record ReviewRequest(String status) {}

    /** 19.5 body – verdict null = xóa kết luận. */
    public record VerdictRequest(String verdict, Boolean voidScore, String note) {}

    /** 19.6 body – computerIds null / rỗng = mọi máy IN_EXAM của phòng. */
    public record CaptureRequest(List<Integer> computerIds) {}

    public record CaptureResult(List<Integer> dispatched, List<Integer> skippedOffline, List<Integer> skippedRateLimited) {}
}
