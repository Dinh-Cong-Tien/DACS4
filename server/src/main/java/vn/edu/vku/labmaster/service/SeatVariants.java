package vn.edu.vku.labmaster.service;

import com.fasterxml.jackson.databind.JsonNode;

import java.util.*;

/**
 * v1.17 – mã đề theo chỗ ngồi (docs/05 Mục 16, ADR-020). Hàm thuần, không đụng CSDL.
 *
 * <ul>
 *   <li>Mã đề = {@code 101 + k}, k = 0..K−1 (K = {@code exam_data.variants.count}, 2–8).</li>
 *   <li>Máy có chỗ (r, c) 0-based: K ≥ 4 → {@code k = (c + 2r) mod K} – 8 máy xung quanh (kể cả chéo) đều khác mã đề
 *       (hiệu của 2 ô kề nhau ∈ {±1, ±2, ±3} không chia hết cho K ≥ 4); K = 3 → {@code (c + 2r) mod 3} và K = 2 →
 *       {@code (r + c) mod 2}: trên/dưới/trái/phải khác mã đề, chéo có thể trùng.</li>
 *   <li>Máy chưa xếp chỗ: lần lượt nhận mã đề đang ít máy nhất (hòa → mã nhỏ hơn), theo thứ tự computerId.</li>
 * </ul>
 */
public final class SeatVariants {

    public static final int FIRST_CODE = 101;
    public static final int MIN_COUNT = 2;
    public static final int MAX_COUNT = 8;

    /** Máy cần gán: id + chỗ ngồi (null = chưa xếp chỗ). */
    public record Seat(int computerId, Short row, Short col) {
        boolean seated() { return row != null && col != null; }
    }

    private SeatVariants() {}

    /** Đề ở chế độ MÃ ĐỀ: có {@code variants.count} hợp lệ. */
    public static boolean isVariants(JsonNode examData) {
        return variantCount(examData) >= MIN_COUNT;
    }

    /** K (2–8) hoặc 0 nếu không phải chế độ MÃ ĐỀ. */
    public static int variantCount(JsonNode examData) {
        if (examData == null) return 0;
        JsonNode v = examData.get("variants");
        if (v == null || !v.isObject()) return 0;
        int k = v.path("count").asInt(0);
        return k >= MIN_COUNT && k <= MAX_COUNT ? k : 0;
    }

    /** {@code VARIANTS} | {@code PER_MACHINE} (đề có {@code sections} hoặc {@code source}) | {@code LEGACY}. */
    public static String mode(JsonNode examData) {
        if (isVariants(examData)) return "VARIANTS";
        if (examData != null && (examData.hasNonNull("sections") || examData.hasNonNull("source"))) return "PER_MACHINE";
        return "LEGACY";
    }

    /** Chỉ số k (0..K−1) của chỗ (r, c). */
    public static int colour(int row, int col, int k) {
        int v = k == 2 ? row + col : col + 2 * row;
        return Math.floorMod(v, k);
    }

    public static int codeFor(int row, int col, int k) {
        return FIRST_CODE + colour(row, col, k);
    }

    public static boolean validCode(int code, int k) {
        return code >= FIRST_CODE && code < FIRST_CODE + k;
    }

    /** Mã đề đang ít máy nhất (hòa → mã nhỏ hơn). {@code counts}: mã đề → số máy. */
    public static int leastUsed(Map<Integer, Integer> counts, int k) {
        int best = FIRST_CODE;
        int bestN = Integer.MAX_VALUE;
        for (int code = FIRST_CODE; code < FIRST_CODE + k; code++) {
            int n = counts.getOrDefault(code, 0);
            if (n < bestN) {
                best = code;
                bestN = n;
            }
        }
        return best;
    }

    /**
     * Gán mã đề cho các máy CHƯA có (máy trong {@code existing} giữ nguyên). Máy có chỗ → công thức; còn lại → ít máy
     * nhất theo thứ tự computerId (đếm cả máy đã gán và máy có chỗ vừa gán).
     * @return computerId → mã đề, chỉ gồm các máy mới gán
     */
    public static Map<Integer, Integer> plan(Collection<Seat> seats, int k, Map<Integer, Integer> existing) {
        Map<Integer, Integer> counts = new HashMap<>();
        existing.values().forEach(code -> counts.merge(code, 1, Integer::sum));
        Map<Integer, Integer> out = new LinkedHashMap<>();
        List<Seat> unseated = new ArrayList<>();
        for (Seat s : seats) {
            if (existing.containsKey(s.computerId()) || out.containsKey(s.computerId())) continue;
            if (s.seated()) {
                int code = codeFor(s.row(), s.col(), k);
                out.put(s.computerId(), code);
                counts.merge(code, 1, Integer::sum);
            } else {
                unseated.add(s);
            }
        }
        unseated.sort(Comparator.comparingInt(Seat::computerId));
        for (Seat s : unseated) {
            if (out.containsKey(s.computerId())) continue;
            int code = leastUsed(counts, k);
            out.put(s.computerId(), code);
            counts.merge(code, 1, Integer::sum);
        }
        return out;
    }
}
