package vn.edu.vku.labmaster.service;

import com.fasterxml.jackson.databind.JsonNode;

import java.util.ArrayList;
import java.util.List;
import java.util.SplittableRandom;
import java.util.regex.Pattern;

/**
 * Xáo trộn đề theo từng máy (chống nhìn bài máy bên cạnh) – docs/05 Mục 5.
 *
 * <p><b>Thuật toán:</b> Fisher–Yates (Knuth shuffle, O(n), mọi hoán vị đồng xác suất) với bộ sinh số
 * SplittableRandom. Seed TẤT ĐỊNH = SplitMix64(examId, computerId[, questionId]) nên:
 * <ul>
 *   <li>Không cần lưu hoán vị vào DB – Agent kết nối lại / Server khởi động lại vẫn ra đúng thứ tự cũ
 *       (đáp án đang chọn trong ExamSession vẫn khớp).</li>
 *   <li>Khi chấm, Server tính lại hoán vị để đổi chữ cái thí sinh chọn (theo thứ tự hiển thị) về chữ cái gốc.</li>
 * </ul>
 * Máy chỉ thấy chữ cái hiển thị (A, B, C...) – vẫn đúng Zero-Knowledge.
 */
public final class ExamShuffler {

    private static final Pattern LETTER_PREFIX = Pattern.compile("^[A-F]\\.\\s*");

    private ExamShuffler() {}

    /** SplitMix64 finalizer – trộn bit tốt, rẻ; hai cặp (examId, computerId) khác nhau cho seed khác nhau. */
    static long mix(long z) {
        z = (z ^ (z >>> 30)) * 0xBF58476D1CE4E5B9L;
        z = (z ^ (z >>> 27)) * 0x94D049BB133111EBL;
        return z ^ (z >>> 31);
    }

    static long seed(int examId, int computerId) {
        return mix(((long) examId << 32) ^ (computerId & 0xFFFFFFFFL) ^ 0x4C4D_4558_414DL);
    }

    /** Fisher–Yates trên mảng chỉ số [0, n): perm[i] = vị trí GỐC được hiển thị ở vị trí i. */
    static int[] permutation(int n, long seed) {
        int[] p = new int[n];
        for (int i = 0; i < n; i++) p[i] = i;
        SplittableRandom rnd = new SplittableRandom(seed);
        for (int i = n - 1; i > 0; i--) {
            int j = rnd.nextInt(i + 1); // 0 ≤ j ≤ i
            int t = p[i];
            p[i] = p[j];
            p[j] = t;
        }
        return p;
    }

    static int[] optionPermutation(int examId, int computerId, long questionId, int optionCount) {
        return permutation(optionCount, mix(seed(examId, computerId) ^ mix(questionId)));
    }

    /** Danh sách câu hỏi CÔNG KHAI (whitelist id, question, options) theo thứ tự đã xáo cho máy này. */
    public static List<ExamPayloads.ExamQuestionPublic> publicQuestions(JsonNode examData, int examId, int computerId) {
        List<JsonNode> qs = new ArrayList<>();
        examData.path("questions").forEach(qs::add);
        int[] order = permutation(qs.size(), seed(examId, computerId));
        List<ExamPayloads.ExamQuestionPublic> out = new ArrayList<>(qs.size());
        for (int idx : order) {
            JsonNode q = qs.get(idx);
            long qid = q.path("id").asLong();
            List<String> original = new ArrayList<>();
            q.path("options").forEach(o -> original.add(o.asText()));
            int[] perm = optionPermutation(examId, computerId, qid, original.size());
            List<String> shown = new ArrayList<>(original.size());
            for (int pos = 0; pos < perm.length; pos++) {
                String text = LETTER_PREFIX.matcher(original.get(perm[pos])).replaceFirst("");
                shown.add((char) ('A' + pos) + ". " + text); // gắn lại chữ cái theo vị trí hiển thị
            }
            out.add(new ExamPayloads.ExamQuestionPublic(qid, q.path("question").asText(), shown));
        }
        return out;
    }

    /**
     * Đổi chữ cái thí sinh chọn (theo thứ tự HIỂN THỊ trên máy) về chữ cái GỐC của đề để chấm/lưu.
     * Chữ cái ngoài phạm vi → trả nguyên (sẽ bị chấm sai).
     */
    public static String toOriginalLetter(JsonNode examData, int examId, int computerId, long questionId, String shown) {
        if (shown == null || shown.length() != 1) return shown;
        for (JsonNode q : examData.path("questions")) {
            if (q.path("id").asLong() != questionId) continue;
            int n = q.path("options").size();
            int pos = shown.charAt(0) - 'A';
            if (pos < 0 || pos >= n) return shown;
            int[] perm = optionPermutation(examId, computerId, questionId, n);
            return String.valueOf((char) ('A' + perm[pos]));
        }
        return shown;
    }
}
