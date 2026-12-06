package vn.edu.vku.labmaster.service;

import com.fasterxml.jackson.databind.JsonNode;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.SplittableRandom;
import java.util.TreeSet;
import java.util.regex.Pattern;

/**
 * Xáo trộn đề theo từng máy (chống nhìn bài máy bên cạnh) – docs/05 Mục 5.
 *
 * <p><b>Thuật toán:</b> Fisher–Yates (Knuth shuffle, O(n), mọi hoán vị đồng xác suất) với bộ sinh số
 * SplittableRandom. Seed TẤT ĐỊNH = SplitMix64(examId, seedKey[, questionId]) nên (v1.17: seedKey = computerId, hoặc
 * -variantCode ở chế độ MÃ ĐỀ – {@link #seedKey}):
 * <ul>
 *   <li>Không cần lưu hoán vị vào DB – Agent kết nối lại / Server khởi động lại vẫn ra đúng thứ tự cũ
 *       (đáp án đang chọn trong ExamSession vẫn khớp).</li>
 *   <li>Khi chấm, Server tính lại hoán vị để đổi chữ cái thí sinh chọn (theo thứ tự hiển thị) về chữ cái gốc.</li>
 *   <li>v1.9 ngân hàng câu hỏi ({@code pickCount}): máy nhận {@code pickCount} câu đầu của hoán vị câu hỏi – cùng seed
 *       nên tập câu cũng tất định (chấm / phân tích tính lại được).</li>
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

    /** {@code seedKey}: computerId (chế độ thường) hoặc -variantCode (chế độ MÃ ĐỀ) – xem {@link #seedKey}. */
    static long seed(int examId, int seedKey) {
        return mix(((long) examId << 32) ^ (seedKey & 0xFFFFFFFFL) ^ 0x4C4D_4558_414DL);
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

    static int[] optionPermutation(int examId, int seedKey, long questionId, int optionCount) {
        return permutation(optionCount, mix(seed(examId, seedKey) ^ mix(questionId)));
    }

    /** Loại câu có xáo phương án (Đúng/Sai giữ cố định, câu điền không có phương án). */
    static boolean shufflesOptions(JsonNode q) {
        String t = ExamValidator.typeOf(q);
        return "SINGLE".equals(t) || "MULTIPLE".equals(t);
    }

    /**
     * v1.17 – HÀM DUY NHẤT chọn khóa hạt giống (docs/05 Mục 5, ADR-020): chế độ thường = {@code computerId};
     * chế độ MÃ ĐỀ ({@code exam_data.variants}) = {@code -variantCode} → mọi máy cùng mã đề nhận cùng tập câu, cùng
     * thứ tự câu và phương án. Mọi chỗ xáo / rút / chấm / phân tích / xem trước đều đi qua đây.
     * @param variantCode mã đề đã gán cho máy (null = chưa gán / không phải chế độ MÃ ĐỀ)
     */
    public static int seedKey(JsonNode examData, int computerId, Integer variantCode) {
        return SeatVariants.isVariants(examData) && variantCode != null ? -variantCode : computerId;
    }

    /**
     * Các câu máy này nhận, theo thứ tự hiển thị. {@code seedKey} = {@link #seedKey}. Có {@code pickCount} → chỉ
     * {@code pickCount} câu (tất định theo examId, seedKey – kể cả khi tắt xáo). {@code shuffle = false} → giữ thứ tự
     * gốc của đề. v1.17 {@code sections}: rút {@code pick} câu từ mỗi phần (xem {@link #sectionsFor}).
     */
    public static List<JsonNode> questionsFor(JsonNode examData, int examId, int seedKey, boolean shuffle) {
        List<JsonNode> qs = new ArrayList<>();
        examData.path("questions").forEach(qs::add);
        JsonNode sections = examData.get("sections");
        if (sections != null && sections.isArray() && !sections.isEmpty()) {
            return sectionsFor(qs, sections, examId, seedKey, shuffle);
        }
        int n = qs.size();
        int pick = examData.path("pickCount").asInt(0);
        boolean subset = pick >= 1 && pick < n;
        if (!shuffle && !subset) return qs;
        int[] order = permutation(n, seed(examId, seedKey));
        int take = subset ? pick : n;
        List<Integer> idx = new ArrayList<>(take);
        for (int i = 0; i < take; i++) idx.add(order[i]);
        if (!shuffle) idx.sort(Comparator.naturalOrder());
        List<JsonNode> out = new ArrayList<>(take);
        for (int i : idx) out.add(qs.get(i));
        return out;
    }

    /**
     * v1.17: phần thứ s → hoán vị {@code questionIds} bằng seed {@code mix(seed(examId, seedKey) ^ mix(1000 + s))},
     * lấy {@code pick} đầu; nối các phần; {@code shuffle} → xáo toàn bộ bằng {@code seed(examId, seedKey)}, không xáo →
     * sắp theo vị trí gốc trong {@code questions}. Câu không thuộc phần nào → không ai nhận.
     */
    static List<JsonNode> sectionsFor(List<JsonNode> qs, JsonNode sections, int examId, int seedKey, boolean shuffle) {
        Map<Long, Integer> pos = new HashMap<>();
        for (int i = 0; i < qs.size(); i++) pos.putIfAbsent(qs.get(i).path("id").asLong(), i);
        long base = seed(examId, seedKey);
        List<Integer> idx = new ArrayList<>();
        int s = 0;
        for (JsonNode sec : sections) {
            List<Integer> pool = new ArrayList<>();
            for (JsonNode id : sec.path("questionIds")) {
                Integer p = pos.get(id.asLong());
                if (p != null) pool.add(p);
            }
            int take = Math.min(Math.max(sec.path("pick").asInt(0), 0), pool.size());
            int[] perm = permutation(pool.size(), mix(base ^ mix(1000 + s)));
            for (int i = 0; i < take; i++) idx.add(pool.get(perm[i]));
            s++;
        }
        List<Integer> ordered;
        if (shuffle) {
            int[] perm = permutation(idx.size(), base);
            ordered = new ArrayList<>(idx.size());
            for (int p : perm) ordered.add(idx.get(p));
        } else {
            ordered = new ArrayList<>(idx);
            ordered.sort(Comparator.naturalOrder());
        }
        List<JsonNode> out = new ArrayList<>(ordered.size());
        for (int i : ordered) out.add(qs.get(i));
        return out;
    }

    /** Danh sách câu hỏi CÔNG KHAI (whitelist) theo thứ tự đã xáo cho máy này. */
    public static List<ExamPayloads.ExamQuestionPublic> publicQuestions(JsonNode examData, int examId, int seedKey) {
        return publicQuestions(examData, examId, seedKey, true);
    }

    public static List<ExamPayloads.ExamQuestionPublic> publicQuestions(JsonNode examData, int examId, int seedKey,
                                                                        boolean shuffle) {
        List<ExamPayloads.ExamQuestionPublic> out = new ArrayList<>();
        for (JsonNode q : questionsFor(examData, examId, seedKey, shuffle)) {
            out.add(ExamPayloads.ExamQuestionPublic.of(q, shownOptions(q, examId, seedKey, shuffle)));
        }
        return out;
    }

    /** Phương án theo thứ tự HIỂN THỊ của máy / mã đề (đã gắn lại chữ cái). */
    public static List<String> shownOptions(JsonNode q, int examId, int seedKey, boolean shuffle) {
        List<String> original = new ArrayList<>();
        q.path("options").forEach(o -> original.add(o.asText()));
        if (!(shuffle && shufflesOptions(q))) return original;
        int[] perm = optionPermutation(examId, seedKey, q.path("id").asLong(), original.size());
        List<String> shown = new ArrayList<>(original.size());
        for (int pos = 0; pos < perm.length; pos++) {
            String text = LETTER_PREFIX.matcher(original.get(perm[pos])).replaceFirst("");
            shown.add((char) ('A' + pos) + ". " + text); // gắn lại chữ cái theo vị trí hiển thị
        }
        return shown;
    }

    /**
     * v1.17 (xem trước đề): chữ cái GỐC ("AC") → chữ cái HIỂN THỊ trên máy / mã đề, đã sắp xếp. Câu không xáo → giữ nguyên.
     */
    public static String toShownSelection(JsonNode q, int examId, int seedKey, String original, boolean shuffle) {
        if (original == null) return null;
        if (!(shuffle && shufflesOptions(q))) return original;
        int n = q.path("options").size();
        int[] perm = optionPermutation(examId, seedKey, q.path("id").asLong(), n);
        TreeSet<Character> set = new TreeSet<>();
        for (char ch : original.toCharArray()) {
            int orig = ch - 'A';
            for (int pos = 0; pos < n; pos++) if (perm[pos] == orig) set.add((char) ('A' + pos));
        }
        StringBuilder sb = new StringBuilder();
        set.forEach(sb::append);
        return sb.toString();
    }

    /**
     * Đổi chữ cái thí sinh chọn (theo thứ tự HIỂN THỊ trên máy) về chữ cái GỐC của đề để chấm/lưu.
     * Chữ cái ngoài phạm vi → trả nguyên (sẽ bị chấm sai).
     */
    public static String toOriginalLetter(JsonNode examData, int examId, int seedKey, long questionId, String shown) {
        if (shown == null || shown.length() != 1) return shown;
        for (JsonNode q : examData.path("questions")) {
            if (q.path("id").asLong() != questionId) continue;
            if (!shufflesOptions(q)) return shown;
            int n = q.path("options").size();
            int pos = shown.charAt(0) - 'A';
            if (pos < 0 || pos >= n) return shown;
            int[] perm = optionPermutation(examId, seedKey, questionId, n);
            return String.valueOf((char) ('A' + perm[pos]));
        }
        return shown;
    }

    /**
     * v1.9: lựa chọn (1 hoặc nhiều chữ cái hiển thị) → chữ cái GỐC, không trùng, đã sắp xếp ("BD" → "AC").
     * Chuỗi rỗng / chỉ toàn ký tự lạ → null (bỏ trống). Chữ cái ngoài phạm vi giữ nguyên (sẽ bị chấm sai).
     */
    public static String toOriginalSelection(JsonNode q, int examId, int seedKey, String shown, boolean shuffle) {
        if (shown == null) return null;
        int n = q.path("options").size();
        int[] perm = shuffle && shufflesOptions(q) ? optionPermutation(examId, seedKey, q.path("id").asLong(), n) : null;
        TreeSet<Character> set = new TreeSet<>();
        for (char ch : shown.toCharArray()) {
            if (ch < 'A' || ch > 'Z') continue;
            int pos = ch - 'A';
            set.add(perm != null && pos < n ? (char) ('A' + perm[pos]) : ch);
        }
        if (set.isEmpty()) return null;
        StringBuilder sb = new StringBuilder();
        set.forEach(sb::append);
        return sb.toString();
    }
}
