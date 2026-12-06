package vn.edu.vku.labmaster.service;

import com.fasterxml.jackson.databind.JsonNode;
import vn.edu.vku.labmaster.dto.ExamDtos.*;
import vn.edu.vku.labmaster.entity.Exam;
import vn.edu.vku.labmaster.entity.ExamSubmission;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Duration;
import java.util.*;
import java.util.function.Function;

/**
 * v1.9 – phân tích sau thi (docs/03 Mục 4.7). Hàm thuần: chỉ đọc đề + các bài nộp đã lưu (answers_payload chứa chữ
 * cái GỐC), không đụng DB. Ngân hàng câu hỏi: tập câu của mỗi máy được tính lại bằng {@link ExamShuffler#questionsFor}
 * (tập câu không phụ thuộc cờ xáo, chỉ thứ tự hiển thị thay đổi).
 */
public final class ExamAnalyticsCalculator {

    private ExamAnalyticsCalculator() {}

    private static final class Acc {
        final JsonNode q;
        final int order;
        int attempts, correct, blank;
        final Map<String, Integer> dist = new TreeMap<>();
        final Map<String, int[]> wrong = new LinkedHashMap<>(); // dạng chuẩn hóa → [count]
        final Map<String, String> wrongShown = new HashMap<>(); // dạng chuẩn hóa → cách viết gặp đầu tiên

        Acc(JsonNode q, int order) {
            this.q = q;
            this.order = order;
        }
    }

    public static ExamAnalytics compute(Exam exam, List<ExamSubmission> subs, Function<Integer, String> computerName) {
        return compute(exam, subs, computerName, c -> null);
    }

    /**
     * v1.17: {@code variantOf} = computerId → mã đề đã gán (null nếu không phải chế độ MÃ ĐỀ) – tập câu mỗi máy tính lại
     * bằng {@link ExamShuffler#seedKey}; thêm {@code byVariant}, {@code byTopic} và topic/difficulty/bankId mỗi câu.
     */
    public static ExamAnalytics compute(Exam exam, List<ExamSubmission> subs, Function<Integer, String> computerName,
                                        Function<Integer, Integer> variantOf) {
        JsonNode data = exam.getExamData();
        Map<Long, Acc> accs = new LinkedHashMap<>();
        double maxPoints = 0;
        int order = 0;
        for (JsonNode q : data.path("questions")) {
            accs.put(q.path("id").asLong(), new Acc(q, order++));
            maxPoints += ExamValidator.pointsOf(q);
        }
        int pick = data.path("pickCount").asInt(0);
        boolean subset = (pick >= 1 && pick < accs.size()) || data.hasNonNull("sections"); // v1.17: sections
        if (subset) maxPoints = 0; // mỗi máy một tập → điểm tối đa tính theo tập lớn nhất bên dưới
        Map<Integer, List<BigDecimal>> variantScores = new TreeMap<>();

        List<AnalyticsRow> rows = new ArrayList<>();
        List<BigDecimal> scores = new ArrayList<>();
        long durSum = 0;
        int durCount = 0;
        int[] bins = new int[10];
        for (ExamSubmission s : subs) {
            Integer variant = variantOf.apply(s.getComputerId());
            int seedKey = ExamShuffler.seedKey(data, s.getComputerId(), variant);
            List<JsonNode> mine = ExamShuffler.questionsFor(data, exam.getId(), seedKey, true);
            if (subset) {
                maxPoints = Math.max(maxPoints, mine.stream().mapToDouble(ExamValidator::pointsOf).sum());
            }
            Map<Long, JsonNode> first = ExamScoring.firstAnswers(s.getAnswersPayload());
            Map<String, AnswerCell> cells = new LinkedHashMap<>();
            for (JsonNode q : mine) {
                long qid = q.path("id").asLong();
                Acc acc = accs.get(qid);
                JsonNode ans = first.get(qid);
                String value = ExamScoring.answerValue(q, ans);
                boolean ok = ExamScoring.isCorrect(q, ans);
                acc.attempts++;
                if (ok) acc.correct++;
                if (value == null) acc.blank++;
                if (value != null) {
                    if ("SHORT".equals(ExamValidator.typeOf(q))) {
                        if (!ok) {
                            String norm = ExamScoring.normalize(value);
                            acc.wrong.computeIfAbsent(norm, k -> new int[1])[0]++;
                            acc.wrongShown.putIfAbsent(norm, value.trim());
                        }
                    } else {
                        for (char ch : value.toCharArray()) acc.dist.merge(String.valueOf(ch), 1, Integer::sum);
                    }
                }
                cells.put(String.valueOf(qid), new AnswerCell(value, ok));
            }
            BigDecimal score = s.getScore() == null ? BigDecimal.ZERO : s.getScore();
            scores.add(score);
            if (variant != null && SeatVariants.isVariants(data)) variantScores.computeIfAbsent(variant, k -> new ArrayList<>()).add(score);
            bins[Math.max(0, Math.min(9, score.intValue()))]++;
            Long dur = null;
            if (exam.getStartedAt() != null && s.getSubmittedAt() != null) {
                dur = Math.max(0, Duration.between(exam.getStartedAt(), s.getSubmittedAt()).getSeconds());
                durSum += dur;
                durCount++;
            }
            rows.add(new AnalyticsRow(s.getComputerId(), computerName.apply(s.getComputerId()), s.getStudentCode(),
                    s.getStudentName(), score, dur, cells));
        }

        List<QuestionStat> stats = new ArrayList<>();
        List<Acc> sorted = new ArrayList<>(accs.values());
        // Khó nhất trước; câu chưa ai nhận (ngân hàng) xuống cuối; hòa → theo thứ tự trong đề
        sorted.sort(Comparator.<Acc>comparingInt(a -> a.attempts == 0 ? 1 : 0)
                .thenComparingDouble(a -> rate(a.correct, a.attempts))
                .thenComparingInt(a -> a.order));
        for (Acc a : sorted) {
            boolean shortQ = "SHORT".equals(ExamValidator.typeOf(a.q));
            Map<String, Integer> dist = new LinkedHashMap<>();
            if (!shortQ) {
                int n = a.q.path("options").size();
                for (int k = 0; k < n; k++) dist.put(String.valueOf((char) ('A' + k)), 0);
                a.dist.forEach((k, v) -> dist.merge(k, v, Integer::sum));
            }
            List<TopAnswer> top = a.wrong.entrySet().stream()
                    .sorted((x, y) -> Integer.compare(y.getValue()[0], x.getValue()[0]))
                    .limit(5)
                    .map(e -> new TopAnswer(a.wrongShown.get(e.getKey()), e.getValue()[0]))
                    .toList();
            stats.add(new QuestionStat(a.q.path("id").asLong(), ExamValidator.typeOf(a.q), a.q.path("question").asText(),
                    ExamValidator.pointsOf(a.q), a.attempts, a.correct, a.blank,
                    rate(a.correct, a.attempts), a.q.path("correctAnswer"), dist, top,
                    text(a.q, "topic"), text(a.q, "difficulty"), a.q.hasNonNull("bankId") ? a.q.get("bankId").asInt() : null));
        }

        // v1.17: theo chủ đề (câu có topic) – sắp theo tên
        Map<String, int[]> topics = new TreeMap<>();
        for (Acc a : accs.values()) {
            String t = text(a.q, "topic");
            if (t == null) continue;
            int[] x = topics.computeIfAbsent(t, k -> new int[2]);
            x[0] += a.attempts;
            x[1] += a.correct;
        }
        List<TopicStat> byTopic = new ArrayList<>();
        topics.forEach((t, x) -> byTopic.add(new TopicStat(t, x[0], rate(x[1], x[0]))));

        // v1.17: so sánh giữa các mã đề
        List<VariantStat> byVariant = new ArrayList<>();
        variantScores.forEach((code, list) -> {
            Summary sm = summary(list);
            byVariant.add(new VariantStat(code, list.size(), sm.avg, sm.min, sm.max));
        });

        List<HistogramBin> hist = new ArrayList<>(10);
        for (int i = 0; i < 10; i++) hist.add(new HistogramBin(i, i + 1, bins[i]));

        Summary all = summary(scores);
        return new ExamAnalytics(exam.getId(), subs.size(), maxPoints, all.avg, all.median, all.min, all.max,
                durCount == 0 ? 0 : durSum / durCount, hist, stats, rows, byVariant, byTopic);
    }

    private record Summary(BigDecimal avg, BigDecimal median, BigDecimal min, BigDecimal max) {}

    private static Summary summary(List<BigDecimal> scores) {
        BigDecimal zero = BigDecimal.ZERO.setScale(2);
        if (scores.isEmpty()) return new Summary(zero, zero, zero, zero);
        List<BigDecimal> sc = new ArrayList<>(scores);
        Collections.sort(sc);
        BigDecimal sum = sc.stream().reduce(BigDecimal.ZERO, BigDecimal::add);
        BigDecimal avg = sum.divide(BigDecimal.valueOf(sc.size()), 2, RoundingMode.HALF_UP);
        int m = sc.size() / 2;
        BigDecimal median = (sc.size() % 2 == 1 ? sc.get(m) : sc.get(m - 1).add(sc.get(m)).divide(BigDecimal.valueOf(2)))
                .setScale(2, RoundingMode.HALF_UP);
        return new Summary(avg, median, sc.get(0).setScale(2, RoundingMode.HALF_UP),
                sc.get(sc.size() - 1).setScale(2, RoundingMode.HALF_UP));
    }

    private static String text(JsonNode q, String field) {
        JsonNode n = q.get(field);
        return n != null && n.isTextual() ? n.asText() : null;
    }

    private static double rate(int correct, int attempts) {
        return attempts == 0 ? 0 : Math.round(correct * 100.0 / attempts) / 100.0;
    }
}
