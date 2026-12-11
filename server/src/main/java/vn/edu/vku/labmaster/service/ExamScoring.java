package vn.edu.vku.labmaster.service;

import com.fasterxml.jackson.databind.JsonNode;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Chấm điểm theo docs/02 Mục 5: duyệt theo CÂU MÁY ĐÓ NHẬN (không duyệt answers gửi lên); mỗi questionId chỉ lấy
 * câu trả lời đầu tiên; questionId lạ bị bỏ qua. v1.9: điểm theo trọng số
 * score = ROUND(điểm đạt * 10 / điểm tối đa, 2) – đề cũ (mọi câu 1 điểm) cho kết quả giống hệt công thức cũ.
 */
public final class ExamScoring {

    public record Result(int correctCount, int totalQuestions, BigDecimal score) {}

    private ExamScoring() {}

    /** Chấm trên toàn bộ câu của đề. */
    public static Result score(JsonNode examData, JsonNode answers) {
        List<JsonNode> qs = new ArrayList<>();
        examData.path("questions").forEach(qs::add);
        return score(qs, answers);
    }

    /** Chấm trên đúng tập câu máy nhận (ngân hàng câu hỏi – {@link ExamShuffler#questionsFor}). */
    public static Result score(List<JsonNode> questions, JsonNode answers) {
        Map<Long, JsonNode> first = firstAnswers(answers);
        int correct = 0;
        BigDecimal earned = BigDecimal.ZERO;
        BigDecimal max = BigDecimal.ZERO;
        for (JsonNode q : questions) {
            BigDecimal pts = BigDecimal.valueOf(ExamValidator.pointsOf(q));
            max = max.add(pts);
            if (isCorrect(q, first.get(q.path("id").asLong()))) {
                correct++;
                earned = earned.add(pts);
            }
        }
        BigDecimal score = max.signum() == 0
                ? BigDecimal.ZERO.setScale(2)
                : earned.multiply(BigDecimal.TEN).divide(max, 2, RoundingMode.HALF_UP);
        return new Result(correct, questions.size(), score);
    }

    /** questionId → câu trả lời ĐẦU TIÊN (bản trùng bị bỏ qua – chống "đoán hết"). */
    public static Map<Long, JsonNode> firstAnswers(JsonNode answers) {
        Map<Long, JsonNode> first = new HashMap<>();
        if (answers != null && answers.isArray()) {
            for (JsonNode a : answers) {
                JsonNode qid = a.get("questionId");
                if (qid == null || !qid.canConvertToLong()) continue;
                first.putIfAbsent(qid.asLong(), a);
            }
        }
        return first;
    }

    /** Giá trị trả lời đã lưu (chữ cái gốc hoặc văn bản câu điền); bỏ trống → null. */
    public static String answerValue(JsonNode q, JsonNode answer) {
        if (answer == null) return null;
        JsonNode v = "SHORT".equals(ExamValidator.typeOf(q)) ? answer.get("text") : answer.get("selected");
        if (v == null || v.isNull()) return null;
        String s = v.asText();
        return s.isBlank() ? null : s;
    }

    public static boolean isCorrect(JsonNode q, JsonNode answer) {
        String value = answerValue(q, answer);
        if (value == null) return false;
        if ("SHORT".equals(ExamValidator.typeOf(q))) {
            String norm = normalize(value);
            for (JsonNode ok : q.path("correctAnswer")) {
                if (normalize(ok.asText()).equals(norm)) return true;
            }
            JsonNode single = q.path("correctAnswer");
            return single.isTextual() && normalize(single.asText()).equals(norm);
        }
        return value.equals(q.path("correctAnswer").asText()); // MULTIPLE: cả hai đã sắp xếp → đúng và đủ
    }

    /**
     * Chuẩn hóa câu điền: bỏ khoảng trắng đầu/cuối, gộp khoảng trắng, chữ thường (giữ dấu tiếng Việt).
     * v1.19: đưa về Unicode NFC trước – bộ gõ tiếng Việt ở chế độ "Unicode tổ hợp" gửi "Hà Nội" dạng dấu rời (NFD),
     * nhìn giống hệt đáp án nhưng trước đây bị chấm sai.
     */
    public static String normalize(String s) {
        if (s == null) return "";
        return java.text.Normalizer.normalize(s, java.text.Normalizer.Form.NFC).trim().replaceAll("\\s+", " ")
                .toLowerCase(Locale.ROOT);
    }
}
