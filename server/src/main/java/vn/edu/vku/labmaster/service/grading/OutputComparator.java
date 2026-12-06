package vn.edu.vku.labmaster.service.grading;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/**
 * v1.16 – so đầu ra của bài với kết quả mong đợi (hàm thuần). Mọi chế độ chuẩn hóa xuống dòng {@code \r\n}/{@code \r}
 * → {@code \n} (Server Windows: {@code println} in {@code \r\n}).
 * <ul>
 *   <li>{@code LINES}: bỏ khoảng trắng cuối mỗi dòng và các dòng trống ở cuối.</li>
 *   <li>{@code TOKENS}: so dãy từ cách nhau bởi khoảng trắng bất kỳ.</li>
 *   <li>{@code EXACT}: giống từng ký tự.</li>
 * </ul>
 */
public final class OutputComparator {

    private OutputComparator() {}

    public static boolean matches(GradingConfig.CompareMode mode, String actual, String expected) {
        String a = newlines(actual == null ? "" : actual);
        String e = newlines(expected == null ? "" : expected);
        return switch (mode) {
            case EXACT -> a.equals(e);
            case TOKENS -> tokens(a).equals(tokens(e));
            case LINES -> lines(a).equals(lines(e));
        };
    }

    static String newlines(String s) {
        return s.replace("\r\n", "\n").replace('\r', '\n');
    }

    static List<String> lines(String s) {
        List<String> out = new ArrayList<>();
        for (String l : s.split("\n", -1)) out.add(l.stripTrailing());
        while (!out.isEmpty() && out.get(out.size() - 1).isEmpty()) out.remove(out.size() - 1);
        return out;
    }

    static List<String> tokens(String s) {
        String t = s.strip();
        if (t.isEmpty()) return List.of();
        return Arrays.asList(t.split("\\s+"));
    }
}
