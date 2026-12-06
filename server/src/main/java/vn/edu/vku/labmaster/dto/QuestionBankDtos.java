package vn.edu.vku.labmaster.dto;

import com.fasterxml.jackson.databind.JsonNode;
import vn.edu.vku.labmaster.dto.ExamDtos.MatrixRow;

import java.time.LocalDateTime;
import java.util.List;

/** v1.17 – ngân hàng câu hỏi (docs/03 Mục 21). Không trả Entity ra REST. */
public final class QuestionBankDtos {

    private QuestionBankDtos() {}

    /** 21.3 / 21.4. {@code content} = 1 câu định dạng v1.9 (không cần {@code id}). PUT: {@code shared} null = giữ nguyên. */
    public record QuestionUpsert(String topic, String difficulty, Boolean shared, JsonNode content) {}

    /**
     * {@code content} CÓ đáp án (chỉ giảng viên / quản trị thấy). {@code correctRate} null khi chưa có lượt nào;
     * {@code actualDifficulty} null khi attempts &lt; 10.
     */
    public record QuestionDto(Integer id, Integer ownerId, String ownerUsername, boolean mine, String topic,
                              String difficulty, String type, boolean shared, JsonNode content, int timesUsed,
                              int attempts, Double correctRate, String actualDifficulty, boolean mismatch,
                              LocalDateTime createdAt, LocalDateTime updatedAt) {}

    public record QuestionPage(List<QuestionDto> items, long total, int page, int size) {}

    public record TopicSummary(String topic, int total, int mine, int easy, int medium, int hard) {}

    /** 21.6 – {@code action}: SHARE | UNSHARE | DELETE | SET_TOPIC | SET_DIFFICULTY; {@code value} cho 2 action SET_*. */
    public record BulkRequest(List<Integer> ids, String action, String value) {}

    public record BulkResult(int updated, int skipped) {}

    public record ImportItem(String topic, String difficulty, JsonNode content) {}

    public record ImportRequest(String defaultTopic, String defaultDifficulty, Boolean shared, List<ImportItem> items) {}

    /** {@code index} 0-based theo {@code items}; {@code existingId} = câu đã có trong kho (hoặc câu vừa nhập ở dòng trước). */
    public record ImportDuplicate(int index, Integer existingId) {}

    public record ImportError(int index, String message) {}

    public record ImportResult(int created, List<ImportDuplicate> duplicates, List<ImportError> errors) {}

    /** 21.9 – cùng {@code matrix} như 21.8. */
    public record MatrixCheckRequest(List<MatrixRow> matrix) {}

    /** {@code index} 0-based theo {@code matrix}; {@code message} null khi ok. */
    public record MatrixRowCheck(int index, int available, boolean ok, String message) {}

    public record MatrixCheckResult(List<MatrixRowCheck> rows, int totalQuestions, double totalPoints, boolean ok) {}
}
