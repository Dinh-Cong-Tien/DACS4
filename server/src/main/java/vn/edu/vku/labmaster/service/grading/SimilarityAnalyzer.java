package vn.edu.vku.labmaster.service.grading;

import vn.edu.vku.labmaster.entity.SimilarityLevel;

import java.util.*;

/**
 * v1.16 – phân tích độ giống giữa các bài nộp Java của 1 bài tập (hàm THUẦN, docs/05 Mục 15, ADR-019).
 *
 * <p>Nguyên tắc: code giống nhau có thể hoàn toàn hợp lệ (bài đơn giản, cùng code mẫu, cùng cách học). Bộ phân tích
 * KHÔNG kết luận chép bài – chỉ xếp mức "cần xem" kèm lý do cụ thể để giảng viên tự quyết định:
 * <ol>
 *   <li>Bỏ code mẫu của đề: dòng (đã trim) có trong file .java của đề → xóa trắng (giữ số dòng); file giống hệt file
 *       đề → bỏ cả file. Dòng chỉ gồm dấu ({@code }}, {@code {}…) không coi là code mẫu (bỏ đi sẽ làm méo cấu trúc).
 *       Câu lệnh {@code package} / {@code import} không tính.</li>
 *   <li>Bài &lt; {@value #MIN_TOKENS} token cấu trúc → không xếp mức ("Bài quá ngắn để so sánh").</li>
 *   <li>Winnowing k = {@value #K}, cửa sổ {@value #W}: {@code structural} trên token cấu trúc (tên → ID, literal → LIT),
 *       {@code verbatim} trên token nguyên văn; độ giống = |F(A)∩F(B)| / min(|F(A)|, |F(B)|).</li>
 *   <li>So với mức chung của lớp: cặp <b>bất thường</b> khi structural ≥ max(0.6, trung vị + 0.25).</li>
 *   <li>Đặc điểm hiếm chung = chỉ đúng 2 bài này có (chú thích ≥ 12 ký tự, tên ≥ 4 ký tự không phổ biến, chuỗi ≥ 6
 *       ký tự). Chỉ xét khi lớp có ≥ {@value #MIN_FOR_RARE} bài được so (ít hơn thì "chỉ 2 bài có" không mang thông
 *       tin gì).</li>
 * </ol>
 */
public final class SimilarityAnalyzer {

    private SimilarityAnalyzer() {}

    public static final int K = 6;
    public static final int W = 4;
    public static final int MIN_TOKENS = 40;
    public static final int MIN_FOR_RARE = 4;
    /** Đoạn trùng hiển thị ở màn so sánh phải dài ≥ số token này (đoạn ngắn hơn là trùng ngẫu nhiên). */
    static final int MIN_MATCH_TOKENS = 10;
    static final int MAX_MATCHES = 300;

    public static final String SHORT = "Bài quá ngắn để so sánh";
    public static final String NO_JAVA = "Không có file .java";

    /** Tên phổ biến – không bao giờ là "đặc điểm hiếm" (so không phân biệt hoa thường). */
    static final Set<String> COMMON_IDENTIFIERS = lower(List.of(
            "main", "args", "input", "scanner", "result", "count", "index", "temp", "value", "list", "array", "sum",
            "total", "number", "string", "length", "size", "data", "node", "left", "right", "Main", "Solution",
            // từ đặt tên thông dụng
            "line", "lines", "text", "word", "words", "name", "names", "item", "items", "element", "elements", "key",
            "keys", "values", "first", "last", "next", "prev", "previous", "current", "head", "tail", "root", "child",
            "children", "parent", "start", "end", "step", "max", "min", "maximum", "minimum", "avg", "average", "mean",
            "answer", "output", "res", "ret", "flag", "found", "check", "valid", "isValid", "test", "tests", "num",
            "nums", "numbers", "arr", "matrix", "grid", "row", "rows", "col", "cols", "column", "columns", "width",
            "height", "point", "points", "score", "scores", "student", "students", "person", "people", "info",
            "file", "path", "reader", "writer", "buffer", "builder", "stack", "queue", "map", "set", "graph", "edge",
            "edges", "dist", "distance", "visited", "cost", "price", "amount", "money", "time", "date", "year", "month",
            "day", "hour", "minute", "second", "power", "base", "mid", "low", "high", "lo", "hi", "pos", "position",
            "target", "source", "dest", "from", "to", "other", "obj", "object", "self", "type", "kind", "mode", "state",
            "status", "message", "msg", "error", "err", "exception", "num1", "num2", "str", "str1", "str2", "tmp",
            "swap", "sort", "search", "find", "add", "remove", "insert", "delete", "update", "get", "set", "print",
            "display", "show", "read", "write", "solve", "compute", "calculate", "process", "run", "init", "reset",
            "isEmpty", "isPrime", "prime", "primes", "factorial", "fibonacci", "fib", "gcd", "lcm", "reverse",
            "even", "odd", "positive", "negative", "digit", "digits", "char", "chars", "character", "characters",
            "letter", "letters", "vowel", "vowels", "sentence", "array1", "array2", "list1", "list2",
            "tong", "dem", "ketqua", "ketQua", "mang", "chuoi", "danhsach", "danhSach", "soLuong", "dong", "cot",
            // API Java hay dùng
            "System", "out", "println", "printf", "print", "format", "String", "Integer", "Double", "Long", "Float",
            "Boolean", "Character", "Math", "Scanner", "nextInt", "nextLine", "nextDouble", "nextLong", "hasNext",
            "hasNextInt", "hasNextLine", "close", "parseInt", "parseDouble", "valueOf", "toString", "equals",
            "hashCode", "compareTo", "charAt", "substring", "split", "trim", "strip", "toUpperCase", "toLowerCase",
            "contains", "indexOf", "isDigit", "isLetter", "ArrayList", "LinkedList", "HashMap", "TreeMap", "HashSet",
            "TreeSet", "List", "Map", "Set", "Arrays", "Collections", "Iterator", "StringBuilder", "append",
            "BufferedReader", "InputStreamReader", "readLine", "IOException", "Exception", "RuntimeException",
            "Object", "Override", "sqrt", "pow", "abs", "random", "Random", "nextDouble", "stream", "forEach",
            "put", "getOrDefault", "containsKey", "entrySet", "getKey", "getValue", "keySet", "push", "pop", "peek",
            "poll", "offer", "asList", "fill", "copyOf", "MAX_VALUE", "MIN_VALUE", "util", "java", "lang", "io"));

    // ================================================================== kiểu dữ liệu

    public record SourceFile(String path, String content) {}

    public record Submission(int computerId, List<SourceFile> files) {}

    public record Reason(String code, String text) {}

    public record Pair(int a, int b, double structural, double verbatim, SimilarityLevel level, List<Reason> reasons) {}

    public record Skipped(int computerId, String reason) {}

    /** compared = số bài được so (không tính bài bị bỏ qua); pairs = MỌI cặp (kể cả NONE), a &lt; b. */
    public record Report(double median, double p90, int compared, List<Pair> pairs, List<Skipped> skipped) {}

    /** 1 đoạn trùng (dòng 1-based, bao gồm 2 đầu). */
    public record Match(String fileA, List<Integer> linesA, String fileB, List<Integer> linesB) {}

    // ================================================================== phân tích cả lớp

    public static Report analyze(List<Submission> submissions, List<SourceFile> starter) {
        Starter st = Starter.of(starter);
        List<Prepared> all = new ArrayList<>();
        List<Skipped> skipped = new ArrayList<>();
        for (Submission s : submissions) {
            if (s.files() == null || s.files().isEmpty()) {
                skipped.add(new Skipped(s.computerId(), NO_JAVA));
                continue;
            }
            Prepared p = prepare(s.computerId(), s.files(), st);
            all.add(p);
            if (p.structuralCount < MIN_TOKENS) skipped.add(new Skipped(s.computerId(), SHORT));
        }
        List<Prepared> analyzed = all.stream().filter(p -> p.structuralCount >= MIN_TOKENS)
                .sorted(Comparator.comparingInt(p -> p.computerId)).toList();

        // Đặc điểm hiếm: đếm số bài (mọi bài đọc được, kể cả bài ngắn – thận trọng hơn) có mỗi đặc điểm
        Map<String, Integer> commentFreq = new HashMap<>();
        Map<String, Integer> identFreq = new HashMap<>();
        Map<String, Integer> literalFreq = new HashMap<>();
        for (Prepared p : all) {
            p.comments.keySet().forEach(k -> commentFreq.merge(k, 1, Integer::sum));
            p.identifiers.forEach(k -> identFreq.merge(k, 1, Integer::sum));
            p.literals.forEach(k -> literalFreq.merge(k, 1, Integer::sum));
        }
        boolean rareEnabled = analyzed.size() >= MIN_FOR_RARE;

        double[][] sim = new double[analyzed.size()][analyzed.size()];
        List<Double> values = new ArrayList<>();
        for (int i = 0; i < analyzed.size(); i++) {
            for (int j = i + 1; j < analyzed.size(); j++) {
                sim[i][j] = containment(analyzed.get(i).structural, analyzed.get(j).structural);
                values.add(sim[i][j]);
            }
        }
        Collections.sort(values);
        double median = percentile(values, 0.5);
        double p90 = percentile(values, 0.9);
        double unusualAt = Math.max(0.6, median + 0.25);

        List<Pair> pairs = new ArrayList<>();
        for (int i = 0; i < analyzed.size(); i++) {
            for (int j = i + 1; j < analyzed.size(); j++) {
                Prepared a = analyzed.get(i), b = analyzed.get(j);
                double s = sim[i][j];
                double v = containment(a.verbatim, b.verbatim);
                List<String> rc = new ArrayList<>(), ri = new ArrayList<>(), rl = new ArrayList<>();
                if (rareEnabled) {
                    for (var e : a.comments.entrySet()) {
                        if (commentFreq.get(e.getKey()) == 2 && b.comments.containsKey(e.getKey())) rc.add(e.getValue());
                    }
                    for (String x : a.identifiers) if (identFreq.get(x) == 2 && b.identifiers.contains(x)) ri.add(x);
                    for (String x : a.literals) if (literalFreq.get(x) == 2 && b.literals.contains(x)) rl.add(x);
                }
                pairs.add(classify(a.computerId, b.computerId, s, v, median, unusualAt, rc, ri, rl));
            }
        }
        skipped.sort(Comparator.comparingInt(Skipped::computerId));
        return new Report(round3(median), round3(p90), analyzed.size(), pairs, skipped);
    }

    /** Xếp mức + lý do cho 1 cặp (tách riêng để test được). */
    static Pair classify(int a, int b, double structural, double verbatim, double median, double unusualAt,
                         List<String> rareComments, List<String> rareIdents, List<String> rareLiterals) {
        boolean unusual = structural >= unusualAt;
        int rare = rareComments.size() + rareIdents.size() + rareLiterals.size();
        SimilarityLevel level;
        if (unusual && (verbatim >= 0.8 || rare >= 3)) level = SimilarityLevel.HIGH;
        else if (unusual || rare >= 2) level = SimilarityLevel.REVIEW;
        else if (structural >= 0.5) level = SimilarityLevel.LOW;
        else level = SimilarityLevel.NONE;

        List<Reason> reasons = new ArrayList<>();
        if (level == SimilarityLevel.HIGH || level == SimilarityLevel.REVIEW) {
            reasons.add(new Reason("STRUCTURE", "Cấu trúc giống " + pct(structural) + " (mức chung của lớp "
                    + pct(median) + ")"));
            if (verbatim >= 0.8) reasons.add(new Reason("VERBATIM", "Giống nguyên văn " + pct(verbatim) + " (kể cả tên biến)"));
            if (!rareComments.isEmpty()) {
                reasons.add(new Reason("COMMENT", "Cùng chú thích hiếm: " + joinQuoted(sortedLimit(rareComments, 3), 80)));
            }
            if (!rareIdents.isEmpty()) {
                reasons.add(new Reason("IDENT", "Cùng tên hiếm: " + String.join(", ", sortedLimit(rareIdents, 8))));
            }
            if (!rareLiterals.isEmpty()) {
                reasons.add(new Reason("LITERAL", "Cùng chuỗi hiếm: " + joinQuoted(sortedLimit(rareLiterals, 3), 60)));
            }
        } else if (level == SimilarityLevel.LOW) {
            reasons.add(new Reason("COMMON", "Giống ở mức thường gặp với đề này"));
        }
        return new Pair(a, b, round3(structural), round3(verbatim), level, List.copyOf(reasons));
    }

    /** Độ giống 1 cặp (không có mức nền của lớp) – dùng cho màn so sánh cặp chưa được lưu. {structural, verbatim}. */
    public static double[] compare(List<SourceFile> a, List<SourceFile> b, List<SourceFile> starter) {
        Starter st = Starter.of(starter);
        Prepared pa = prepare(0, a, st), pb = prepare(1, b, st);
        return new double[]{round3(containment(pa.structural, pb.structural)), round3(containment(pa.verbatim, pb.verbatim))};
    }

    // ================================================================== đoạn trùng cho màn so sánh

    /** Các đoạn trùng dấu vân tay cấu trúc (đã bỏ code mẫu), gộp liền nhau; sắp theo file A rồi dòng. */
    public static List<Match> matches(List<SourceFile> filesA, List<SourceFile> filesB, List<SourceFile> starter) {
        Starter st = Starter.of(starter);
        Prepared a = prepare(0, filesA, st), b = prepare(1, filesB, st);
        record Run(int fa, int i, int fb, int j, int len) {}
        List<Run> runs = new ArrayList<>();
        for (int fa = 0; fa < a.files.size(); fa++) {
            long[] ha = a.files.get(fa).structHashes;
            for (int fb = 0; fb < b.files.size(); fb++) {
                long[] hb = b.files.get(fb).structHashes;
                if (ha.length == 0 || hb.length == 0) continue;
                Map<Long, List<Integer>> pos = new HashMap<>();
                for (int j = 0; j < hb.length; j++) {
                    List<Integer> l = pos.computeIfAbsent(hb[j], x -> new ArrayList<>());
                    if (l.size() < 64) l.add(j);
                }
                for (int i = 0; i < ha.length; i++) {
                    List<Integer> js = pos.get(ha[i]);
                    if (js == null) continue;
                    for (int j : js) {
                        if (i > 0 && j > 0 && ha[i - 1] == hb[j - 1]) continue; // không phải điểm bắt đầu
                        int len = 1;
                        while (i + len < ha.length && j + len < hb.length && ha[i + len] == hb[j + len]) len++;
                        if (len + K - 1 >= MIN_MATCH_TOKENS) runs.add(new Run(fa, i, fb, j, len));
                    }
                }
            }
        }
        runs.sort(Comparator.comparingInt(Run::len).reversed().thenComparingInt(Run::fa).thenComparingInt(Run::i));
        Map<Integer, BitSet> usedA = new HashMap<>(), usedB = new HashMap<>();
        List<int[]> chosen = new ArrayList<>(); // fa, lineA1, lineA2, fb, lineB1, lineB2
        for (Run r : runs) {
            if (chosen.size() >= MAX_MATCHES) break;
            int endA = r.i + r.len + K - 2, endB = r.j + r.len + K - 2;
            BitSet ua = usedA.computeIfAbsent(r.fa, x -> new BitSet()), ub = usedB.computeIfAbsent(r.fb, x -> new BitSet());
            if (!ua.get(r.i, endA + 1).isEmpty() || !ub.get(r.j, endB + 1).isEmpty()) continue;
            PFile pa = a.files.get(r.fa), pb = b.files.get(r.fb);
            if (pa.words[endA + 1] - pa.words[r.i] < 3) continue; // chỉ toàn dấu ngoặc / dấu câu
            ua.set(r.i, endA + 1);
            ub.set(r.j, endB + 1);
            // Tách đoạn tại dòng code mẫu nằm giữa (đã bỏ trước khi so) để màn so sánh không tô phần của đề
            int from = 0, span = endA - r.i;
            for (int t = 1; t <= span + 1; t++) {
                boolean cut = t > span
                        || crossesStarter(pa, pa.lines[r.i + t - 1], pa.lines[r.i + t])
                        || crossesStarter(pb, pb.lines[r.j + t - 1], pb.lines[r.j + t]);
                if (!cut) continue;
                int a1 = r.i + from, a2 = r.i + t - 1, b1 = r.j + from, b2 = r.j + t - 1;
                if (pa.words[a2 + 1] - pa.words[a1] >= 1) {
                    chosen.add(new int[]{r.fa, pa.lines[a1], pa.lines[a2], r.fb, pb.lines[b1], pb.lines[b2]});
                }
                from = t;
            }
        }
        chosen.sort(Comparator.<int[]>comparingInt(x -> x[0]).thenComparingInt(x -> x[3])
                .thenComparingInt(x -> x[1]).thenComparingInt(x -> x[4]));
        // gộp đoạn liền nhau (cùng cặp file, cách ≤ 1 dòng ở CẢ hai bên, cùng chiều)
        List<int[]> merged = new ArrayList<>();
        for (int[] m : chosen) {
            int[] last = merged.isEmpty() ? null : merged.get(merged.size() - 1);
            if (last != null && last[0] == m[0] && last[3] == m[3] && m[1] <= last[2] + 1 && m[1] >= last[1]
                    && m[4] <= last[5] + 1 && m[4] >= last[4]) {
                last[2] = Math.max(last[2], m[2]);
                last[5] = Math.max(last[5], m[5]);
            } else {
                merged.add(m.clone());
            }
        }
        List<Match> out = new ArrayList<>();
        for (int[] m : merged) {
            out.add(new Match(a.files.get(m[0]).path, List.of(m[1], m[2]), b.files.get(m[3]).path, List.of(m[4], m[5])));
        }
        return out;
    }

    /** Giữa dòng {@code l1} và {@code l2} (không tính 2 đầu) có dòng code mẫu đã bỏ không. */
    private static boolean crossesStarter(PFile f, int l1, int l2) {
        if (l2 - l1 < 2) return false;
        int n = f.starterLines.nextSetBit(l1 + 1);
        return n >= 0 && n < l2;
    }

    // ================================================================== chuẩn bị 1 bài

    /** Code mẫu của đề. */
    private record Starter(Set<String> lines, Set<String> contents, Set<String> identifiers, Set<String> literals) {
        static Starter of(List<SourceFile> files) {
            Set<String> lines = new HashSet<>(), contents = new HashSet<>(), idents = new HashSet<>(), lits = new HashSet<>();
            if (files != null) {
                for (SourceFile f : files) {
                    String c = normalizeNewlines(f.content());
                    contents.add(c.strip());
                    for (String l : c.split("\n")) {
                        String t = l.strip();
                        if (meaningful(t)) lines.add(t);
                    }
                    for (JavaLexer.Token t : JavaLexer.lex(c).tokens()) {
                        if (t.kind() == JavaLexer.Kind.IDENT) idents.add(t.text());
                        else if (t.kind() == JavaLexer.Kind.STRING) lits.add(stringContent(t.text()));
                    }
                }
            }
            return new Starter(lines, contents, idents, lits);
        }
    }

    private static final class PFile {
        String path;
        long[] structHashes;
        int[] lines; // dòng của từng token cấu trúc
        int[] words; // words[i] = số token có chữ (tên / từ khóa / literal) trong [0, i)
        BitSet starterLines = new BitSet(); // dòng (1-based) đã bỏ vì thuộc code mẫu của đề
    }

    private static final class Prepared {
        int computerId;
        int structuralCount;
        final List<PFile> files = new ArrayList<>();
        final Set<Long> structural = new HashSet<>();
        final Set<Long> verbatim = new HashSet<>();
        final Map<String, String> comments = new TreeMap<>(); // khóa chuẩn hóa → bản hiển thị
        final Set<String> identifiers = new TreeSet<>();
        final Set<String> literals = new TreeSet<>();
    }

    private static Prepared prepare(int computerId, List<SourceFile> files, Starter st) {
        Prepared p = new Prepared();
        p.computerId = computerId;
        List<SourceFile> sorted = new ArrayList<>(files == null ? List.of() : files);
        sorted.sort(Comparator.comparing(SourceFile::path));
        for (SourceFile f : sorted) {
            String c = normalizeNewlines(f.content() == null ? "" : f.content());
            if (st.contents.contains(c.strip())) continue; // file giống hệt file đề
            String[] lines = c.split("\n", -1);
            StringBuilder sb = new StringBuilder();
            BitSet removed = new BitSet();
            for (int i = 0; i < lines.length; i++) {
                if (i > 0) sb.append('\n');
                if (!st.lines.contains(lines[i].strip())) sb.append(lines[i]);
                else removed.set(i + 1);
            }
            JavaLexer.Result lex = JavaLexer.lex(sb.toString());
            List<JavaLexer.Token> toks = dropPackageAndImports(lex.tokens());
            List<String> struct = new ArrayList<>(toks.size()), verb = new ArrayList<>(toks.size());
            int[] lineOf = new int[toks.size()];
            int[] words = new int[toks.size() + 1];
            for (int i = 0; i < toks.size(); i++) {
                JavaLexer.Token t = toks.get(i);
                words[i + 1] = words[i] + (t.kind() == JavaLexer.Kind.OP ? 0 : 1);
                struct.add(t.kind() == JavaLexer.Kind.IDENT ? "ID" : t.isLiteral() ? "LIT" : t.text());
                verb.add(t.text());
                lineOf[i] = t.line();
                if (t.kind() == JavaLexer.Kind.IDENT && t.text().length() >= 4
                        && !COMMON_IDENTIFIERS.contains(t.text().toLowerCase(Locale.ROOT))
                        && !st.identifiers.contains(t.text())) {
                    p.identifiers.add(t.text());
                } else if (t.kind() == JavaLexer.Kind.STRING) {
                    String s = stringContent(t.text());
                    if (s.strip().length() >= 6 && !st.literals.contains(s)) p.literals.add(s);
                }
            }
            for (JavaLexer.Comment cm : lex.comments()) {
                String key = normalizeComment(cm.text());
                if (key.length() >= 12 && key.chars().filter(Character::isLetter).count() >= 3) {
                    p.comments.putIfAbsent(key, displayComment(cm.text()));
                }
            }
            long[] sh = kgrams(struct);
            p.structural.addAll(winnow(sh));
            p.verbatim.addAll(winnow(kgrams(verb)));
            p.structuralCount += struct.size();
            PFile pf = new PFile();
            pf.path = f.path();
            pf.structHashes = sh;
            pf.lines = lineOf;
            pf.words = words;
            pf.starterLines = removed;
            p.files.add(pf);
        }
        return p;
    }

    /** Bỏ {@code package …;} và {@code import …;} (không phải lời giải, ai cũng có). */
    static List<JavaLexer.Token> dropPackageAndImports(List<JavaLexer.Token> in) {
        List<JavaLexer.Token> out = new ArrayList<>(in.size());
        boolean skipping = false;
        for (JavaLexer.Token t : in) {
            if (!skipping && t.kind() == JavaLexer.Kind.KEYWORD && ("package".equals(t.text()) || "import".equals(t.text()))) {
                skipping = true;
                continue;
            }
            if (skipping) {
                if (";".equals(t.text())) skipping = false;
                continue;
            }
            out.add(t);
        }
        return out;
    }

    // ================================================================== dấu vân tay

    static long[] kgrams(List<String> tokens) {
        int n = tokens.size() - K + 1;
        if (n <= 0) return new long[0];
        long[] th = new long[tokens.size()];
        for (int i = 0; i < th.length; i++) th[i] = mix(tokens.get(i).hashCode());
        long[] out = new long[n];
        for (int i = 0; i < n; i++) {
            long h = 1125899906842597L;
            for (int k = 0; k < K; k++) h = h * 1_000_003L + th[i + k];
            out[i] = mix64(h);
        }
        return out;
    }

    /** Winnowing: mỗi cửa sổ W k-gram liên tiếp chọn giá trị nhỏ nhất (lấy vị trí phải nhất khi bằng). */
    static Set<Long> winnow(long[] h) {
        Set<Long> out = new HashSet<>();
        if (h.length == 0) return out;
        if (h.length < W) {
            long m = Long.MAX_VALUE;
            for (long x : h) m = Math.min(m, x);
            out.add(m);
            return out;
        }
        for (int i = 0; i + W <= h.length; i++) {
            long m = h[i];
            for (int k = 1; k < W; k++) if (h[i + k] <= m) m = h[i + k];
            out.add(m);
        }
        return out;
    }

    static double containment(Set<Long> a, Set<Long> b) {
        if (a.isEmpty() || b.isEmpty()) return 0;
        Set<Long> small = a.size() <= b.size() ? a : b, big = small == a ? b : a;
        int inter = 0;
        for (Long x : small) if (big.contains(x)) inter++;
        return (double) inter / small.size();
    }

    static double percentile(List<Double> sorted, double q) {
        if (sorted.isEmpty()) return 0;
        double pos = (sorted.size() - 1) * q;
        int lo = (int) Math.floor(pos), hi = (int) Math.ceil(pos);
        return sorted.get(lo) + (sorted.get(hi) - sorted.get(lo)) * (pos - lo);
    }

    // ================================================================== tiện ích

    private static long mix(int h) {
        return mix64(h * 0x9E3779B97F4A7C15L);
    }

    private static long mix64(long z) {
        z = (z ^ (z >>> 30)) * 0xBF58476D1CE4E5B9L;
        z = (z ^ (z >>> 27)) * 0x94D049BB133111EBL;
        return z ^ (z >>> 31);
    }

    static String normalizeNewlines(String s) {
        return s.replace("\r\n", "\n").replace('\r', '\n').replace("﻿", "");
    }

    /** Dòng có ít nhất 1 chữ / số mới được coi là code mẫu (dòng chỉ có dấu ngoặc thì không). */
    private static boolean meaningful(String line) {
        for (int i = 0; i < line.length(); i++) if (Character.isLetterOrDigit(line.charAt(i))) return true;
        return false;
    }

    /** Bỏ dấu chú thích, gộp khoảng trắng, chữ thường. */
    static String normalizeComment(String c) {
        String s = c.strip();
        if (s.startsWith("//")) s = s.substring(2);
        else {
            if (s.startsWith("/*")) s = s.substring(2);
            if (s.endsWith("*/")) s = s.substring(0, s.length() - 2);
            s = s.replaceAll("(?m)^\\s*\\*+", " ");
        }
        s = s.replaceAll("^[/*\\s]+", "");
        return s.replaceAll("\\s+", " ").strip().toLowerCase(Locale.ROOT);
    }

    private static String displayComment(String c) {
        String s = c.strip();
        int nl = s.indexOf('\n');
        if (nl >= 0) s = s.substring(0, nl).strip() + " …";
        return s;
    }

    private static String stringContent(String literal) {
        if (literal.startsWith("\"\"\"")) {
            return literal.length() >= 6 ? literal.substring(3, literal.length() - 3) : literal.substring(3);
        }
        if (literal.length() >= 2 && literal.endsWith("\"")) return literal.substring(1, literal.length() - 1);
        return literal.substring(1);
    }

    private static List<String> sortedLimit(List<String> in, int n) {
        return in.stream().sorted().limit(n).toList();
    }

    private static String joinQuoted(List<String> in, int clip) {
        StringJoiner j = new StringJoiner(", ");
        for (String s : in) j.add("\"" + (s.length() > clip ? s.substring(0, clip) + "…" : s) + "\"");
        return j.toString();
    }

    static String pct(double x) {
        return Math.round(x * 100) + "%";
    }

    static double round3(double x) {
        return Math.round(x * 1000) / 1000.0;
    }

    private static Set<String> lower(Collection<String> s) {
        Set<String> out = new HashSet<>();
        for (String x : s) out.add(x.toLowerCase(Locale.ROOT));
        return Collections.unmodifiableSet(out);
    }
}
