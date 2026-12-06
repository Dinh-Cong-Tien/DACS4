package vn.edu.vku.labmaster.service;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static vn.edu.vku.labmaster.service.ExamLogicTest.json;

/**
 * v1.17 – test HỒI QUY: kết quả xáo / rút câu của đề cũ (v1.9, không có {@code sections} / {@code variants}) phải
 * giữ NGUYÊN từng byte sau khi đổi computerId → seedKey. Các giá trị dưới đây được ghi lại từ bản v1.16 TRƯỚC khi sửa
 * ExamShuffler – không được sửa cho khớp code mới.
 */
class ExamV117RegressionTest {

    static String exam(boolean pick) {
        StringBuilder b = new StringBuilder(pick ? "{\"pickCount\":4,\"questions\":[" : "{\"questions\":[");
        for (int i = 1; i <= 9; i++) {
            if (i > 1) b.append(',');
            b.append("{\"id\":").append(i * 10).append(",\"question\":\"Q").append(i)
                    .append("\",\"options\":[\"A. a\",\"B. b\",\"C. c\",\"D. d\"],\"correctAnswer\":\"A\"}");
        }
        return b.append("]}").toString();
    }

    static final JsonNode PICK = json(exam(true));
    static final JsonNode PLAIN = json(exam(false));

    static List<String> ids(JsonNode data, int comp, boolean shuffle) {
        return ExamShuffler.questionsFor(data, 13, comp, shuffle).stream().map(q -> q.path("id").asText()).toList();
    }

    @Test
    void pickCountExam_questionSetsPinned() {
        Map<Integer, List<String>> shuffled = Map.of(
                1, List.of("20", "70", "30", "40"), 2, List.of("80", "20", "10", "40"),
                7, List.of("10", "90", "70", "80"), 40, List.of("70", "60", "90", "40"));
        Map<Integer, List<String>> unshuffled = Map.of(
                1, List.of("20", "30", "40", "70"), 2, List.of("10", "20", "40", "80"),
                7, List.of("10", "70", "80", "90"), 40, List.of("40", "60", "70", "90"));
        shuffled.forEach((c, want) -> assertThat(ids(PICK, c, true)).as("c=" + c).isEqualTo(want));
        unshuffled.forEach((c, want) -> assertThat(ids(PICK, c, false)).as("c=" + c).isEqualTo(want));
    }

    @Test
    void plainExam_orderPinned() {
        assertThat(ids(PLAIN, 1, true)).containsExactly("20", "70", "30", "40", "50", "10", "90", "60", "80");
        assertThat(ids(PLAIN, 2, true)).containsExactly("80", "20", "10", "40", "50", "70", "60", "30", "90");
        assertThat(ids(PLAIN, 7, true)).containsExactly("10", "90", "70", "80", "20", "60", "30", "50", "40");
        assertThat(ids(PLAIN, 40, true)).containsExactly("70", "60", "90", "40", "50", "10", "20", "80", "30");
        for (int c : new int[]{1, 2, 7, 40}) {
            assertThat(ids(PLAIN, c, false)).containsExactly("10", "20", "30", "40", "50", "60", "70", "80", "90");
        }
    }

    @Test
    void plainExam_optionOrderPinned() {
        assertThat(opts(1)).containsExactly(
                "20:A. d|B. b|C. c|D. a", "70:A. d|B. a|C. b|D. c", "30:A. c|B. d|C. a|D. b", "40:A. d|B. a|C. b|D. c",
                "50:A. d|B. a|C. c|D. b", "10:A. c|B. b|C. d|D. a", "90:A. c|B. b|C. d|D. a", "60:A. b|B. a|C. c|D. d",
                "80:A. b|B. a|C. d|D. c");
        assertThat(opts(40)).containsExactly(
                "70:A. b|B. c|C. d|D. a", "60:A. c|B. d|C. b|D. a", "90:A. a|B. c|C. b|D. d", "40:A. c|B. a|C. b|D. d",
                "50:A. b|B. c|C. a|D. d", "10:A. b|B. c|C. a|D. d", "20:A. c|B. d|C. b|D. a", "80:A. b|B. a|C. d|D. c",
                "30:A. a|B. d|C. b|D. c");
    }

    static List<String> opts(int comp) {
        return ExamShuffler.publicQuestions(PLAIN, 13, comp, true).stream()
                .map(q -> q.id() + ":" + String.join("|", q.options())).toList();
    }

    @Test
    void validator_oldExamsCleanOutputUnchanged() {
        assertThat(ExamValidator.validateExamData(PICK).toString()).isEqualTo(PICK.toString());
        assertThat(ExamValidator.validateExamData(PLAIN).toString()).isEqualTo(PLAIN.toString());
    }
}
