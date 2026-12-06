package vn.edu.vku.labmaster.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import com.fasterxml.jackson.databind.node.ObjectNode;
import vn.edu.vku.labmaster.dto.ApiException;

import java.nio.charset.StandardCharsets;
import java.util.HashSet;
import java.util.Set;
import java.util.TreeSet;
import java.util.regex.Pattern;

/**
 * Kiểm tra đề thi theo docs/02 Mục 4 (kể cả v1.9: type, points, image, pickCount). Sai → 400 VALIDATION_ERROR.
 * Trả về bản đề "sạch" (whitelist) để lưu DB. Đề cũ (không có trường mới) cho ra đúng bản sạch như trước.
 */
public final class ExamValidator {

    public static final int MAX_QUESTIONS = 100;
    /** v1.17: kho câu của đề khi có {@code sections} hoặc {@code pickCount} (mỗi máy vẫn nhận ≤ {@link #MAX_QUESTIONS}). */
    public static final int MAX_POOL = 500;
    public static final int MAX_SECTIONS = 20;
    public static final int MAX_TOPIC = 100;
    public static final java.util.List<String> DIFFICULTIES = java.util.List.of("EASY", "MEDIUM", "HARD");
    public static final int MAX_IMAGE_BYTES = 512 * 1024;
    public static final int MAX_EXAM_BYTES = 6 * 1024 * 1024;
    public static final int MAX_SHORT_ANSWERS = 10;
    public static final int MAX_TEXT = 200;
    public static final java.util.List<String> TRUE_FALSE_OPTIONS = java.util.List.of("A. Đúng", "B. Sai");

    private static final Pattern IMAGE = Pattern.compile("^data:image/(png|jpeg);base64,([A-Za-z0-9+/]+={0,2})$");

    private ExamValidator() {}

    public static void validateHeader(String title, Integer durationMinutes) {
        if (title == null || title.isBlank()) throw ApiException.badRequest("Tên " + Terms.current().exam() + " không được để trống");
        if (title.trim().length() > 200) throw ApiException.badRequest("Tên " + Terms.current().exam() + " tối đa 200 ký tự");
        if (durationMinutes == null || durationMinutes < 1 || durationMinutes > 300) {
            throw ApiException.badRequest("Thời gian làm bài phải từ 1 đến 300 phút");
        }
    }

    /** Loại câu; thiếu / null = SINGLE. Giá trị lạ → null (để báo lỗi). */
    public static String typeOf(JsonNode q) {
        JsonNode t = q.get("type");
        if (t == null || t.isNull()) return "SINGLE";
        if (!t.isTextual()) return null;
        String s = t.asText();
        return switch (s) {
            case "SINGLE", "MULTIPLE", "TRUE_FALSE", "SHORT" -> s;
            default -> null;
        };
    }

    /** Trọng số của câu (đề đã sạch): thiếu = 1. */
    public static double pointsOf(JsonNode q) {
        JsonNode p = q.get("points");
        return p != null && p.isNumber() ? p.asDouble() : 1.0;
    }

    public static ObjectNode validateExamData(JsonNode examData) {
        if (examData == null || !examData.isObject()) throw ApiException.badRequest("Thiếu examData");
        JsonNode questions = examData.get("questions");
        if (questions == null || !questions.isArray()) throw ApiException.badRequest("examData.questions phải là mảng");
        int n = questions.size();
        boolean pool = examData.hasNonNull("sections") || examData.hasNonNull("pickCount");
        if (pool && examData.hasNonNull("sections") && examData.hasNonNull("pickCount")) {
            throw ApiException.badRequest("Không dùng sections và pickCount cùng lúc");
        }
        if (!pool && (n < 1 || n > MAX_QUESTIONS)) throw ApiException.badRequest("Đề thi phải có từ 1 đến " + MAX_QUESTIONS + " câu");
        if (pool && (n < 1 || n > MAX_POOL)) throw ApiException.badRequest("Kho câu của đề phải có từ 1 đến " + MAX_POOL + " câu");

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

            String type = typeOf(q);
            if (type == null) throw ApiException.badRequest(where + "type phải là SINGLE, MULTIPLE, TRUE_FALSE hoặc SHORT");

            ObjectNode c = f.objectNode();
            c.put("id", id);
            if (!type.equals("SINGLE")) c.put("type", type);
            c.put("question", text.asText());

            JsonNode ans = q.get("correctAnswer");
            switch (type) {
                case "SINGLE", "MULTIPLE" -> {
                    ArrayNode opts = cleanOptions(q.get("options"), where);
                    c.set("options", opts);
                    c.put("correctAnswer", type.equals("SINGLE")
                            ? singleLetter(ans, opts.size(), where)
                            : multiLetters(ans, opts.size(), where));
                }
                case "TRUE_FALSE" -> {
                    ArrayNode opts = f.arrayNode();
                    TRUE_FALSE_OPTIONS.forEach(opts::add);
                    c.set("options", opts);
                    String a = ans == null || !ans.isTextual() ? "" : ans.asText();
                    if (!a.equals("A") && !a.equals("B")) {
                        throw ApiException.badRequest(where + "correctAnswer của câu Đúng/Sai phải là A (Đúng) hoặc B (Sai)");
                    }
                    c.put("correctAnswer", a);
                }
                default -> { // SHORT
                    c.set("options", f.arrayNode());
                    c.set("correctAnswer", shortAnswers(ans, where));
                }
            }

            JsonNode pts = q.get("points");
            if (pts != null && !pts.isNull()) {
                if (!pts.isNumber() || pts.asDouble() < 0.25 || pts.asDouble() > 100) {
                    throw ApiException.badRequest(where + "points phải là số từ 0.25 đến 100");
                }
                if (pts.asDouble() != 1.0) c.put("points", pts.asDouble());
            }

            JsonNode img = q.get("image");
            if (img != null && !img.isNull()) {
                if (!img.isTextual()) throw ApiException.badRequest(where + "image phải là chuỗi data URL");
                String err = imageError(img.asText());
                if (err != null) throw ApiException.badRequest(where + err);
                c.put("image", img.asText());
            }
            bankFields(q, c, where); // v1.17
            clean.add(c);
        }
        ObjectNode root = f.objectNode();
        JsonNode pick = examData.get("pickCount");
        if (pick != null && !pick.isNull()) {
            int maxPick = Math.min(n, MAX_QUESTIONS);
            if (!pick.isIntegralNumber() || pick.asInt() < 1 || pick.asInt() > maxPick) {
                throw ApiException.badRequest("pickCount (số câu mỗi máy nhận) phải từ 1 đến " + maxPick);
            }
            if (pick.asInt() < n) root.put("pickCount", pick.asInt()); // = n nghĩa là cả đề → không cần lưu
        }
        root.set("questions", clean);
        // v1.17 – thứ tự khóa sau "questions" → đề cũ (không có trường mới) cho ra đúng bản sạch như trước
        JsonNode sections = examData.get("sections");
        if (sections != null && !sections.isNull()) root.set("sections", cleanSections(sections, ids));
        JsonNode variants = examData.get("variants");
        if (variants != null && !variants.isNull()) root.set("variants", cleanVariants(variants));
        JsonNode source = examData.get("source");
        if (source != null && !source.isNull()) root.set("source", cleanSource(source));
        if (root.toString().getBytes(StandardCharsets.UTF_8).length > MAX_EXAM_BYTES) {
            throw ApiException.badRequest("Đề thi quá lớn (tối đa 6 MB, kể cả ảnh) – hãy giảm kích thước ảnh");
        }
        return root;
    }

    // ------------------------------------------------------------------ v1.17 ngân hàng câu hỏi / ma trận / mã đề

    /** Tùy chọn mỗi câu: bankId (nguyên dương), topic (1–100), difficulty (EASY/MEDIUM/HARD) – chỉ để thống kê. */
    private static void bankFields(JsonNode q, ObjectNode c, String where) {
        JsonNode bankId = q.get("bankId");
        if (bankId != null && !bankId.isNull()) {
            if (!bankId.isIntegralNumber() || !bankId.canConvertToInt() || bankId.asInt() <= 0) {
                throw ApiException.badRequest(where + "bankId phải là số nguyên dương");
            }
            c.put("bankId", bankId.asInt());
        }
        JsonNode topic = q.get("topic");
        if (topic != null && !topic.isNull()) {
            String t = topic.isTextual() ? topic.asText().trim() : "";
            if (t.isEmpty() || t.length() > MAX_TOPIC) throw ApiException.badRequest(where + "topic phải dài 1–" + MAX_TOPIC + " ký tự");
            c.put("topic", t);
        }
        JsonNode diff = q.get("difficulty");
        if (diff != null && !diff.isNull()) {
            if (!diff.isTextual() || !DIFFICULTIES.contains(diff.asText())) {
                throw ApiException.badRequest(where + "difficulty phải là EASY, MEDIUM hoặc HARD");
            }
            c.put("difficulty", diff.asText());
        }
    }

    /** sections: 1–20 phần; questionIds không rỗng, không trùng (cả giữa các phần), có trong đề; 1 ≤ pick ≤ |ids|; Σpick ≤ 100. */
    private static ArrayNode cleanSections(JsonNode sections, Set<Long> ids) {
        if (!sections.isArray() || sections.size() < 1 || sections.size() > MAX_SECTIONS) {
            throw ApiException.badRequest("sections phải có từ 1 đến " + MAX_SECTIONS + " phần");
        }
        JsonNodeFactory f = JsonNodeFactory.instance;
        ArrayNode out = f.arrayNode();
        Set<Long> used = new HashSet<>();
        int total = 0;
        for (int i = 0; i < sections.size(); i++) {
            JsonNode sec = sections.get(i);
            String where = "Phần thứ " + (i + 1) + ": ";
            if (sec == null || !sec.isObject()) throw ApiException.badRequest(where + "phải là object");
            JsonNode name = sec.get("name");
            String nm = name != null && name.isTextual() ? name.asText().trim() : "";
            if (nm.isEmpty() || nm.length() > 100) throw ApiException.badRequest(where + "name phải dài 1–100 ký tự");
            JsonNode qids = sec.get("questionIds");
            if (qids == null || !qids.isArray() || qids.isEmpty()) throw ApiException.badRequest(where + "questionIds không được rỗng");
            ArrayNode cleanIds = f.arrayNode();
            for (JsonNode id : qids) {
                if (id == null || !id.isIntegralNumber() || !ids.contains(id.asLong())) {
                    throw ApiException.badRequest(where + "questionIds chứa id không có trong đề: " + id);
                }
                if (!used.add(id.asLong())) throw ApiException.badRequest(where + "câu " + id.asLong() + " thuộc nhiều phần");
                cleanIds.add(id.asLong());
            }
            JsonNode pick = sec.get("pick");
            if (pick == null || !pick.isIntegralNumber() || pick.asInt() < 1 || pick.asInt() > cleanIds.size()) {
                throw ApiException.badRequest(where + "pick phải từ 1 đến " + cleanIds.size());
            }
            total += pick.asInt();
            ObjectNode c = out.addObject();
            c.put("name", nm);
            c.put("pick", pick.asInt());
            JsonNode pts = sec.get("points");
            if (pts != null && !pts.isNull()) {
                if (!pts.isNumber() || pts.asDouble() < 0.25 || pts.asDouble() > 100) {
                    throw ApiException.badRequest(where + "points phải là số từ 0.25 đến 100");
                }
                c.put("points", pts.asDouble());
            }
            c.set("questionIds", cleanIds);
        }
        if (total > MAX_QUESTIONS) {
            throw ApiException.badRequest("Tổng số câu mỗi máy nhận (Σpick = " + total + ") tối đa " + MAX_QUESTIONS);
        }
        return out;
    }

    /** variants: {count 2–8, assignment "SEAT"} (thiếu assignment = SEAT). */
    private static ObjectNode cleanVariants(JsonNode v) {
        if (!v.isObject()) throw ApiException.badRequest("variants phải là object {count, assignment}");
        JsonNode count = v.get("count");
        if (count == null || !count.isIntegralNumber() || count.asInt() < SeatVariants.MIN_COUNT
                || count.asInt() > SeatVariants.MAX_COUNT) {
            throw ApiException.badRequest("Số mã đề (variants.count) phải từ " + SeatVariants.MIN_COUNT + " đến " + SeatVariants.MAX_COUNT);
        }
        JsonNode a = v.get("assignment");
        if (a != null && !a.isNull() && !"SEAT".equals(a.asText())) {
            throw ApiException.badRequest("variants.assignment chỉ hỗ trợ \"SEAT\"");
        }
        ObjectNode out = JsonNodeFactory.instance.objectNode();
        out.put("count", count.asInt());
        out.put("assignment", "SEAT");
        return out;
    }

    /** source: chỉ để hiển thị – whitelist {type, matrix:[{topic, difficulty, count, points}]} (≤ 20 dòng). */
    private static ObjectNode cleanSource(JsonNode src) {
        if (!src.isObject()) throw ApiException.badRequest("source phải là object");
        JsonNodeFactory f = JsonNodeFactory.instance;
        ObjectNode out = f.objectNode();
        String type = src.path("type").asText("");
        if (type.isEmpty() || type.length() > 20) throw ApiException.badRequest("source.type không hợp lệ");
        out.put("type", type);
        JsonNode matrix = src.get("matrix");
        if (matrix != null && !matrix.isNull()) {
            if (!matrix.isArray() || matrix.size() > MAX_SECTIONS) {
                throw ApiException.badRequest("source.matrix phải là mảng tối đa " + MAX_SECTIONS + " dòng");
            }
            ArrayNode rows = out.putArray("matrix");
            for (JsonNode r : matrix) {
                ObjectNode o = rows.addObject();
                String topic = r.path("topic").asText("").trim();
                o.put("topic", topic.length() > MAX_TOPIC ? topic.substring(0, MAX_TOPIC) : topic);
                String d = r.path("difficulty").asText(null);
                if (d != null && DIFFICULTIES.contains(d)) o.put("difficulty", d); else o.putNull("difficulty");
                o.put("count", r.path("count").asInt(0));
                JsonNode p = r.get("points");
                if (p != null && p.isNumber()) o.put("points", p.asDouble()); else o.putNull("points");
            }
        }
        return out;
    }

    /** null = hợp lệ; ngược lại là thông báo lỗi. Ảnh png/jpeg base64, sau giải mã ≤ 512 KB. */
    public static String imageError(String dataUrl) {
        if (dataUrl.length() > MAX_IMAGE_BYTES * 4 / 3 + 64) return "ảnh quá lớn (tối đa 512 KB)";
        var m = IMAGE.matcher(dataUrl);
        if (!m.matches()) return "image phải có dạng data:image/png;base64,… hoặc data:image/jpeg;base64,…";
        byte[] bytes;
        try {
            bytes = java.util.Base64.getDecoder().decode(m.group(2));
        } catch (IllegalArgumentException ex) {
            return "dữ liệu ảnh base64 không hợp lệ";
        }
        if (bytes.length == 0) return "ảnh rỗng";
        if (bytes.length > MAX_IMAGE_BYTES) return "ảnh quá lớn (tối đa 512 KB)";
        return null;
    }

    private static ArrayNode cleanOptions(JsonNode options, String where) {
        if (options == null || !options.isArray() || options.size() < 2 || options.size() > 6) {
            throw ApiException.badRequest(where + "phải có từ 2 đến 6 phương án");
        }
        ArrayNode out = JsonNodeFactory.instance.arrayNode();
        for (int k = 0; k < options.size(); k++) {
            JsonNode o = options.get(k);
            char letter = (char) ('A' + k);
            if (o == null || !o.isTextual() || !o.asText().startsWith(letter + ".")) {
                throw ApiException.badRequest(where + "phương án thứ " + (k + 1) + " phải bắt đầu bằng \"" + letter + ".\"");
            }
            out.add(o.asText());
        }
        return out;
    }

    private static String singleLetter(JsonNode ans, int optionCount, String where) {
        String a = ans == null || !ans.isTextual() ? "" : ans.asText();
        if (a.length() != 1 || a.charAt(0) < 'A' || a.charAt(0) >= 'A' + optionCount) {
            throw ApiException.badRequest(where + "correctAnswer phải là 1 chữ cái trong phạm vi phương án");
        }
        return a;
    }

    private static String multiLetters(JsonNode ans, int optionCount, String where) {
        String a = ans == null || !ans.isTextual() ? "" : ans.asText();
        TreeSet<Character> set = new TreeSet<>();
        for (char ch : a.toCharArray()) {
            if (ch < 'A' || ch >= 'A' + optionCount || !set.add(ch)) {
                throw ApiException.badRequest(where + "correctAnswer của câu chọn nhiều phải gồm các chữ cái KHÔNG trùng trong phạm vi phương án (vd. \"AC\")");
            }
        }
        if (set.isEmpty()) throw ApiException.badRequest(where + "correctAnswer của câu chọn nhiều không được trống");
        StringBuilder sb = new StringBuilder();
        set.forEach(sb::append);
        return sb.toString();
    }

    private static ArrayNode shortAnswers(JsonNode ans, String where) {
        ArrayNode out = JsonNodeFactory.instance.arrayNode();
        if (ans != null && ans.isTextual()) {
            addShort(out, ans.asText(), where);
        } else if (ans != null && ans.isArray() && ans.size() >= 1 && ans.size() <= MAX_SHORT_ANSWERS) {
            for (JsonNode a : ans) {
                if (!a.isTextual()) throw ApiException.badRequest(where + "mỗi đáp án điền phải là chuỗi");
                addShort(out, a.asText(), where);
            }
        } else {
            throw ApiException.badRequest(where + "correctAnswer của câu điền đáp án phải là chuỗi hoặc mảng 1–" + MAX_SHORT_ANSWERS + " chuỗi");
        }
        return out;
    }

    private static void addShort(ArrayNode out, String raw, String where) {
        String t = raw.trim();
        if (t.isEmpty() || t.length() > MAX_TEXT) {
            throw ApiException.badRequest(where + "mỗi đáp án điền phải dài 1–" + MAX_TEXT + " ký tự");
        }
        out.add(t);
    }
}
