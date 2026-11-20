package vn.edu.vku.labmaster.service;

import com.fasterxml.jackson.databind.JsonNode;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.HashMap;
import java.util.Map;

/**
 * Chấm điểm theo docs/02 Mục 5: duyệt theo CÂU CỦA ĐỀ (không duyệt answers gửi lên); mỗi questionId chỉ lấy
 * câu trả lời đầu tiên; questionId lạ bị bỏ qua; score = ROUND(correct * 10 / total, 2).
 */
public final class ExamScoring {

    public record Result(int correctCount, int totalQuestions, BigDecimal score) {}

    private ExamScoring() {}

    public static Result score(JsonNode examData, JsonNode answers) {
        Map<Long, String> firstAnswer = new HashMap<>();
        if (answers != null && answers.isArray()) {
            for (JsonNode a : answers) {
                JsonNode qid = a.get("questionId");
                if (qid == null || !qid.canConvertToLong()) continue;
                JsonNode sel = a.get("selected");
                String s = sel == null || sel.isNull() ? null : sel.asText();
                firstAnswer.putIfAbsent(qid.asLong(), s == null ? "" : s); // putIfAbsent → bản trùng bị bỏ qua
            }
        }
        int total = 0;
        int correct = 0;
        for (JsonNode q : examData.path("questions")) {
            total++;
            String right = q.path("correctAnswer").asText();
            String chosen = firstAnswer.get(q.path("id").asLong());
            if (chosen != null && !chosen.isEmpty() && chosen.equals(right)) correct++;
        }
        BigDecimal score = total == 0
                ? BigDecimal.ZERO.setScale(2)
                : BigDecimal.valueOf(correct * 10L).divide(BigDecimal.valueOf(total), 2, RoundingMode.HALF_UP);
        return new Result(correct, total, score);
    }
}
