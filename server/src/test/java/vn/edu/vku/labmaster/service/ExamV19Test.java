package vn.edu.vku.labmaster.service;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;
import vn.edu.vku.labmaster.dto.ApiException;
import vn.edu.vku.labmaster.entity.Exam;
import vn.edu.vku.labmaster.entity.ExamSubmission;
import vn.edu.vku.labmaster.tcp.Json;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static vn.edu.vku.labmaster.service.ExamLogicTest.json;

/** v1.9 – loại câu, trọng số, ảnh, ngân hàng câu hỏi, phân tích (docs/02 Mục 4–5, docs/03 Mục 4.7). */
class ExamV19Test {

    static final String PNG = "data:image/png;base64," + Base64.getEncoder().encodeToString(new byte[]{(byte) 0x89, 'P', 'N', 'G', 1, 2, 3});

    static final String MIXED = """
            {"questions":[
              {"id":1,"question":"S","options":["A. a","B. b","C. c"],"correctAnswer":"B"},
              {"id":2,"type":"MULTIPLE","question":"M","options":["A. TCP","B. IP","C. UDP","D. ARP"],"correctAnswer":"CA","points":2},
              {"id":3,"type":"TRUE_FALSE","question":"T","correctAnswer":"A"},
              {"id":4,"type":"SHORT","question":"H","correctAnswer":["443","cổng 443"],"image":"%s"}
            ]}""".formatted(PNG);

    static Exam exam(String data, int id) {
        Exam e = new Exam();
        ReflectionTestUtils.setField(e, "id", id);
        e.setTitle("v1.9");
        e.setDurationMinutes(10);
        e.setExamData(ExamValidator.validateExamData(json(data)));
        return e;
    }

    // ------------------------------------------------------------ validator

    @Test
    void validator_cleansMixedTypes() {
        JsonNode c = ExamValidator.validateExamData(json(MIXED));
        JsonNode q = c.path("questions");
        assertThat(q.get(0).has("type")).isFalse();             // SINGLE không lưu type → đề cũ giữ nguyên
        assertThat(q.get(1).path("correctAnswer").asText()).isEqualTo("AC"); // đã sắp xếp
        assertThat(q.get(1).path("points").asDouble()).isEqualTo(2.0);
        assertThat(q.get(2).path("options").toString()).isEqualTo("[\"A. Đúng\",\"B. Sai\"]");
        assertThat(q.get(3).path("correctAnswer").isArray()).isTrue();
        assertThat(q.get(3).path("options")).isEmpty();
        assertThat(q.get(3).path("image").asText()).isEqualTo(PNG);
    }

    @Test
    void validator_oldExamUnchanged() {
        String old = """
                {"questions":[{"id":1,"question":"Q","options":["A. 1","B. 2"],"correctAnswer":"B"}]}""";
        assertThat(ExamValidator.validateExamData(json(old)).toString()).isEqualTo(json(old).toString());
    }

    @Test
    void validator_rejectsBadNewFields() {
        String[] bad = {
                "{\"questions\":[{\"id\":1,\"type\":\"ESSAY\",\"question\":\"Q\",\"correctAnswer\":\"x\"}]}",
                "{\"questions\":[{\"id\":1,\"type\":\"MULTIPLE\",\"question\":\"Q\",\"options\":[\"A. 1\",\"B. 2\"],\"correctAnswer\":\"AA\"}]}",
                "{\"questions\":[{\"id\":1,\"type\":\"MULTIPLE\",\"question\":\"Q\",\"options\":[\"A. 1\",\"B. 2\"],\"correctAnswer\":\"AC\"}]}",
                "{\"questions\":[{\"id\":1,\"type\":\"TRUE_FALSE\",\"question\":\"Q\",\"correctAnswer\":\"C\"}]}",
                "{\"questions\":[{\"id\":1,\"type\":\"SHORT\",\"question\":\"Q\",\"correctAnswer\":[]}]}",
                "{\"questions\":[{\"id\":1,\"type\":\"SHORT\",\"question\":\"Q\",\"correctAnswer\":\"   \"}]}",
                "{\"questions\":[{\"id\":1,\"question\":\"Q\",\"options\":[\"A. 1\",\"B. 2\"],\"correctAnswer\":\"A\",\"points\":0.1}]}",
                "{\"questions\":[{\"id\":1,\"question\":\"Q\",\"options\":[\"A. 1\",\"B. 2\"],\"correctAnswer\":\"A\",\"image\":\"http://x/y.png\"}]}",
                "{\"questions\":[{\"id\":1,\"question\":\"Q\",\"options\":[\"A. 1\",\"B. 2\"],\"correctAnswer\":\"A\",\"image\":\"data:image/gif;base64,R0lG\"}]}",
                "{\"pickCount\":2,\"questions\":[{\"id\":1,\"question\":\"Q\",\"options\":[\"A. 1\",\"B. 2\"],\"correctAnswer\":\"A\"}]}",
                "{\"pickCount\":0,\"questions\":[{\"id\":1,\"question\":\"Q\",\"options\":[\"A. 1\",\"B. 2\"],\"correctAnswer\":\"A\"}]}",
        };
        for (String b : bad) {
            assertThatThrownBy(() -> ExamValidator.validateExamData(json(b))).as(b).isInstanceOf(ApiException.class);
        }
    }

    @Test
    void validator_rejectsOversizeImage() {
        String big = "data:image/jpeg;base64," + Base64.getEncoder().encodeToString(new byte[ExamValidator.MAX_IMAGE_BYTES + 1]);
        assertThat(ExamValidator.imageError(big)).contains("512 KB");
        assertThat(ExamValidator.imageError(PNG)).isNull();
    }

    // ------------------------------------------------------------ payload (Zero-Knowledge)

    @Test
    void payload_hasTypePointsImage_neverAnswers() {
        Exam e = exam(MIXED, 11);
        for (int comp = 1; comp <= 20; comp++) {
            String sent = new String(Json.bytes(ExamPayloads.startExam(e, 600, comp, true)), java.nio.charset.StandardCharsets.UTF_8);
            assertThat(sent).doesNotContain("correctAnswer").doesNotContain("443");
            JsonNode qs = json(sent).path("questions");
            assertThat(qs).hasSize(4);
            for (JsonNode q : qs) {
                switch (q.path("type").asText()) {
                    case "TRUE_FALSE" -> assertThat(q.path("options").toString()).isEqualTo("[\"A. Đúng\",\"B. Sai\"]");
                    case "SHORT" -> {
                        assertThat(q.path("options")).isEmpty();
                        assertThat(q.path("image").asText()).isEqualTo(PNG);
                    }
                    case "MULTIPLE" -> assertThat(q.path("points").asDouble()).isEqualTo(2.0);
                    default -> assertThat(q.has("image")).isFalse();
                }
            }
        }
    }

    // ------------------------------------------------------------ ngân hàng câu hỏi

    static String bank(int n, int pick) {
        StringBuilder sb = new StringBuilder("{\"pickCount\":" + pick + ",\"questions\":[");
        for (int i = 1; i <= n; i++) {
            if (i > 1) sb.append(',');
            sb.append("{\"id\":").append(i).append(",\"question\":\"Q").append(i)
                    .append("\",\"options\":[\"A. a\",\"B. b\"],\"correctAnswer\":\"A\"}");
        }
        return sb.append("]}").toString();
    }

    @Test
    void bank_deterministicSubsetPerMachine_shuffleOnOrOff() {
        Exam e = exam(bank(10, 4), 21);
        Set<String> distinct = new HashSet<>();
        for (int comp = 1; comp <= 30; comp++) {
            var a = ExamShuffler.questionsFor(e.getExamData(), 21, comp, true);
            var b = ExamShuffler.questionsFor(e.getExamData(), 21, comp, true);
            var off = ExamShuffler.questionsFor(e.getExamData(), 21, comp, false);
            assertThat(a).hasSize(4).isEqualTo(b);
            Set<Long> ids = new TreeSet<>();
            a.forEach(q -> ids.add(q.path("id").asLong()));
            Set<Long> offIds = new TreeSet<>();
            off.forEach(q -> offIds.add(q.path("id").asLong()));
            assertThat(offIds).isEqualTo(ids);                    // cùng tập câu dù tắt xáo
            List<Long> offOrder = off.stream().map(q -> q.path("id").asLong()).toList();
            assertThat(offOrder).isSorted();                     // tắt xáo → thứ tự gốc
            distinct.add(ids.toString());
        }
        assertThat(distinct.size()).isGreaterThan(10);           // các máy nhận tập khác nhau
    }

    @Test
    void bank_noPickCount_orderSameAsBefore() {
        // Đề không có pickCount: thứ tự câu phải y hệt thuật toán cũ (permutation(n, seed)) – máy đang thi giữa lúc nâng cấp không bị lệch
        Exam e = exam(ExamLogicTest.EXAM5, 7);
        int[] old = ExamShuffler.permutation(5, ExamShuffler.seed(7, 3));
        var now = ExamShuffler.questionsFor(e.getExamData(), 7, 3, true);
        for (int i = 0; i < 5; i++) assertThat(now.get(i).path("id").asLong()).isEqualTo(old[i] + 1L);
    }

    // ------------------------------------------------------------ chấm điểm

    /** Thí sinh trả lời ĐÚNG theo nội dung hiển thị trên máy (đi qua đúng đường đổi chữ cái của Server). */
    static List<Map<String, Object>> answersFor(Exam e, int comp, boolean right) {
        List<Map<String, Object>> out = new ArrayList<>();
        Map<Long, JsonNode> orig = new HashMap<>();
        e.getExamData().path("questions").forEach(q -> orig.put(q.path("id").asLong(), q));
        for (var pq : ExamShuffler.publicQuestions(e.getExamData(), e.getId(), comp, true)) {
            JsonNode o = orig.get(pq.id());
            Map<String, Object> a = new LinkedHashMap<>();
            a.put("questionId", pq.id());
            if (pq.type().equals("SHORT")) {
                a.put("selected", null);
                a.put("text", right ? "  Cổng   443 " : "80");
                out.add(a);
                continue;
            }
            StringBuilder shown = new StringBuilder();
            String correct = o.path("correctAnswer").asText();
            for (char c : correct.toCharArray()) {
                String text = o.path("options").get(c - 'A').asText().substring(3);
                for (int i = 0; i < pq.options().size(); i++) {
                    if (pq.options().get(i).substring(3).equals(text)) shown.append((char) ('A' + i));
                }
            }
            String s = shown.toString();
            if (!right) s = s.length() > 1 ? s.substring(0, 1) : (s.equals("A") ? "B" : "A");
            a.put("selected", s);
            out.add(a);
        }
        return out;
    }

    /** Mô phỏng ExamService.buildSubmission (đổi chữ cái hiển thị → gốc, câu điền giữ text). */
    static JsonNode toStored(Exam e, int comp, List<Map<String, Object>> sent) {
        var arr = Json.MAPPER.createArrayNode();
        Map<Long, JsonNode> byId = new HashMap<>();
        ExamShuffler.questionsFor(e.getExamData(), e.getId(), comp, true).forEach(q -> byId.put(q.path("id").asLong(), q));
        for (var a : sent) {
            long qid = ((Number) a.get("questionId")).longValue();
            JsonNode q = byId.get(qid);
            var o = arr.addObject();
            o.put("questionId", qid);
            if (a.containsKey("text")) {
                o.putNull("selected");
                o.put("text", ((String) a.get("text")).trim());
            } else {
                o.put("selected", ExamShuffler.toOriginalSelection(q, e.getId(), comp, (String) a.get("selected"), true));
            }
        }
        return arr;
    }

    @Test
    void scoring_weightedAllTypes_acrossMachines() {
        Exam e = exam(MIXED, 31);
        for (int comp = 1; comp <= 25; comp++) {
            var mine = ExamShuffler.questionsFor(e.getExamData(), 31, comp, true);
            var full = ExamScoring.score(mine, toStored(e, comp, answersFor(e, comp, true)));
            assertThat(full.correctCount()).isEqualTo(4);
            assertThat(full.score()).isEqualByComparingTo("10.00");
            var none = ExamScoring.score(mine, toStored(e, comp, answersFor(e, comp, false)));
            assertThat(none.correctCount()).isZero();
            assertThat(none.score()).isEqualByComparingTo("0.00");
        }
    }

    @Test
    void scoring_multipleIsAllOrNothing_andWeighted() {
        JsonNode data = ExamValidator.validateExamData(json(MIXED));
        // Chỉ đúng câu MULTIPLE (2 điểm) trên tổng 5 điểm → 4.00
        JsonNode ans = json("[{\"questionId\":2,\"selected\":\"AC\"},{\"questionId\":4,\"selected\":null,\"text\":\"\"}]");
        var r = ExamScoring.score(data, ans);
        assertThat(r.correctCount()).isEqualTo(1);
        assertThat(r.score()).isEqualByComparingTo("4.00");
        // Thiếu 1 đáp án → sai cả câu
        assertThat(ExamScoring.score(data, json("[{\"questionId\":2,\"selected\":\"A\"}]")).score()).isEqualByComparingTo("0.00");
        // Thừa 1 đáp án → sai cả câu
        assertThat(ExamScoring.score(data, json("[{\"questionId\":2,\"selected\":\"ABC\"}]")).score()).isEqualByComparingTo("0.00");
    }

    @Test
    void scoring_shortNormalization() {
        JsonNode data = ExamValidator.validateExamData(json(MIXED));
        JsonNode q = data.path("questions").get(3);
        for (String ok : new String[]{"443", " 443 ", "CỔNG 443", "cổng    443"}) {
            assertThat(ExamScoring.isCorrect(q, json("{\"text\":\"" + ok + "\"}"))).as(ok).isTrue();
        }
        for (String bad : new String[]{"4 4 3", "cong 443", "", "80"}) {
            assertThat(ExamScoring.isCorrect(q, json("{\"text\":\"" + bad + "\"}"))).as(bad).isFalse();
        }
    }

    @Test
    void selection_mapsAndSortsMultiLetters() {
        Exam e = exam(MIXED, 41);
        JsonNode q = e.getExamData().path("questions").get(1);
        int[] perm = ExamShuffler.optionPermutation(41, 5, 2, 4);
        // vị trí hiển thị 0 và 1 → chữ cái gốc tương ứng, đã sắp xếp
        String expect = new TreeSet<>(List.of((char) ('A' + perm[0]), (char) ('A' + perm[1]))).stream()
                .map(String::valueOf).reduce("", String::concat);
        assertThat(ExamShuffler.toOriginalSelection(q, 41, 5, "BA", true)).isEqualTo(expect);
        assertThat(ExamShuffler.toOriginalSelection(q, 41, 5, "", true)).isNull();
        assertThat(ExamShuffler.toOriginalSelection(q, 41, 5, "BA", false)).isEqualTo("AB");
        JsonNode tf = e.getExamData().path("questions").get(2);
        assertThat(ExamShuffler.toOriginalSelection(tf, 41, 5, "B", true)).isEqualTo("B"); // Đúng/Sai không xáo
    }

    // ------------------------------------------------------------ phân tích

    static ExamSubmission sub(Exam e, int comp, JsonNode stored, String code, LocalDateTime at) {
        var mine = ExamShuffler.questionsFor(e.getExamData(), e.getId(), comp, true);
        var r = ExamScoring.score(mine, stored);
        ExamSubmission s = new ExamSubmission();
        s.setExamId(e.getId());
        s.setComputerId(comp);
        s.setStudentCode(code);
        s.setStudentName("SV " + code);
        s.setAnswersPayload(stored);
        s.setCorrectCount(r.correctCount());
        s.setTotalQuestions(r.totalQuestions());
        s.setScore(r.score());
        ReflectionTestUtils.setField(s, "submittedAt", at);
        return s;
    }

    @Test
    void analytics_summaryHistogramQuestionsRows() {
        Exam e = exam(MIXED, 51);
        LocalDateTime t0 = LocalDateTime.of(2026, 11, 28, 8, 0);
        e.setStartedAt(t0);
        List<ExamSubmission> subs = List.of(
                sub(e, 1, toStored(e, 1, answersFor(e, 1, true)), "A1", t0.plusSeconds(300)),
                sub(e, 2, toStored(e, 2, answersFor(e, 2, false)), "A2", t0.plusSeconds(500)),
                sub(e, 3, json("[{\"questionId\":2,\"selected\":\"AC\"}]"), "A3", t0.plusSeconds(400)));
        var a = ExamAnalyticsCalculator.compute(e, subs, c -> "PC" + c);
        assertThat(a.submissions()).isEqualTo(3);
        assertThat(a.maxPoints()).isEqualTo(5.0);
        assertThat(a.maxScore()).isEqualByComparingTo("10.00");
        assertThat(a.minScore()).isEqualByComparingTo("0.00");
        assertThat(a.medianScore()).isEqualByComparingTo("4.00");
        assertThat(a.avgDurationSeconds()).isEqualTo(400);
        assertThat(a.histogram()).hasSize(10);
        assertThat(a.histogram().get(9).count()).isEqualTo(1);  // 10 điểm rơi vào [9,10]
        assertThat(a.histogram().get(0).count()).isEqualTo(1);
        assertThat(a.histogram().get(4).count()).isEqualTo(1);
        // Sắp xếp khó nhất trước
        for (int i = 1; i < a.questions().size(); i++) {
            assertThat(a.questions().get(i).correctRate()).isGreaterThanOrEqualTo(a.questions().get(i - 1).correctRate());
        }
        var multi = a.questions().stream().filter(q -> q.id() == 2).findFirst().orElseThrow();
        assertThat(multi.attempts()).isEqualTo(3);
        assertThat(multi.correct()).isEqualTo(2);
        assertThat(multi.distribution()).containsKeys("A", "B", "C", "D");
        var shortQ = a.questions().stream().filter(q -> q.id() == 4).findFirst().orElseThrow();
        assertThat(shortQ.blank()).isEqualTo(1);
        assertThat(shortQ.topAnswers()).extracting(t -> t.text()).containsExactly("80");
        assertThat(shortQ.distribution()).isEmpty();
        var row1 = a.rows().get(0);
        assertThat(row1.computerName()).isEqualTo("PC1");
        assertThat(row1.durationSeconds()).isEqualTo(300L);
        assertThat(row1.answers().get("4").value()).isEqualTo("Cổng   443");
        assertThat(row1.answers().get("4").correct()).isTrue();
        assertThat(a.rows().get(2).answers().get("1").value()).isNull();
    }

    @Test
    void analytics_emptyAndBank() {
        Exam e = exam(bank(10, 3), 61);
        var empty = ExamAnalyticsCalculator.compute(e, List.of(), c -> "x");
        assertThat(empty.submissions()).isZero();
        assertThat(empty.avgScore()).isEqualByComparingTo(BigDecimal.ZERO);
        assertThat(empty.rows()).isEmpty();
        var a = ExamAnalyticsCalculator.compute(e, List.of(sub(e, 4, json("[]"), "B1", null)), c -> "x");
        assertThat(a.rows().get(0).answers()).hasSize(3);       // chỉ các câu máy đó nhận
        assertThat(a.maxPoints()).isEqualTo(3.0);
        assertThat(a.questions().stream().mapToInt(q -> q.attempts()).sum()).isEqualTo(3);
        assertThat(a.questions().get(a.questions().size() - 1).attempts()).isZero(); // câu không ai nhận → cuối
    }
}
