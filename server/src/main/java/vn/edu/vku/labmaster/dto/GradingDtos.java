package vn.edu.vku.labmaster.dto;

import com.fasterxml.jackson.databind.JsonNode;
import vn.edu.vku.labmaster.entity.GradeStatus;
import vn.edu.vku.labmaster.entity.SimilarityLevel;
import vn.edu.vku.labmaster.entity.SimilarityReview;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;

/** v1.16 – chấm tự động + phân tích độ giống (docs/03 Mục 20). */
public final class GradingDtos {

    private GradingDtos() {}

    // ------------------------------------------------------------------ 20.1 / 20.2 cấu hình

    /** config = cấu hình đã chuẩn hóa (null = không chấm). */
    public record GradingInfo(JsonNode config, boolean javaAvailable, String javaVersion) {}

    /** PUT /grading: {@code config} null = tắt; {@code regrade} = chấm lại mọi bài đã nộp. */
    public record GradingUpdate(JsonNode config, Boolean regrade) {}

    // ------------------------------------------------------------------ 20.3 chạy lời giải mẫu

    public record SolutionFile(String path, String content) {}

    public record RunSolutionRequest(List<SolutionFile> files, String code, JsonNode config) {}

    public record SolutionOutput(String name, String status, String actual, long timeMs, String stderr) {}

    public record RunSolutionResult(boolean compileOk, String compileOutput, String mainClass, List<SolutionOutput> outputs) {}

    // ------------------------------------------------------------------ 20.4 – 20.7 điểm

    /** Tóm tắt điểm trong 15.3 ({@code rows[].grade}). */
    public record GradeBrief(GradeStatus status, BigDecimal score, BigDecimal finalScore, BigDecimal maxScore,
                             Integer passed, Integer total) {}

    /** status = null khi bài đã nộp nhưng chưa có kết quả chấm. overrideBy = username. */
    public record GradeRow(Integer computerId, String computerName, String studentCode, String studentName,
                           GradeStatus status, BigDecimal score, BigDecimal finalScore, BigDecimal maxScore,
                           Integer passed, Integer total, LocalDateTime gradedAt, BigDecimal overrideScore,
                           String overrideNote, String overrideBy, LocalDateTime submittedAt) {}

    public record GradeSummary(int graded, int queued, int compileErrors, BigDecimal avgScore, int fullScore) {}

    public record GradesOverview(BigDecimal maxScore, GradeSummary summary, List<GradeRow> rows) {}

    /** Kết quả 1 test (chi tiết 20.5): input / expected lấy từ cấu hình hiện tại (cùng vị trí + cùng tên), không có → null. */
    public record TestResultDto(String name, String status, Integer points, Integer earned, Long timeMs, String input,
                                String expected, String actual, String stderr, boolean hidden) {}

    /** Các trường của {@link GradeRow} (trải phẳng) + chi tiết. */
    public record GradeDetail(Integer computerId, String computerName, String studentCode, String studentName,
                              GradeStatus status, BigDecimal score, BigDecimal finalScore, BigDecimal maxScore,
                              Integer passed, Integer total, LocalDateTime gradedAt, BigDecimal overrideScore,
                              String overrideNote, String overrideBy, LocalDateTime submittedAt,
                              String compileOutput, String mainClass, List<TestResultDto> results) {}

    public record RegradeRequest(List<Integer> computerIds) {}

    public record RegradeResult(int queued) {}

    public record OverrideRequest(BigDecimal score, String note) {}

    // ------------------------------------------------------------------ 20.8 – 20.11 độ giống

    public record PairMember(Integer computerId, String computerName, String studentCode, String studentName) {}

    public record Reason(String code, String text) {}

    public record Baseline(double median, double p90) {}

    /** reviewedBy = username. */
    public record PairDto(PairMember a, PairMember b, BigDecimal structural, BigDecimal verbatim, SimilarityLevel level,
                          List<Reason> reasons, SimilarityReview reviewStatus, String reviewNote, String reviewedBy,
                          LocalDateTime reviewedAt) {}

    public record SkippedDto(Integer computerId, String computerName, String reason) {}

    /** status ∈ NONE | RUNNING | DONE | ERROR; error = thông báo khi ERROR. */
    public record SimilarityOverview(String status, LocalDateTime computedAt, Integer compared, Baseline baseline,
                                     List<PairDto> pairs, List<SkippedDto> skipped, String error) {}

    public record AnalyzeResult(String status) {}

    public record FileContent(String path, String content) {}

    public record MatchDto(String fileA, List<Integer> linesA, String fileB, List<Integer> linesB) {}

    /** Các trường của {@link PairDto} (trải phẳng) + nội dung 2 bài + đoạn trùng. */
    public record PairDetail(PairMember a, PairMember b, BigDecimal structural, BigDecimal verbatim, SimilarityLevel level,
                             List<Reason> reasons, SimilarityReview reviewStatus, String reviewNote, String reviewedBy,
                             LocalDateTime reviewedAt, List<FileContent> filesA, List<FileContent> filesB,
                             List<MatchDto> matches) {}

    public record ReviewRequest(String status, String note) {}
}
