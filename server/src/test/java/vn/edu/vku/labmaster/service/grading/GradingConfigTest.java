package vn.edu.vku.labmaster.service.grading;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import vn.edu.vku.labmaster.dto.ApiException;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** v1.16 – kiểm tra cấu hình chấm + 3 kiểu so đầu ra. */
class GradingConfigTest {

    static final ObjectMapper M = new ObjectMapper();

    static JsonNode json(String s) throws Exception {
        return M.readTree(s.replace('\'', '"'));
    }

    static void bad(String cfg, String message) throws Exception {
        JsonNode n = json(cfg);
        assertThatThrownBy(() -> GradingConfig.parse(n)).isInstanceOfSatisfying(ApiException.class, e -> {
            assertThat(e.error()).isEqualTo("VALIDATION_ERROR");
            assertThat(e.getMessage()).isEqualTo(message);
        });
    }

    @Test
    void defaults_andCanonicalJson() throws Exception {
        GradingConfig c = GradingConfig.parse(json("{'tests':[{'name':' Ví dụ 1 ','input':'3 4\\n','expected':'7\\n'}]}"));
        assertThat(c.maxScore()).isEqualByComparingTo("10");
        assertThat(c.timeLimitMs()).isEqualTo(2000);
        assertThat(c.compareMode()).isEqualTo(GradingConfig.CompareMode.LINES);
        assertThat(c.mainClass()).isNull();
        assertThat(c.tests().get(0).name()).isEqualTo("Ví dụ 1");
        assertThat(c.tests().get(0).points()).isEqualTo(1);
        JsonNode out = c.toJson();
        assertThat(out.get("language").asText()).isEqualTo("JAVA");
        assertThat(out.get("mainClass").isNull()).isTrue();
        assertThat(out.get("tests").get(0).get("hidden").asBoolean()).isFalse();
        assertThat(GradingConfig.parse(out)).isEqualTo(c); // khứ hồi
        assertThat(GradingConfig.parse(null)).isNull();
        assertThat(GradingConfig.parse(M.nullNode())).isNull();
    }

    @Test
    void validationMessages() throws Exception {
        String t = "'tests':[{'name':'a','expected':'1'}]";
        bad("{'language':'PYTHON'," + t + "}", "Chỉ hỗ trợ ngôn ngữ JAVA");
        bad("{'maxScore':0," + t + "}", "maxScore phải trong khoảng 1–100");
        bad("{'maxScore':101," + t + "}", "maxScore phải trong khoảng 1–100");
        bad("{'maxScore':'10'," + t + "}", "maxScore phải là số trong khoảng 1–100");
        bad("{'timeLimitMs':499," + t + "}", "timeLimitMs phải là số nguyên trong khoảng 500–10000");
        bad("{'timeLimitMs':10001," + t + "}", "timeLimitMs phải là số nguyên trong khoảng 500–10000");
        bad("{'compareMode':'FUZZY'," + t + "}", "compareMode phải là LINES, TOKENS hoặc EXACT");
        bad("{'mainClass':'1Main'," + t + "}", "mainClass không hợp lệ (vd. Main hoặc vn.bai1.Main)");
        bad("{'tests':[]}", "Cần ít nhất 1 test");
        bad("{}", "Cần ít nhất 1 test");
        bad("{'tests':[{'name':''}]}", "Test 1: tên phải có 1–60 ký tự");
        bad("{'tests':[{'name':'a'},{'name':'" + "x".repeat(61) + "'}]}", "Test 2: tên phải có 1–60 ký tự");
        bad("{'tests':[{'name':'a','points':0}]}", "Test 1 (a): điểm phải là số nguyên 1–100");
        bad("{'tests':[{'name':'a','points':101}]}", "Test 1 (a): điểm phải là số nguyên 1–100");
        bad("{'tests':[{'name':'a','input':5}]}", "Test 1: input phải là chuỗi");
        bad("{'tests':[{'name':'a','expected':'" + "x".repeat(64 * 1024 + 1) + "'}]}", "Test 1: expected vượt 64 KB");
        StringBuilder many = new StringBuilder("{'tests':[");
        for (int i = 0; i < 51; i++) many.append(i == 0 ? "" : ",").append("{'name':'t").append(i).append("'}");
        bad(many.append("]}").toString(), "Tối đa 50 test");
        bad("[1]", "Cấu hình chấm phải là một đối tượng JSON");
    }

    @Test
    void compareModes() {
        // LINES: bỏ khoảng trắng cuối dòng + dòng trống cuối, chuẩn hóa \r\n
        assertThat(OutputComparator.matches(GradingConfig.CompareMode.LINES, "7  \r\n\r\n\n", "7\n")).isTrue();
        assertThat(OutputComparator.matches(GradingConfig.CompareMode.LINES, "1 2\n3", "1 2\n3\n")).isTrue();
        assertThat(OutputComparator.matches(GradingConfig.CompareMode.LINES, " 7\n", "7\n")).isFalse(); // khoảng trắng đầu dòng có nghĩa
        assertThat(OutputComparator.matches(GradingConfig.CompareMode.LINES, "1\n\n2", "1\n2")).isFalse(); // dòng trống giữa
        // TOKENS: chỉ so các từ
        assertThat(OutputComparator.matches(GradingConfig.CompareMode.TOKENS, "1   2\n\n3\t", "1 2 3")).isTrue();
        assertThat(OutputComparator.matches(GradingConfig.CompareMode.TOKENS, "1 2", "1 2 3")).isFalse();
        assertThat(OutputComparator.matches(GradingConfig.CompareMode.TOKENS, "", "  \n")).isTrue();
        // EXACT: từng ký tự (chỉ chuẩn hóa xuống dòng)
        assertThat(OutputComparator.matches(GradingConfig.CompareMode.EXACT, "7\r\n", "7\n")).isTrue();
        assertThat(OutputComparator.matches(GradingConfig.CompareMode.EXACT, "7 \n", "7\n")).isFalse();
        assertThat(OutputComparator.matches(GradingConfig.CompareMode.EXACT, "7", "7\n")).isFalse();
    }

    @Test
    void score_roundsTwoDecimals() {
        assertThat(JavaGrader.score(java.math.BigDecimal.TEN, 1, 3)).isEqualByComparingTo("3.33");
        assertThat(JavaGrader.score(java.math.BigDecimal.TEN, 2, 3)).isEqualByComparingTo("6.67");
        assertThat(JavaGrader.score(java.math.BigDecimal.valueOf(100), 0, 3)).isEqualByComparingTo("0");
    }
}
