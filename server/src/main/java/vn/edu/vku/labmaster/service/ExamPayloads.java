package vn.edu.vku.labmaster.service;

import com.fasterxml.jackson.databind.JsonNode;
import vn.edu.vku.labmaster.entity.Exam;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Payload START_EXAM theo Zero-Knowledge Exam Law: dựng DTO MỚI bằng whitelist (id, question, options),
 * KHÔNG xóa trường khỏi JSON gốc. Không bao giờ có correctAnswer.
 */
public final class ExamPayloads {

    public record ExamQuestionPublic(long id, String question, List<String> options) {}

    private ExamPayloads() {}

    /** Đề KHÔNG xáo (dùng khi tắt labmaster.exam.shuffle). */
    public static Map<String, Object> startExam(Exam exam, int remainingSeconds) {
        List<ExamQuestionPublic> qs = new ArrayList<>();
        for (JsonNode q : exam.getExamData().path("questions")) {
            List<String> opts = new ArrayList<>();
            for (JsonNode o : q.path("options")) opts.add(o.asText());
            qs.add(new ExamQuestionPublic(q.path("id").asLong(), q.path("question").asText(), opts));
        }
        return build(exam, remainingSeconds, qs);
    }

    /** Đề cho một máy cụ thể: shuffle = true → thứ tự câu và phương án được xáo riêng cho máy đó. */
    public static Map<String, Object> startExam(Exam exam, int remainingSeconds, int computerId, boolean shuffle) {
        if (!shuffle) return startExam(exam, remainingSeconds);
        return build(exam, remainingSeconds, ExamShuffler.publicQuestions(exam.getExamData(), exam.getId(), computerId));
    }

    private static Map<String, Object> build(Exam exam, int remainingSeconds, List<ExamQuestionPublic> qs) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("examId", exam.getId());
        m.put("title", exam.getTitle());
        m.put("durationMinutes", exam.getDurationMinutes());
        m.put("remainingSeconds", remainingSeconds);
        m.put("questions", qs);
        return m;
    }

    public static Map<String, Object> examIdOnly(Integer examId) {
        return Map.of("examId", examId);
    }
}
