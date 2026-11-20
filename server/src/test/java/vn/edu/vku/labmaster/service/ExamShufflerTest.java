package vn.edu.vku.labmaster.service;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;

import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;

/** Fisher–Yates tất định theo (examId, computerId) – docs/05 Mục 5. */
class ExamShufflerTest {

    static final JsonNode EXAM = ExamLogicTest.json(ExamLogicTest.EXAM5);

    @Test
    void sameMachine_sameOrder_acrossCalls() {
        var a = ExamShuffler.publicQuestions(EXAM, 7, 12);
        var b = ExamShuffler.publicQuestions(EXAM, 7, 12);
        assertThat(a).isEqualTo(b); // reconnect / Server restart → cùng thứ tự, đáp án đang chọn vẫn khớp
    }

    @Test
    void differentMachines_usuallyDifferentOrder() {
        Set<String> orders = new HashSet<>();
        for (int c = 1; c <= 40; c++) {
            orders.add(ExamShuffler.publicQuestions(EXAM, 7, c).stream().map(q -> String.valueOf(q.id())).toList().toString());
        }
        assertThat(orders.size()).isGreaterThan(20); // 5! = 120 hoán vị, 40 máy
    }

    @Test
    void everyQuestionAndOptionKept_lettersRelabelled_noAnswerLeak() {
        var qs = ExamShuffler.publicQuestions(EXAM, 3, 5);
        assertThat(qs).extracting(ExamPayloads.ExamQuestionPublic::id).containsExactlyInAnyOrder(1L, 2L, 3L, 4L, 5L);
        for (var q : qs) {
            for (int i = 0; i < q.options().size(); i++) {
                assertThat(q.options().get(i)).startsWith((char) ('A' + i) + ". ");
            }
        }
        assertThat(qs.toString()).doesNotContain("correctAnswer");
    }

    @Test
    void choosingTheShownCorrectOption_mapsBackToOriginalCorrectLetter() {
        // Với MỌI máy: chọn đúng phương án có nội dung đúng trên màn hình → quy đổi ra đúng correctAnswer gốc
        for (int computer = 1; computer <= 30; computer++) {
            var qs = ExamShuffler.publicQuestions(EXAM, 9, computer);
            for (var q : qs) {
                JsonNode orig = findQuestion(q.id());
                String correct = orig.path("correctAnswer").asText();
                String correctText = orig.path("options").get(correct.charAt(0) - 'A').asText().substring(3);
                int shownPos = -1;
                for (int i = 0; i < q.options().size(); i++) {
                    if (q.options().get(i).substring(3).equals(correctText)) shownPos = i;
                }
                String shownLetter = String.valueOf((char) ('A' + shownPos));
                assertThat(ExamShuffler.toOriginalLetter(EXAM, 9, computer, q.id(), shownLetter)).isEqualTo(correct);
            }
        }
    }

    @Test
    void fisherYates_isUniform() {
        // 3 phần tử → 6 hoán vị, mỗi hoán vị ≈ 1/6 (kiểm tra χ² thô: lệch < 10%)
        Map<String, Integer> freq = new HashMap<>();
        int n = 60_000;
        for (int s = 0; s < n; s++) {
            freq.merge(Arrays.toString(ExamShuffler.permutation(3, ExamShuffler.mix(s))), 1, Integer::sum);
        }
        assertThat(freq).hasSize(6);
        freq.values().forEach(v -> assertThat(Math.abs(v - n / 6.0) / (n / 6.0)).isLessThan(0.10));
    }

    @Test
    void outOfRangeLetter_returnedUnchanged() {
        assertThat(ExamShuffler.toOriginalLetter(EXAM, 1, 1, 2, "F")).isEqualTo("F");
        assertThat(ExamShuffler.toOriginalLetter(EXAM, 1, 1, 99, "A")).isEqualTo("A");
    }

    private static JsonNode findQuestion(long id) {
        for (JsonNode q : EXAM.path("questions")) if (q.path("id").asLong() == id) return q;
        throw new IllegalArgumentException();
    }
}
