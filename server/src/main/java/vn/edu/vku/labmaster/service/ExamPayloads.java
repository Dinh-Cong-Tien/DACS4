package vn.edu.vku.labmaster.service;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.databind.JsonNode;
import vn.edu.vku.labmaster.entity.Exam;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Payload START_EXAM theo Zero-Knowledge Exam Law: dựng DTO MỚI bằng whitelist (id, question, options, type, points,
 * image), KHÔNG xóa trường khỏi JSON gốc. Không bao giờ có correctAnswer.
 */
public final class ExamPayloads {

    /** Câu hỏi công khai gửi xuống máy. {@code image} null → không có trong JSON. */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record ExamQuestionPublic(long id, String question, List<String> options, String type, double points,
                                     String image) {

        /** Chỉ copy các trường công khai từ câu của đề đã sạch – {@code options} là bản đã xáo (nếu có). */
        static ExamQuestionPublic of(JsonNode q, List<String> options) {
            JsonNode img = q.get("image");
            return new ExamQuestionPublic(q.path("id").asLong(), q.path("question").asText(), options,
                    ExamValidator.typeOf(q), ExamValidator.pointsOf(q),
                    img != null && img.isTextual() ? img.asText() : null);
        }
    }

    private ExamPayloads() {}

    /** Đề KHÔNG xáo, toàn bộ câu (giữ cho tương thích; phát đề thật dùng bản theo máy bên dưới). */
    public static Map<String, Object> startExam(Exam exam, int remainingSeconds) {
        List<ExamQuestionPublic> qs = new java.util.ArrayList<>();
        for (JsonNode q : exam.getExamData().path("questions")) {
            List<String> opts = new java.util.ArrayList<>();
            for (JsonNode o : q.path("options")) opts.add(o.asText());
            qs.add(ExamQuestionPublic.of(q, opts));
        }
        return build(exam, remainingSeconds, qs);
    }

    /**
     * Đề cho một máy cụ thể: shuffle = true → thứ tự câu và phương án được xáo riêng cho máy đó; đề có
     * {@code pickCount} → chỉ gồm các câu máy đó nhận (cả khi tắt xáo).
     */
    public static Map<String, Object> startExam(Exam exam, int remainingSeconds, int computerId, boolean shuffle) {
        return startExam(exam, remainingSeconds, computerId, shuffle, null);
    }

    /**
     * v1.17: {@code variantCode} ≠ null (chế độ MÃ ĐỀ) → xáo / rút theo seedKey = -variantCode và tiêu đề
     * {@code "<title> · Mã đề 102"}. Agent không đổi; không gửi trường nào khác.
     */
    public static Map<String, Object> startExam(Exam exam, int remainingSeconds, int computerId, boolean shuffle,
                                                Integer variantCode) {
        int seedKey = ExamShuffler.seedKey(exam.getExamData(), computerId, variantCode);
        boolean variants = variantCode != null && SeatVariants.isVariants(exam.getExamData());
        return build(exam, remainingSeconds,
                ExamShuffler.publicQuestions(exam.getExamData(), exam.getId(), seedKey, shuffle),
                variants ? titleWithVariant(exam.getTitle(), variantCode) : exam.getTitle());
    }

    public static String titleWithVariant(String title, int variantCode) {
        return title + " · Mã đề " + variantCode;
    }

    private static Map<String, Object> build(Exam exam, int remainingSeconds, List<ExamQuestionPublic> qs) {
        return build(exam, remainingSeconds, qs, exam.getTitle());
    }

    private static Map<String, Object> build(Exam exam, int remainingSeconds, List<ExamQuestionPublic> qs, String title) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("examId", exam.getId());
        m.put("title", title);
        m.put("durationMinutes", exam.getDurationMinutes());
        m.put("remainingSeconds", remainingSeconds);
        m.put("questions", qs);
        return m;
    }

    public static Map<String, Object> examIdOnly(Integer examId) {
        return Map.of("examId", examId);
    }
}
