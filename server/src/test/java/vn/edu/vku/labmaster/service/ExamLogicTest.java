package vn.edu.vku.labmaster.service;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;
import vn.edu.vku.labmaster.dto.ApiException;
import vn.edu.vku.labmaster.entity.Exam;
import vn.edu.vku.labmaster.tcp.Json;

import java.math.BigDecimal;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** Chấm điểm (docs/02 Mục 5), validator (docs/02 Mục 4), Zero-Knowledge (docs/07 Mục 3). */
class ExamLogicTest {

    static final String EXAM5 = """
            {"questions":[
              {"id":1,"question":"Q1","options":["A. a","B. b","C. c"],"correctAnswer":"B"},
              {"id":2,"question":"Q2","options":["A. a","B. b"],"correctAnswer":"A"},
              {"id":3,"question":"Q3","options":["A. a","B. b","C. c","D. d"],"correctAnswer":"D"},
              {"id":4,"question":"Q4","options":["A. a","B. b"],"correctAnswer":"B"},
              {"id":5,"question":"Q5","options":["A. a","B. b","C. c"],"correctAnswer":"C"}
            ]}""";

    static JsonNode json(String s) {
        try {
            return Json.MAPPER.readTree(s);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    @Test
    void fourOfFiveCorrect_is8() {
        var r = ExamScoring.score(json(EXAM5), json("""
                [{"questionId":1,"selected":"B"},{"questionId":2,"selected":"A"},{"questionId":3,"selected":"D"},
                 {"questionId":4,"selected":"B"},{"questionId":5,"selected":"A"}]"""));
        assertThat(r.correctCount()).isEqualTo(4);
        assertThat(r.totalQuestions()).isEqualTo(5);
        assertThat(r.score()).isEqualByComparingTo(new BigDecimal("8.00"));
    }

    @Test
    void blankAndMissingAndUnknownQuestion() {
        var r = ExamScoring.score(json(EXAM5), json("""
                [{"questionId":1,"selected":null},{"questionId":2,"selected":"A"},{"questionId":99,"selected":"A"}]"""));
        assertThat(r.correctCount()).isEqualTo(1);
        assertThat(r.score()).isEqualByComparingTo("2.00");
    }

    @Test
    void duplicateAnswers_onlyFirstCounts() {
        var r = ExamScoring.score(json(EXAM5), json("""
                [{"questionId":1,"selected":"A"},{"questionId":1,"selected":"B"},{"questionId":1,"selected":"C"},
                 {"questionId":1,"selected":"D"}]"""));
        assertThat(r.correctCount()).isZero();
        assertThat(r.score()).isLessThanOrEqualTo(BigDecimal.TEN);
    }

    @Test
    void roundingTwoDecimals() {
        String three = """
                {"questions":[{"id":1,"question":"a","options":["A. x","B. y"],"correctAnswer":"A"},
                {"id":2,"question":"b","options":["A. x","B. y"],"correctAnswer":"A"},
                {"id":3,"question":"c","options":["A. x","B. y"],"correctAnswer":"A"}]}""";
        var r = ExamScoring.score(json(three), json("[{\"questionId\":1,\"selected\":\"A\"}]"));
        assertThat(r.score()).isEqualByComparingTo("3.33");
    }

    @Test
    void startExamPayload_neverContainsCorrectAnswer() {
        Exam e = new Exam();
        ReflectionTestUtils.setField(e, "id", 7);
        e.setTitle("Kiểm tra 15p");
        e.setDurationMinutes(15);
        e.setExamData(json(EXAM5));
        String sent = new String(Json.bytes(ExamPayloads.startExam(e, 900)));
        assertThat(sent).doesNotContain("correctAnswer");
        JsonNode node = json(sent);
        assertThat(node.path("examId").asInt()).isEqualTo(7);
        assertThat(node.path("remainingSeconds").asInt()).isEqualTo(900);
        assertThat(node.path("questions")).hasSize(5);
        assertThat(node.path("questions").get(0).fieldNames()).toIterable().containsExactlyInAnyOrder("id", "question", "options", "type", "points");
    }

    @Test
    void validator_acceptsValidAndStripsExtraFields() {
        var clean = ExamValidator.validateExamData(json("""
                {"questions":[{"id":1,"question":"Q","options":["A. 1","B. 2"],"correctAnswer":"B","hint":"x"}]}"""));
        assertThat(clean.toString()).doesNotContain("hint");
    }

    @Test
    void validator_rejectsInvalid() {
        assertThatThrownBy(() -> ExamValidator.validateHeader("", 15)).isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> ExamValidator.validateHeader("T", 0)).isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> ExamValidator.validateHeader("T", 301)).isInstanceOf(ApiException.class);
        String[] bad = {
                "{\"questions\":[]}",
                "{\"questions\":[{\"id\":1,\"question\":\"Q\",\"options\":[\"A. 1\"],\"correctAnswer\":\"A\"}]}",
                "{\"questions\":[{\"id\":1,\"question\":\"Q\",\"options\":[\"A. 1\",\"C. 2\"],\"correctAnswer\":\"A\"}]}",
                "{\"questions\":[{\"id\":1,\"question\":\"Q\",\"options\":[\"A. 1\",\"B. 2\"],\"correctAnswer\":\"C\"}]}",
                "{\"questions\":[{\"id\":1,\"question\":\"Q\",\"options\":[\"A. 1\",\"B. 2\"],\"correctAnswer\":\"a\"}]}",
                "{\"questions\":[{\"id\":0,\"question\":\"Q\",\"options\":[\"A. 1\",\"B. 2\"],\"correctAnswer\":\"A\"}]}",
                "{\"questions\":[{\"id\":1,\"question\":\"Q\",\"options\":[\"A. 1\",\"B. 2\"],\"correctAnswer\":\"A\"},"
                        + "{\"id\":1,\"question\":\"Q2\",\"options\":[\"A. 1\",\"B. 2\"],\"correctAnswer\":\"A\"}]}",
                "{\"questions\":[{\"id\":1,\"question\":\"  \",\"options\":[\"A. 1\",\"B. 2\"],\"correctAnswer\":\"A\"}]}",
        };
        for (String b : bad) {
            assertThatThrownBy(() -> ExamValidator.validateExamData(json(b))).as(b).isInstanceOf(ApiException.class);
        }
    }

    @Test
    void shortAnswer_decomposedVietnamese_matchesComposedKey() {
        // v1.19: đáp án "Hà Nội" (NFC); thí sinh gõ bằng bộ gõ "Unicode tổ hợp" → dấu rời (NFD), nhìn giống hệt
        JsonNode q = json("{\"id\":1,\"type\":\"SHORT\",\"question\":\"Thủ đô?\",\"correctAnswer\":[\"Hà Nội\"]}");
        String typed = "Hà  Nội ";
        var ans = Json.MAPPER.createObjectNode().put("questionId", 1).put("text", typed);
        assertThat(ExamScoring.isCorrect(q, ans)).isTrue();
        assertThat(ExamScoring.normalize(typed)).isEqualTo(ExamScoring.normalize("Hà Nội"));
    }
}
