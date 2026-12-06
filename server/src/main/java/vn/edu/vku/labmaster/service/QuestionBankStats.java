package vn.edu.vku.labmaster.service;

import com.fasterxml.jackson.databind.JsonNode;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import vn.edu.vku.labmaster.entity.Exam;
import vn.edu.vku.labmaster.entity.ExamSubmission;
import vn.edu.vku.labmaster.repository.ExamSubmissionRepository;
import vn.edu.vku.labmaster.repository.QuestionBankRepository;

import java.util.*;

/**
 * v1.17 – thống kê độ khó thực tế của câu ngân hàng (docs/05 Mục 16, docs/03 Mục 21). Chạy ĐÚNG 1 LẦN mỗi ca, ngay sau
 * cổng {@code ENDING → FINISHED} (chỉ lời gọi thắng cổng mới tới đây), trong transaction riêng.
 */
@Service
public class QuestionBankStats {

    private static final Logger log = LoggerFactory.getLogger(QuestionBankStats.class);

    /** Số liệu cộng thêm cho 1 câu ngân hàng. {@code used} = 1 nếu có ít nhất 1 bài nộp nhận câu này. */
    public record Delta(int used, int attempts, int correct) {}

    private final QuestionBankRepository bank;
    private final ExamSubmissionRepository submissions;
    private final ExamVariantService variants;

    public QuestionBankStats(QuestionBankRepository bank, ExamSubmissionRepository submissions, ExamVariantService variants) {
        this.bank = bank;
        this.submissions = submissions;
        this.variants = variants;
    }

    @Transactional
    public void onExamFinished(Exam exam) {
        if (!hasBankQuestions(exam.getExamData())) return;
        List<ExamSubmission> subs = submissions.findByExamIdOrderBySubmittedAtAsc(exam.getId());
        Map<Integer, Delta> deltas = compute(exam, subs, variants.variantsOf(exam));
        int updated = 0;
        for (var e : deltas.entrySet()) {
            Delta d = e.getValue();
            updated += bank.addStats(e.getKey(), d.used(), d.attempts(), d.correct()); // câu đã xóa → 0 dòng
        }
        log.info("Ca thi #{}: cập nhật thống kê {} / {} câu ngân hàng", exam.getId(), updated, deltas.size());
    }

    static boolean hasBankQuestions(JsonNode data) {
        for (JsonNode q : data.path("questions")) if (q.hasNonNull("bankId")) return true;
        return false;
    }

    /**
     * Hàm thuần: bankId → số liệu cộng thêm. Với mỗi bài nộp, duyệt đúng tập câu máy đó nhận (seedKey theo mã đề nếu
     * có); câu có {@code bankId}: attempts + 1, đúng hoàn toàn ({@link ExamScoring#isCorrect}) → correct + 1.
     * {@code used} = 1 cho mỗi bankId có ít nhất 1 lượt nhận.
     */
    public static Map<Integer, Delta> compute(Exam exam, List<ExamSubmission> subs, Map<Integer, Integer> variantOf) {
        JsonNode data = exam.getExamData();
        Map<Integer, int[]> acc = new TreeMap<>();
        for (ExamSubmission s : subs) {
            int seedKey = ExamShuffler.seedKey(data, s.getComputerId(), variantOf.get(s.getComputerId()));
            Map<Long, JsonNode> first = ExamScoring.firstAnswers(s.getAnswersPayload());
            for (JsonNode q : ExamShuffler.questionsFor(data, exam.getId(), seedKey, true)) {
                if (!q.hasNonNull("bankId")) continue;
                int[] a = acc.computeIfAbsent(q.get("bankId").asInt(), x -> new int[2]);
                a[0]++;
                if (ExamScoring.isCorrect(q, first.get(q.path("id").asLong()))) a[1]++;
            }
        }
        Map<Integer, Delta> out = new TreeMap<>();
        acc.forEach((id, a) -> out.put(id, new Delta(1, a[0], a[1])));
        return out;
    }
}
