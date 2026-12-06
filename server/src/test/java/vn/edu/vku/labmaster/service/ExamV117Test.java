package vn.edu.vku.labmaster.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;
import vn.edu.vku.labmaster.dto.ApiException;
import vn.edu.vku.labmaster.dto.ExamDtos.MatrixRow;
import vn.edu.vku.labmaster.entity.Exam;
import vn.edu.vku.labmaster.entity.ExamSubmission;
import vn.edu.vku.labmaster.entity.QuestionBankItem;
import vn.edu.vku.labmaster.tcp.Json;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static vn.edu.vku.labmaster.service.ExamLogicTest.json;

/** v1.17 – validator, seedKey + sections, mã đề theo chỗ ngồi, thống kê, phân tích, ma trận đề (hàm thuần, không DB). */
class ExamV117Test {

    // ------------------------------------------------------------------ dữ liệu mẫu

    /** Đề 30 câu: id 1..30, topic T1 (1–10), T2 (11–20), T3 (21–30 – không thuộc phần nào trong SECTIONS). */
    static ObjectNode pool(int n) {
        ObjectNode root = JsonNodeFactory.instance.objectNode();
        ArrayNode qs = root.putArray("questions");
        for (int i = 1; i <= n; i++) {
            ObjectNode q = qs.addObject();
            q.put("id", i);
            q.put("question", "Q" + i);
            q.putArray("options").add("A. a" + i).add("B. b" + i).add("C. c" + i).add("D. d" + i);
            q.put("correctAnswer", "A");
            q.put("bankId", 800 + i);
            q.put("topic", i <= 10 ? "T1" : i <= 20 ? "T2" : "T3");
            q.put("difficulty", i % 2 == 0 ? "EASY" : "HARD");
        }
        return root;
    }

    static ObjectNode withSections(ObjectNode root) {
        ArrayNode secs = root.putArray("sections");
        ObjectNode a = secs.addObject();
        a.put("name", "T1");
        a.put("pick", 3);
        ArrayNode ia = a.putArray("questionIds");
        for (int i = 1; i <= 10; i++) ia.add(i);
        ObjectNode b = secs.addObject();
        b.put("name", "T2");
        b.put("pick", 2);
        ArrayNode ib = b.putArray("questionIds");
        for (int i = 11; i <= 20; i++) ib.add(i);
        return root;
    }

    static Exam exam(JsonNode data, int id) {
        Exam e = new Exam();
        ReflectionTestUtils.setField(e, "id", id);
        e.setTitle("Giữa kỳ");
        e.setDurationMinutes(30);
        e.setRoomId(1);
        e.setExamData(ExamValidator.validateExamData(data));
        return e;
    }

    // ------------------------------------------------------------------ validator

    @Test
    void validator_keepsNewFields_inOrderAfterQuestions() {
        ObjectNode d = withSections(pool(30));
        d.putObject("variants").put("count", 4);
        d.putObject("source").put("type", "BANK").putArray("matrix").addObject().put("topic", "T1").put("count", 3);
        JsonNode c = ExamValidator.validateExamData(d);
        List<String> keys = new ArrayList<>();
        c.fieldNames().forEachRemaining(keys::add);
        assertThat(keys).containsExactly("questions", "sections", "variants", "source");
        assertThat(c.at("/questions/0/bankId").asInt()).isEqualTo(801);
        assertThat(c.at("/questions/0/topic").asText()).isEqualTo("T1");
        assertThat(c.at("/questions/1/difficulty").asText()).isEqualTo("EASY");
        assertThat(c.at("/variants/assignment").asText()).isEqualTo("SEAT");
        assertThat(c.at("/sections/1/pick").asInt()).isEqualTo(2);
        assertThat(c.at("/source/matrix/0/difficulty").isNull()).isTrue();
    }

    @Test
    void validator_rejectsBadSectionsVariantsAndBankFields() {
        List<JsonNode> bad = new ArrayList<>();
        ObjectNode both = withSections(pool(30));
        both.put("pickCount", 5);
        bad.add(both);
        ObjectNode missingId = withSections(pool(30));
        ((ArrayNode) missingId.at("/sections/0/questionIds")).add(99);
        bad.add(missingId);
        ObjectNode dupAcross = withSections(pool(30));
        ((ArrayNode) dupAcross.at("/sections/1/questionIds")).add(1);
        bad.add(dupAcross);
        ObjectNode pickTooBig = withSections(pool(30));
        ((ObjectNode) pickTooBig.at("/sections/0")).put("pick", 11);
        bad.add(pickTooBig);
        ObjectNode pickZero = withSections(pool(30));
        ((ObjectNode) pickZero.at("/sections/0")).put("pick", 0);
        bad.add(pickZero);
        ObjectNode emptyIds = withSections(pool(30));
        ((ObjectNode) emptyIds.at("/sections/0")).putArray("questionIds");
        bad.add(emptyIds);
        ObjectNode noName = withSections(pool(30));
        ((ObjectNode) noName.at("/sections/0")).put("name", " ");
        bad.add(noName);
        ObjectNode emptySections = pool(5);
        emptySections.putArray("sections");
        bad.add(emptySections);
        for (int k : new int[]{1, 9}) {
            ObjectNode v = pool(5);
            v.putObject("variants").put("count", k);
            bad.add(v);
        }
        ObjectNode assign = pool(5);
        assign.putObject("variants").put("count", 3).put("assignment", "RANDOM");
        bad.add(assign);
        ObjectNode badBank = pool(5);
        ((ObjectNode) badBank.at("/questions/0")).put("bankId", -1);
        bad.add(badBank);
        ObjectNode badDiff = pool(5);
        ((ObjectNode) badDiff.at("/questions/0")).put("difficulty", "VERY_HARD");
        bad.add(badDiff);
        ObjectNode badTopic = pool(5);
        ((ObjectNode) badTopic.at("/questions/0")).put("topic", "x".repeat(101));
        bad.add(badTopic);
        for (JsonNode b : bad) {
            assertThatThrownBy(() -> ExamValidator.validateExamData(b)).as(b.toString().substring(0, 80))
                    .isInstanceOf(ApiException.class);
        }
    }

    @Test
    void validator_poolLimit500_onlyWithSectionsOrPickCount_sumPickMax100() {
        assertThatThrownBy(() -> ExamValidator.validateExamData(pool(101))).isInstanceOf(ApiException.class);
        ObjectNode p = pool(500);
        p.put("pickCount", 100);
        assertThat(ExamValidator.validateExamData(p).path("questions").size()).isEqualTo(500);
        ObjectNode p101 = pool(500);
        p101.put("pickCount", 101);
        assertThatThrownBy(() -> ExamValidator.validateExamData(p101)).isInstanceOf(ApiException.class);
        ObjectNode p501 = pool(501);
        p501.put("pickCount", 10);
        assertThatThrownBy(() -> ExamValidator.validateExamData(p501)).isInstanceOf(ApiException.class);
        // Σpick > 100
        ObjectNode big = pool(300);
        ArrayNode secs = big.putArray("sections");
        for (int s = 0; s < 3; s++) {
            ObjectNode sec = secs.addObject();
            sec.put("name", "P" + s);
            sec.put("pick", s == 2 ? 41 : 30);
            ArrayNode ids = sec.putArray("questionIds");
            for (int i = 1; i <= 100; i++) ids.add(s * 100 + i);
        }
        assertThatThrownBy(() -> ExamValidator.validateExamData(big)).isInstanceOf(ApiException.class);
        ((ObjectNode) big.at("/sections/2")).put("pick", 40);
        assertThat(ExamValidator.validateExamData(big).path("sections").size()).isEqualTo(3);
    }

    // ------------------------------------------------------------------ shuffler: sections + seedKey

    @Test
    void sections_eachMachineGetsPickFromEachSection_deterministic_noUnsectionedQuestion() {
        Exam e = exam(withSections(pool(30)), 9);
        Set<String> sets = new HashSet<>();
        for (int comp = 1; comp <= 40; comp++) {
            List<JsonNode> a = ExamShuffler.questionsFor(e.getExamData(), 9, comp, true);
            List<JsonNode> again = ExamShuffler.questionsFor(e.getExamData(), 9, comp, true);
            List<JsonNode> off = ExamShuffler.questionsFor(e.getExamData(), 9, comp, false);
            assertThat(ids(a)).isEqualTo(ids(again));
            assertThat(a).hasSize(5);
            assertThat(ids(a).stream().filter(i -> i <= 10)).hasSize(3);
            assertThat(ids(a).stream().filter(i -> i > 10 && i <= 20)).hasSize(2);
            assertThat(ids(a)).allMatch(i -> i <= 20);
            // tắt xáo: cùng tập, sắp theo vị trí gốc
            assertThat(new TreeSet<>(ids(off))).isEqualTo(new TreeSet<>(ids(a)));
            assertThat(ids(off)).isSorted();
            sets.add(new TreeSet<>(ids(a)).toString());
        }
        assertThat(sets.size()).isGreaterThan(20); // máy khác nhau thường nhận tập khác nhau
    }

    @Test
    void seedKey_variantModeSharesEverythingPerCode_normalModeUsesComputerId() {
        ObjectNode d = withSections(pool(30));
        d.putObject("variants").put("count", 3);
        Exam e = exam(d, 5);
        JsonNode data = e.getExamData();
        assertThat(ExamShuffler.seedKey(data, 12, 102)).isEqualTo(-102);
        assertThat(ExamShuffler.seedKey(data, 12, null)).isEqualTo(12);
        Exam plain = exam(withSections(pool(30)), 5);
        assertThat(ExamShuffler.seedKey(plain.getExamData(), 12, 102)).isEqualTo(12); // không phải chế độ MÃ ĐỀ

        // 2 máy cùng mã đề → START_EXAM giống hệt (trừ không có gì khác); khác mã → khác
        String a = new String(Json.bytes(ExamPayloads.startExam(e, 600, 3, true, 102)), StandardCharsets.UTF_8);
        String b = new String(Json.bytes(ExamPayloads.startExam(e, 600, 44, true, 102)), StandardCharsets.UTF_8);
        String c = new String(Json.bytes(ExamPayloads.startExam(e, 600, 3, true, 103)), StandardCharsets.UTF_8);
        assertThat(a).isEqualTo(b).isNotEqualTo(c);
        assertThat(a).contains("\"title\":\"Giữa kỳ · Mã đề 102\"");
        // Zero-Knowledge: không lộ đáp án / thông tin ngân hàng
        assertThat(a).doesNotContain("correctAnswer").doesNotContain("bankId").doesNotContain("difficulty")
                .doesNotContain("\"topic\"");
        // chế độ thường: tiêu đề giữ nguyên
        String p = new String(Json.bytes(ExamPayloads.startExam(plain, 600, 3, true, null)), StandardCharsets.UTF_8);
        assertThat(p).contains("\"title\":\"Giữa kỳ\"");
    }

    @Test
    void variantScoring_roundTripsShownLettersWithNegativeSeedKey() {
        ObjectNode d = pool(8);
        d.putObject("variants").put("count", 2);
        Exam e = exam(d, 77);
        int seedKey = ExamShuffler.seedKey(e.getExamData(), 4, 101);
        for (var pq : ExamShuffler.publicQuestions(e.getExamData(), 77, seedKey, true)) {
            JsonNode q = null;
            for (JsonNode x : e.getExamData().path("questions")) if (x.path("id").asLong() == pq.id()) q = x;
            int pos = 0;
            while (!pq.options().get(pos).substring(3).equals("a" + pq.id())) pos++; // phương án đúng = "A. a<id>"
            String shown = String.valueOf((char) ('A' + pos));
            assertThat(ExamShuffler.toOriginalSelection(q, 77, seedKey, shown, true)).isEqualTo("A");
            assertThat(ExamShuffler.toShownSelection(q, 77, seedKey, "A", true)).isEqualTo(shown);
        }
    }

    static List<Integer> ids(List<JsonNode> qs) {
        return qs.stream().map(q -> q.path("id").asInt()).toList();
    }

    // ------------------------------------------------------------------ mã đề theo chỗ ngồi

    @Test
    void colouring_20x20_neighboursDiffer() {
        for (int k = 2; k <= 8; k++) {
            for (int r = 0; r < 20; r++) {
                for (int c = 0; c < 20; c++) {
                    int me = SeatVariants.colour(r, c, k);
                    assertThat(me).isBetween(0, k - 1);
                    for (int dr = -1; dr <= 1; dr++) {
                        for (int dc = -1; dc <= 1; dc++) {
                            if (dr == 0 && dc == 0) continue;
                            int rr = r + dr, cc = c + dc;
                            if (rr < 0 || cc < 0 || rr >= 20 || cc >= 20) continue;
                            boolean orthogonal = dr == 0 || dc == 0;
                            if (k >= 4 || orthogonal) {
                                assertThat(SeatVariants.colour(rr, cc, k)).as("K=%d (%d,%d)-(%d,%d)", k, r, c, rr, cc)
                                        .isNotEqualTo(me);
                            }
                        }
                    }
                }
            }
            // mọi mã đề đều được dùng
            Set<Integer> used = new HashSet<>();
            for (int r = 0; r < 20; r++) for (int c = 0; c < 20; c++) used.add(SeatVariants.codeFor(r, c, k));
            final int kk = k;
            assertThat(used).hasSize(k).allMatch(code -> SeatVariants.validCode(code, kk));
        }
        // công thức đúng như hợp đồng
        assertThat(SeatVariants.codeFor(1, 1, 2)).isEqualTo(101);  // (1+1) mod 2
        assertThat(SeatVariants.codeFor(1, 2, 5)).isEqualTo(105);  // (2+2) mod 5 = 4
        assertThat(SeatVariants.codeFor(2, 1, 3)).isEqualTo(103);  // (1+4) mod 3 = 2
    }

    @Test
    void leastUsed_tieGoesToSmallerCode_unseatedByComputerId_existingKept() {
        assertThat(SeatVariants.leastUsed(Map.of(), 3)).isEqualTo(101);
        assertThat(SeatVariants.leastUsed(Map.of(101, 2, 102, 1, 103, 1), 3)).isEqualTo(102);
        assertThat(SeatVariants.leastUsed(Map.of(101, 1, 102, 1), 3)).isEqualTo(103);

        List<SeatVariants.Seat> seats = List.of(
                new SeatVariants.Seat(9, null, null),
                new SeatVariants.Seat(3, (short) 0, (short) 0),   // 101
                new SeatVariants.Seat(4, (short) 0, (short) 1),   // 102
                new SeatVariants.Seat(7, null, null),
                new SeatVariants.Seat(5, null, null),
                new SeatVariants.Seat(8, (short) 0, (short) 2));  // đã gán 103 từ trước → giữ
        Map<Integer, Integer> plan = SeatVariants.plan(seats, 3, Map.of(8, 103));
        assertThat(plan).doesNotContainKey(8);
        assertThat(plan.get(3)).isEqualTo(101);
        assertThat(plan.get(4)).isEqualTo(102);
        // counts sau máy có chỗ: 101=1, 102=1, 103=1 → máy 5 → 101, máy 7 → 102, máy 9 → 103
        assertThat(plan.get(5)).isEqualTo(101);
        assertThat(plan.get(7)).isEqualTo(102);
        assertThat(plan.get(9)).isEqualTo(103);
    }

    @Test
    void mode_legacyPerMachineVariants() {
        assertThat(SeatVariants.mode(json("{\"questions\":[]}"))).isEqualTo("LEGACY");
        assertThat(SeatVariants.mode(json("{\"pickCount\":3,\"questions\":[]}"))).isEqualTo("LEGACY");
        assertThat(SeatVariants.mode(json("{\"questions\":[],\"sections\":[]}"))).isEqualTo("PER_MACHINE");
        assertThat(SeatVariants.mode(json("{\"questions\":[],\"variants\":{\"count\":4}}"))).isEqualTo("VARIANTS");
    }

    // ------------------------------------------------------------------ thống kê + phân tích

    static ExamSubmission sub(Exam e, int comp, Integer variant, boolean allRight) {
        int seedKey = ExamShuffler.seedKey(e.getExamData(), comp, variant);
        ArrayNode answers = JsonNodeFactory.instance.arrayNode();
        List<JsonNode> mine = ExamShuffler.questionsFor(e.getExamData(), e.getId(), seedKey, true);
        for (JsonNode q : mine) {
            answers.addObject().put("questionId", q.path("id").asLong()).put("selected", allRight ? "A" : "B");
        }
        var r = ExamScoring.score(mine, answers);
        ExamSubmission s = new ExamSubmission();
        s.setExamId(e.getId());
        s.setComputerId(comp);
        s.setStudentCode("S" + comp);
        s.setStudentName("SV" + comp);
        s.setAnswersPayload(answers);
        s.setCorrectCount(r.correctCount());
        s.setTotalQuestions(r.totalQuestions());
        s.setScore(r.score());
        return s;
    }

    @Test
    void bankStats_attemptsCorrectAndUsedOncePerReceivedQuestion() {
        Exam e = exam(withSections(pool(30)), 11);
        List<ExamSubmission> subs = List.of(sub(e, 1, null, true), sub(e, 2, null, false), sub(e, 3, null, true));
        Map<Integer, QuestionBankStats.Delta> d = QuestionBankStats.compute(e, subs, Map.of());
        assertThat(d.values().stream().mapToInt(QuestionBankStats.Delta::attempts).sum()).isEqualTo(15); // 3 bài × 5 câu
        assertThat(d.values().stream().mapToInt(QuestionBankStats.Delta::correct).sum()).isEqualTo(10);
        assertThat(d.values()).allMatch(x -> x.used() == 1);
        assertThat(d.keySet()).allMatch(id -> id > 800 && id <= 820); // T3 (không thuộc phần) không ai nhận
        // câu không có bankId (đề cũ) → không cập nhật gì
        assertThat(QuestionBankStats.hasBankQuestions(json(ExamLogicTest.EXAM5))).isFalse();
    }

    @Test
    void analytics_byVariantByTopic_andQuestionBankFields() {
        ObjectNode d = withSections(pool(30));
        d.putObject("variants").put("count", 2);
        Exam e = exam(d, 12);
        Map<Integer, Integer> variantOf = Map.of(1, 101, 2, 101, 3, 102);
        List<ExamSubmission> subs = List.of(sub(e, 1, 101, true), sub(e, 2, 101, false), sub(e, 3, 102, true));
        var a = ExamAnalyticsCalculator.compute(e, subs, c -> "PC" + c, variantOf::get);
        assertThat(a.byVariant()).hasSize(2);
        assertThat(a.byVariant().get(0).variantCode()).isEqualTo(101);
        assertThat(a.byVariant().get(0).submissions()).isEqualTo(2);
        assertThat(a.byVariant().get(0).avgScore()).isEqualByComparingTo("5.00");
        assertThat(a.byVariant().get(0).minScore()).isEqualByComparingTo("0.00");
        assertThat(a.byVariant().get(1).maxScore()).isEqualByComparingTo(new BigDecimal("10.00"));
        assertThat(a.byTopic()).extracting(t -> t.topic()).containsExactly("T1", "T2", "T3");
        assertThat(a.byTopic().get(0).attempts()).isEqualTo(9); // 3 bài × 3 câu T1
        assertThat(a.byTopic().get(2).attempts()).isZero();
        var q = a.questions().stream().filter(x -> x.id() == 1).findFirst().orElseThrow();
        assertThat(q.bankId()).isEqualTo(801);
        assertThat(q.topic()).isEqualTo("T1");
        assertThat(q.difficulty()).isEqualTo("HARD");
        assertThat(a.maxPoints()).isEqualTo(5.0);
        // máy cùng mã đề → cùng tập câu
        assertThat(a.rows().get(0).answers().keySet()).isEqualTo(a.rows().get(1).answers().keySet());

        // đề cũ: byVariant / byTopic rỗng
        Exam old = exam(json(ExamLogicTest.EXAM5), 13);
        var o = ExamAnalyticsCalculator.compute(old, List.of(), c -> "x");
        assertThat(o.byVariant()).isEmpty();
        assertThat(o.byTopic()).isEmpty();
    }

    // ------------------------------------------------------------------ ma trận đề / ngân hàng (hàm thuần)

    static List<QuestionBankService.Cand> cands() {
        List<QuestionBankService.Cand> out = new ArrayList<>();
        int id = 1;
        for (int i = 0; i < 6; i++) out.add(new QuestionBankService.Cand(id++, 2, "Mạng máy tính", "EASY", false));
        for (int i = 0; i < 3; i++) out.add(new QuestionBankService.Cand(id++, 2, "Mạng máy tính", "HARD", false));
        for (int i = 0; i < 4; i++) out.add(new QuestionBankService.Cand(id++, 3, " mạng MÁY tính ", "MEDIUM", true));
        return out;
    }

    @Test
    void matrix_overlapAndInsufficientMessages() {
        var ev = QuestionBankService.evaluate(List.of(
                new MatrixRow("Mạng máy tính", "EASY", 3, null),
                new MatrixRow("mạng máy tính", null, 2, 1.0)), cands());
        assertThat(ev.ok()).isFalse();
        assertThat(ev.rows().get(0).ok()).isTrue();
        assertThat(ev.rows().get(0).available()).isEqualTo(6);
        assertThat(ev.rows().get(1).message()).isEqualTo("Dòng 2 trùng phạm vi với dòng 1");

        var dup = QuestionBankService.evaluate(List.of(
                new MatrixRow("Mạng máy tính", "HARD", 1, null),
                new MatrixRow("Mạng máy tính", "HARD", 1, null)), cands());
        assertThat(dup.rows().get(1).message()).isEqualTo("Dòng 2 trùng phạm vi với dòng 1");

        var few = QuestionBankService.evaluate(List.of(new MatrixRow("Mạng máy tính", "HARD", 5, null)), cands());
        assertThat(few.rows().get(0).message()).isEqualTo("Dòng 1 (Mạng máy tính · Khó): cần 5 câu, kho chỉ có 3");

        var okk = QuestionBankService.evaluate(List.of(
                new MatrixRow("Mạng máy tính", "EASY", 3, 1.0),
                new MatrixRow("Mạng máy tính", "MEDIUM", 4, 2.0),  // khớp topic không phân biệt hoa thường + trim
                new MatrixRow("Mạng máy tính", "HARD", 1, null)), cands());
        assertThat(okk.ok()).isTrue();
        assertThat(okk.rows().get(1).available()).isEqualTo(4);
        assertThat(okk.totalQuestions()).isEqualTo(8);

        var badCount = QuestionBankService.evaluate(List.of(new MatrixRow("Mạng máy tính", "EASY", 0, null)), cands());
        assertThat(badCount.ok()).isFalse();
    }

    @Test
    void buildExamData_snapshotPassesValidator_pointsOverride_variants() {
        var matrix = List.of(new MatrixRow("Mạng máy tính", "EASY", 2, 2.0), new MatrixRow("Mạng máy tính", "HARD", 1, null));
        var ev = QuestionBankService.evaluate(matrix, cands());
        Map<Integer, QuestionBankItem> items = new HashMap<>();
        for (int i = 1; i <= 9; i++) {
            QuestionBankItem it = new QuestionBankItem();
            it.setId(i);
            it.setTopic("Mạng máy tính");
            it.setDifficulty(i <= 6 ? "EASY" : "HARD");
            it.setContent(json("{\"question\":\"Câu " + i + "\",\"options\":[\"A. x\",\"B. y\"],\"correctAnswer\":\"B\",\"points\":3}"));
            items.put(i, it);
        }
        ObjectNode data = QuestionBankService.buildExamData(matrix, ev.candidates(), items, "VARIANTS", 4);
        JsonNode clean = ExamValidator.validateExamData(data);
        assertThat(clean.path("questions").size()).isEqualTo(9);
        assertThat(clean.at("/questions/0/id").asInt()).isEqualTo(1);
        assertThat(clean.at("/questions/0/bankId").asInt()).isEqualTo(1);
        assertThat(clean.at("/questions/0/points").asDouble()).isEqualTo(2.0); // điểm dòng ghi đè
        assertThat(clean.at("/questions/8/points").asDouble()).isEqualTo(3.0); // dòng không có điểm → giữ
        assertThat(clean.at("/sections/0/name").asText()).isEqualTo("Mạng máy tính · Dễ");
        assertThat(clean.at("/sections/0/pick").asInt()).isEqualTo(2);
        assertThat(clean.at("/sections/0/questionIds").size()).isEqualTo(6);
        assertThat(clean.at("/variants/count").asInt()).isEqualTo(4);
        assertThat(clean.at("/source/type").asText()).isEqualTo("BANK");
        assertThat(SeatVariants.mode(clean)).isEqualTo("VARIANTS");
        // mỗi máy nhận đúng 3 câu: 2 Dễ + 1 Khó
        Exam e = new Exam();
        ReflectionTestUtils.setField(e, "id", 3);
        e.setExamData(clean);
        var mine = ExamShuffler.questionsFor(clean, 3, -101, true);
        assertThat(mine).hasSize(3);
        assertThat(mine.stream().filter(q -> "EASY".equals(q.path("difficulty").asText()))).hasSize(2);
    }

    @Test
    void contentHash_normalizesCaseSpacesAndLetterPrefix() {
        String a = QuestionBankService.contentHash("SINGLE", json("{\"question\":\"Cổng  HTTP?\",\"options\":[\"A. 80\",\"B. 443\"]}"));
        String b = QuestionBankService.contentHash("SINGLE", json("{\"question\":\" cổng http? \",\"options\":[\"A.80\",\"B.  443\"]}"));
        String c = QuestionBankService.contentHash("MULTIPLE", json("{\"question\":\"Cổng HTTP?\",\"options\":[\"A. 80\",\"B. 443\"]}"));
        assertThat(a).hasSize(64).isEqualTo(b).isNotEqualTo(c);
    }

    @Test
    void cleanContent_dropsIdAndBankFields_rejectsInvalid() {
        JsonNode c = QuestionBankService.cleanContent(json(
                "{\"id\":5,\"bankId\":3,\"topic\":\"x\",\"type\":\"MULTIPLE\",\"question\":\"Q\",\"options\":[\"A. a\",\"B. b\",\"C. c\"],\"correctAnswer\":\"CA\"}"));
        assertThat(c.has("id")).isFalse();
        assertThat(c.has("bankId")).isFalse();
        assertThat(c.has("topic")).isFalse();
        assertThat(c.path("correctAnswer").asText()).isEqualTo("AC");
        assertThatThrownBy(() -> QuestionBankService.cleanContent(json("{\"question\":\"Q\",\"options\":[\"A. a\"],\"correctAnswer\":\"A\"}")))
                .isInstanceOf(ApiException.class).hasMessageNotContaining("Câu thứ");
    }

    @Test
    void actualDifficulty_thresholds() {
        assertThat(QuestionBankService.actualDifficulty(9, 9)).isNull();
        assertThat(QuestionBankService.actualDifficulty(10, 7)).isEqualTo("EASY");
        assertThat(QuestionBankService.actualDifficulty(10, 6)).isEqualTo("MEDIUM");
        assertThat(QuestionBankService.actualDifficulty(10, 4)).isEqualTo("MEDIUM");
        assertThat(QuestionBankService.actualDifficulty(10, 3)).isEqualTo("HARD");
    }
}
