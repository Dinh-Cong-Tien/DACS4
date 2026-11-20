package vn.edu.vku.labmaster.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import com.fasterxml.jackson.databind.node.ObjectNode;
import vn.edu.vku.labmaster.dto.ApiException;

import java.util.HashSet;
import java.util.Set;

/**
 * Kiểm tra đề thi theo docs/02 Mục 4. Sai → 400 VALIDATION_ERROR.
 * Trả về bản đề "sạch" (chỉ giữ id, question, options, correctAnswer) để lưu DB.
 */
public final class ExamValidator {

    public static final int MAX_QUESTIONS = 100;

    private ExamValidator() {}

    public static void validateHeader(String title, Integer durationMinutes) {
        if (title == null || title.isBlank()) throw ApiException.badRequest("Tên " + vn.edu.vku.labmaster.service.Terms.current().exam() + " không được để trống");
        if (title.trim().length() > 200) throw ApiException.badRequest("Tên " + vn.edu.vku.labmaster.service.Terms.current().exam() + " tối đa 200 ký tự");
        if (durationMinutes == null || durationMinutes < 1 || durationMinutes > 300) {
            throw ApiException.badRequest("Thời gian làm bài phải từ 1 đến 300 phút");
        }
    }

    public static ObjectNode validateExamData(JsonNode examData) {
        if (examData == null || !examData.isObject()) throw ApiException.badRequest("Thiếu examData");
        JsonNode questions = examData.get("questions");
        if (questions == null || !questions.isArray()) throw ApiException.badRequest("examData.questions phải là mảng");
        int n = questions.size();
        if (n < 1 || n > MAX_QUESTIONS) throw ApiException.badRequest("Đề thi phải có từ 1 đến " + MAX_QUESTIONS + " câu");

        JsonNodeFactory f = JsonNodeFactory.instance;
        ArrayNode clean = f.arrayNode();
        Set<Long> ids = new HashSet<>();
        for (int i = 0; i < n; i++) {
            JsonNode q = questions.get(i);
            String where = "Câu thứ " + (i + 1) + ": ";
            if (q == null || !q.isObject()) throw ApiException.badRequest(where + "phải là object");

            JsonNode idNode = q.get("id");
            if (idNode == null || !idNode.canConvertToLong() || !idNode.isIntegralNumber() || idNode.asLong() <= 0) {
                throw ApiException.badRequest(where + "id phải là số nguyên dương");
            }
            long id = idNode.asLong();
            if (!ids.add(id)) throw ApiException.badRequest(where + "id " + id + " bị trùng");

            JsonNode text = q.get("question");
            if (text == null || !text.isTextual() || text.asText().isBlank()) {
                throw ApiException.badRequest(where + "nội dung câu hỏi trống");
            }

            JsonNode options = q.get("options");
            if (options == null || !options.isArray() || options.size() < 2 || options.size() > 6) {
                throw ApiException.badRequest(where + "phải có từ 2 đến 6 phương án");
            }
            ArrayNode cleanOptions = f.arrayNode();
            for (int k = 0; k < options.size(); k++) {
                JsonNode o = options.get(k);
                char letter = (char) ('A' + k);
                if (o == null || !o.isTextual() || !o.asText().startsWith(letter + ".")) {
                    throw ApiException.badRequest(where + "phương án thứ " + (k + 1) + " phải bắt đầu bằng \"" + letter + ".\"");
                }
                cleanOptions.add(o.asText());
            }

            JsonNode ans = q.get("correctAnswer");
            String a = ans == null || !ans.isTextual() ? "" : ans.asText();
            if (a.length() != 1 || a.charAt(0) < 'A' || a.charAt(0) >= 'A' + options.size()) {
                throw ApiException.badRequest(where + "correctAnswer phải là 1 chữ cái trong phạm vi phương án");
            }

            ObjectNode c = f.objectNode();
            c.put("id", id);
            c.put("question", text.asText());
            c.set("options", cleanOptions);
            c.put("correctAnswer", a);
            clean.add(c);
        }
        ObjectNode root = f.objectNode();
        root.set("questions", clean);
        return root;
    }
}
