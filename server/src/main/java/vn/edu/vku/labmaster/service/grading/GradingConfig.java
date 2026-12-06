package vn.edu.vku.labmaster.service.grading;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import vn.edu.vku.labmaster.dto.ApiException;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Pattern;

/**
 * v1.16 – cấu hình chấm tự động (cột {@code workspaces.grading_config}, docs/03 Mục 20). {@link #parse} kiểm tra và
 * chuẩn hóa; sai → 400 {@code VALIDATION_ERROR} với thông báo tiếng Việt cụ thể.
 */
public record GradingConfig(String language, String mainClass, BigDecimal maxScore, int timeLimitMs,
                            CompareMode compareMode, List<TestCase> tests) {

    public enum CompareMode { LINES, TOKENS, EXACT }

    public record TestCase(String name, String input, String expected, int points, boolean hidden) {}

    public static final int MAX_TESTS = 50;
    public static final int MAX_IO_BYTES = 64 * 1024;
    static final Pattern CLASS_NAME = Pattern.compile("[A-Za-z_$][A-Za-z0-9_$]*(\\.[A-Za-z_$][A-Za-z0-9_$]*)*");
    private static final ObjectMapper MAPPER = new ObjectMapper();

    public int totalPoints() {
        return tests.stream().mapToInt(TestCase::points).sum();
    }

    /** null / JSON null → null (= tắt chấm). */
    public static GradingConfig parse(JsonNode n) {
        if (n == null || n.isNull() || n.isMissingNode()) return null;
        if (!n.isObject()) throw bad("Cấu hình chấm phải là một đối tượng JSON");
        String language = text(n, "language");
        if (language != null && !"JAVA".equalsIgnoreCase(language.strip())) {
            throw bad("Chỉ hỗ trợ ngôn ngữ JAVA");
        }
        String mainClass = text(n, "mainClass");
        if (mainClass != null) {
            mainClass = mainClass.strip();
            if (mainClass.isEmpty()) mainClass = null;
            else if (mainClass.length() > 200 || !CLASS_NAME.matcher(mainClass).matches()) {
                throw bad("mainClass không hợp lệ (vd. Main hoặc vn.bai1.Main)");
            }
        }
        BigDecimal maxScore = BigDecimal.TEN;
        if (has(n, "maxScore")) {
            JsonNode m = n.get("maxScore");
            if (!m.isNumber()) throw bad("maxScore phải là số trong khoảng 1–100");
            maxScore = m.decimalValue();
            if (maxScore.compareTo(BigDecimal.ONE) < 0 || maxScore.compareTo(BigDecimal.valueOf(100)) > 0) {
                throw bad("maxScore phải trong khoảng 1–100");
            }
            if (maxScore.stripTrailingZeros().scale() > 2) throw bad("maxScore tối đa 2 chữ số thập phân");
        }
        int timeLimit = 2000;
        if (has(n, "timeLimitMs")) {
            JsonNode t = n.get("timeLimitMs");
            if (!t.canConvertToInt() || !t.isIntegralNumber() || t.asInt() < 500 || t.asInt() > 10000) {
                throw bad("timeLimitMs phải là số nguyên trong khoảng 500–10000");
            }
            timeLimit = t.asInt();
        }
        CompareMode mode = CompareMode.LINES;
        String cm = text(n, "compareMode");
        if (cm != null) {
            try {
                mode = CompareMode.valueOf(cm.strip().toUpperCase());
            } catch (IllegalArgumentException e) {
                throw bad("compareMode phải là LINES, TOKENS hoặc EXACT");
            }
        }
        JsonNode ts = n.get("tests");
        if (ts == null || !ts.isArray() || ts.isEmpty()) throw bad("Cần ít nhất 1 test");
        if (ts.size() > MAX_TESTS) throw bad("Tối đa " + MAX_TESTS + " test");
        List<TestCase> tests = new ArrayList<>();
        for (int i = 0; i < ts.size(); i++) {
            JsonNode t = ts.get(i);
            String label = "Test " + (i + 1);
            if (!t.isObject()) throw bad(label + ": phải là một đối tượng JSON");
            String name = text(t, "name");
            name = name == null ? "" : name.strip();
            if (name.isEmpty() || name.length() > 60) throw bad(label + ": tên phải có 1–60 ký tự");
            String input = ioText(t, "input", label);
            String expected = ioText(t, "expected", label);
            int points = 1;
            if (has(t, "points")) {
                JsonNode p = t.get("points");
                if (!p.isIntegralNumber() || !p.canConvertToInt() || p.asInt() < 1 || p.asInt() > 100) {
                    throw bad(label + " (" + name + "): điểm phải là số nguyên 1–100");
                }
                points = p.asInt();
            }
            boolean hidden = has(t, "hidden") && t.get("hidden").asBoolean(false);
            tests.add(new TestCase(name, input, expected, points, hidden));
        }
        return new GradingConfig("JAVA", mainClass, maxScore, timeLimit, mode, List.copyOf(tests));
    }

    /** Dạng chuẩn để lưu / trả về. */
    public ObjectNode toJson() {
        ObjectNode o = MAPPER.createObjectNode();
        o.put("language", language);
        if (mainClass == null) o.putNull("mainClass");
        else o.put("mainClass", mainClass);
        o.put("maxScore", maxScore);
        o.put("timeLimitMs", timeLimitMs);
        o.put("compareMode", compareMode.name());
        ArrayNode arr = o.putArray("tests");
        for (TestCase t : tests) {
            ObjectNode x = arr.addObject();
            x.put("name", t.name());
            x.put("input", t.input());
            x.put("expected", t.expected());
            x.put("points", t.points());
            x.put("hidden", t.hidden());
        }
        return o;
    }

    private static String ioText(JsonNode t, String field, String label) {
        if (!has(t, field)) return "";
        JsonNode v = t.get(field);
        if (!v.isTextual()) throw bad(label + ": " + field + " phải là chuỗi");
        String s = v.asText();
        if (s.getBytes(StandardCharsets.UTF_8).length > MAX_IO_BYTES) throw bad(label + ": " + field + " vượt 64 KB");
        return s;
    }

    private static boolean has(JsonNode n, String f) {
        return n.has(f) && !n.get(f).isNull();
    }

    private static String text(JsonNode n, String f) {
        if (!has(n, f)) return null;
        JsonNode v = n.get(f);
        if (!v.isTextual()) throw bad(f + " phải là chuỗi");
        return v.asText();
    }

    private static ApiException bad(String msg) {
        return ApiException.badRequest(msg);
    }
}
