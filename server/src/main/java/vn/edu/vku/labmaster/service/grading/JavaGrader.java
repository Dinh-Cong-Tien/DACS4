package vn.edu.vku.labmaster.service.grading;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import vn.edu.vku.labmaster.entity.GradeStatus;

import java.io.IOException;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.security.SecureRandom;
import java.util.*;
import java.util.stream.Stream;

/**
 * v1.16 – máy chấm Java (docs/05 Mục 15). Mỗi lần chấm: thư mục tạm riêng trong {@code workRoot} → ghi mã nguồn →
 * {@code javac} (30 s) → tìm lớp main → chạy từng test bằng {@code java} (giới hạn thời gian / đầu ra, hủy cả cây tiến
 * trình) → so đầu ra → xóa thư mục tạm. Không giữ trạng thái – dùng chung được giữa nhiều luồng.
 */
public class JavaGrader {

    private static final Logger log = LoggerFactory.getLogger(JavaGrader.class);

    public static final long COMPILE_TIMEOUT_MS = 30_000;
    public static final int STDOUT_LIMIT = 1024 * 1024;
    public static final int STDERR_LIMIT = 64 * 1024;
    public static final int COMPILE_OUTPUT_LIMIT = 8 * 1024;
    public static final int ACTUAL_LIMIT = 2 * 1024;
    public static final int STDERR_KEEP = 1024;
    /** run-solution: tổng thời gian tối đa (đồng bộ trong request). */
    public static final long SOLUTION_BUDGET_MS = 60_000;
    /**
     * v1.19: thời gian khởi động JVM cộng thêm vào hạn chạy mỗi test. {@code timeLimitMs} (500–10000) là thời gian cho
     * CHƯƠNG TRÌNH; trước đây hạn gửi xuống tiến trình gồm cả khởi động JVM (≈ 0,3–1 s trên máy phòng lab nguội) →
     * timeLimitMs = 500 làm bài đúng in "Hello" vẫn bị TIME_LIMIT.
     */
    public static final long JVM_STARTUP_MS = 1000;

    public static final String PASSED = "PASSED";
    public static final String WRONG_ANSWER = "WRONG_ANSWER";
    public static final String TIME_LIMIT = "TIME_LIMIT";
    public static final String RUNTIME_ERROR = "RUNTIME_ERROR";
    public static final String OUTPUT_LIMIT = "OUTPUT_LIMIT";
    public static final String OK = "OK";

    static final String NO_MAIN = "Không tìm thấy hàm main (public static void main(String[] args))";

    /** Đường dẫn javac / java. */
    public record Tools(String javac, String java) {
        /**
         * Cấu hình (không trống) → dùng; không thì {@code <java.home>/bin/javac(.exe)} nếu tồn tại; không thì tên lệnh
         * trong PATH.
         */
        public static Tools detect(String javacCfg, String javaCfg) {
            return new Tools(pick(javacCfg, "javac"), pick(javaCfg, "java"));
        }

        private static String pick(String cfg, String exe) {
            if (cfg != null && !cfg.isBlank()) return cfg.strip();
            String home = System.getProperty("java.home");
            if (home != null) {
                boolean win = System.getProperty("os.name", "").toLowerCase(Locale.ROOT).contains("win");
                Path p = Paths.get(home, "bin", win ? exe + ".exe" : exe);
                if (Files.isRegularFile(p)) return p.toString();
            }
            return exe;
        }
    }

    public record TestOutcome(String name, String status, int points, int earned, long timeMs, String actual,
                              String stderr) {}

    /**
     * @param message lỗi biên dịch (đã bỏ đường dẫn tạm) / thông báo NO_SOURCE / ERROR
     */
    public record Outcome(GradeStatus status, String message, String mainClass, List<TestOutcome> tests,
                          BigDecimal score, BigDecimal maxScore, int passed, int total) {}

    private final ProcessRunner runner;
    private final Tools tools;
    private final Path workRoot;
    private final SecureRandom random = new SecureRandom();

    public JavaGrader(ProcessRunner runner, Tools tools, Path workRoot) {
        this.runner = runner;
        this.tools = tools;
        this.workRoot = workRoot;
    }

    public Tools tools() {
        return tools;
    }

    public Path workRoot() {
        return workRoot;
    }

    /** Chấm bài nộp (đầy đủ trạng thái + điểm). {@code label} dùng đặt tên thư mục tạm (vd. "5-12"). */
    public Outcome grade(String label, List<SourceFiles.Source> sources, GradingConfig cfg) {
        return execute(label, sources, cfg, false);
    }

    /** Chạy lời giải mẫu: test không có {@code expected} → {@code OK}; tổng ≤ 60 s. */
    public Outcome runSolution(List<SourceFiles.Source> sources, GradingConfig cfg) {
        return execute("run", sources, cfg, true);
    }

    private Outcome execute(String label, List<SourceFiles.Source> sources, GradingConfig cfg, boolean solution) {
        int total = cfg.tests().size();
        if (sources == null || sources.isEmpty()) {
            return new Outcome(GradeStatus.NO_SOURCE, "Bài nộp không có file .java", null, List.of(),
                    BigDecimal.ZERO.setScale(2), cfg.maxScore(), 0, total);
        }
        long deadline = System.currentTimeMillis() + SOLUTION_BUDGET_MS;
        Path dir = null;
        try {
            Files.createDirectories(workRoot);
            dir = workRoot.resolve(safeLabel(label) + "-" + Long.toHexString(random.nextLong() & Long.MAX_VALUE));
            Files.createDirectories(dir);
            List<String> rel = writeSources(dir, sources);
            Files.createDirectories(dir.resolve("classes"));

            // ---- biên dịch
            StringBuilder argfile = new StringBuilder();
            for (String r : rel) argfile.append('"').append(r.replace("\\", "/").replace("\"", "\\\"")).append("\"\n");
            Files.writeString(dir.resolve("sources.txt"), argfile, StandardCharsets.UTF_8);
            List<String> javac = List.of(tools.javac(), "-J-Dfile.encoding=UTF-8", "-J-Dstdout.encoding=UTF-8",
                    "-J-Dstderr.encoding=UTF-8", "-encoding", "UTF-8", "-nowarn", "-d", "classes", "@sources.txt");
            ProcessRunner.Result c;
            try {
                c = runner.run(javac, dir, null, COMPILE_TIMEOUT_MS, STDERR_LIMIT, STDERR_LIMIT);
            } catch (IOException e) {
                return error("Không chạy được javac (" + tools.javac() + "): " + e.getMessage(), cfg);
            }
            if (c.timedOut()) return error("Biên dịch quá " + COMPILE_TIMEOUT_MS / 1000 + " giây", cfg);
            if (c.exitCode() != 0) {
                String out = cleanOutput(text(c.stdout()) + text(c.stderr()), dir);
                if (out.isBlank()) out = "javac thoát với mã " + c.exitCode();
                return new Outcome(GradeStatus.COMPILE_ERROR, clip(out, COMPILE_OUTPUT_LIMIT), null, List.of(),
                        BigDecimal.ZERO.setScale(2), cfg.maxScore(), 0, total);
            }

            // ---- lớp main
            String main = resolveMain(sources, cfg.mainClass());
            if (main == null) {
                return new Outcome(GradeStatus.COMPILE_ERROR, NO_MAIN, null, List.of(), BigDecimal.ZERO.setScale(2),
                        cfg.maxScore(), 0, total);
            }

            // ---- chạy test
            List<String> java = List.of(tools.java(), "-Xmx256m", "-Xss64m", "-Dfile.encoding=UTF-8",
                    "-Dstdout.encoding=UTF-8", "-Dstderr.encoding=UTF-8", "-cp", "classes", main);
            List<TestOutcome> results = new ArrayList<>();
            int passedPoints = 0, passed = 0;
            for (GradingConfig.TestCase t : cfg.tests()) {
                long remaining = deadline - System.currentTimeMillis();
                if (solution && remaining <= 0) {
                    results.add(new TestOutcome(t.name(), TIME_LIMIT, t.points(), 0, 0, null,
                            "Bỏ qua – vượt tổng thời gian " + SOLUTION_BUDGET_MS / 1000 + " giây"));
                    continue;
                }
                long limit = cfg.timeLimitMs() + JVM_STARTUP_MS;
                if (solution) limit = Math.min(limit, remaining);
                ProcessRunner.Result r;
                try {
                    r = runner.run(java, dir, t.input().getBytes(StandardCharsets.UTF_8), limit, STDOUT_LIMIT, STDERR_LIMIT);
                } catch (IOException e) {
                    return error("Không chạy được java (" + tools.java() + "): " + e.getMessage(), cfg);
                }
                String actual = text(r.stdout());
                String stderr = cleanOutput(text(r.stderr()), dir);
                String status;
                if (r.timedOut()) status = TIME_LIMIT;
                else if (r.outputLimit()) status = OUTPUT_LIMIT;
                else if (r.exitCode() != 0) status = RUNTIME_ERROR;
                else if (solution && t.expected().isEmpty()) status = OK;
                else status = OutputComparator.matches(cfg.compareMode(), actual, t.expected()) ? PASSED : WRONG_ANSWER;
                int earned = PASSED.equals(status) ? t.points() : 0;
                if (earned > 0) {
                    passed++;
                    passedPoints += earned;
                }
                int keep = solution ? GradingConfig.MAX_IO_BYTES : ACTUAL_LIMIT;
                results.add(new TestOutcome(t.name(), status, t.points(), earned, r.timeMs(), clip(actual, keep),
                        stderr.isBlank() ? null : clip(stderr, STDERR_KEEP)));
            }
            BigDecimal score = score(cfg.maxScore(), passedPoints, cfg.totalPoints());
            return new Outcome(GradeStatus.DONE, null, main, results, score, cfg.maxScore(), passed, total);
        } catch (IOException e) {
            log.warn("Chấm bài {} lỗi: {}", label, e.toString());
            return error("Lỗi hệ thống khi chấm: " + e.getMessage(), cfg);
        } finally {
            deleteTree(dir);
        }
    }

    /** {@code maxScore × đạt / tổng}, làm tròn 2 số lẻ. */
    public static BigDecimal score(BigDecimal maxScore, int passedPoints, int totalPoints) {
        if (totalPoints <= 0) return BigDecimal.ZERO.setScale(2);
        return maxScore.multiply(BigDecimal.valueOf(passedPoints))
                .divide(BigDecimal.valueOf(totalPoints), 2, RoundingMode.HALF_UP);
    }

    private static Outcome error(String msg, GradingConfig cfg) {
        return new Outcome(GradeStatus.ERROR, msg, null, List.of(), null, cfg.maxScore(), 0, cfg.tests().size());
    }

    /**
     * Lớp chạy: cấu hình (tên đầy đủ, hoặc tên ngắn khớp 1 lớp có main → tên đầy đủ của lớp đó); không thì lớp có main –
     * ưu tiên tên {@code Main}, rồi file ở thư mục nông nhất, rồi theo tên. null = không có.
     */
    static String resolveMain(List<SourceFiles.Source> sources, String configured) {
        record Cand(String fqn, String simple, int depth) {}
        List<Cand> cands = new ArrayList<>();
        for (SourceFiles.Source s : sources) {
            List<JavaLexer.Token> tokens = JavaLexer.lex(s.text()).tokens();
            String pkg = JavaLexer.packageName(tokens);
            for (String bin : JavaLexer.mainClasses(tokens)) {
                String simple = bin.substring(bin.lastIndexOf('$') + 1);
                cands.add(new Cand(pkg == null ? bin : pkg + "." + bin, simple, SourceFiles.depth(s.path())));
            }
        }
        if (configured != null && !configured.isBlank()) {
            String c = configured.strip();
            if (!c.contains(".")) {
                for (Cand x : cands) if (x.simple().equals(c)) return x.fqn();
            }
            return c;
        }
        return cands.stream()
                .min(Comparator.comparing((Cand x) -> !"Main".equals(x.simple()))
                        .thenComparingInt(Cand::depth)
                        .thenComparing(Cand::fqn))
                .map(Cand::fqn).orElse(null);
    }

    private static List<String> writeSources(Path dir, List<SourceFiles.Source> sources) throws IOException {
        Path src = dir.resolve("src").normalize();
        List<String> rel = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        int i = 0;
        for (SourceFiles.Source s : sources) {
            String p = SourceFiles.normalize(s.path());
            if (p == null || !seen.add(p.toLowerCase(Locale.ROOT))) p = "_f" + (i) + "/" + fileName(s.path());
            i++;
            Path target = src.resolve(p).normalize();
            if (!target.startsWith(src)) continue;
            Files.createDirectories(target.getParent());
            Files.write(target, stripBom(s.bytes()));
            rel.add("src/" + p);
        }
        return rel;
    }

    private static String fileName(String p) {
        String n = p == null ? "Main.java" : p.replace('\\', '/');
        n = n.substring(n.lastIndexOf('/') + 1);
        return n.isBlank() || n.equals("..") ? "Main.java" : n;
    }

    static byte[] stripBom(byte[] b) {
        if (b.length >= 3 && (b[0] & 0xFF) == 0xEF && (b[1] & 0xFF) == 0xBB && (b[2] & 0xFF) == 0xBF) {
            return Arrays.copyOfRange(b, 3, b.length);
        }
        return b;
    }

    /** Bỏ đường dẫn thư mục tạm (tuyệt đối) và tiền tố {@code src/} → chỉ còn đường dẫn tương đối của bài. */
    static String cleanOutput(String s, Path dir) {
        if (s == null || s.isEmpty()) return "";
        String abs = dir.toAbsolutePath().toString();
        String out = s.replace(abs + "\\", "").replace(abs + "/", "").replace(abs, "")
                .replace(abs.replace('\\', '/') + "/", "");
        out = out.replace("\r\n", "\n");
        out = out.replaceAll("(?m)^src[\\\\/]", "");
        return out;
    }

    private static String text(byte[] b) {
        return b == null ? "" : SourceFiles.decode(b);
    }

    static String clip(String s, int maxChars) {
        if (s == null) return null;
        return s.length() <= maxChars ? s : s.substring(0, maxChars) + "\n…(đã cắt bớt)";
    }

    private static String safeLabel(String label) {
        String l = label == null ? "g" : label.replaceAll("[^A-Za-z0-9_-]", "_");
        return l.length() > 40 ? l.substring(0, 40) : l;
    }

    /** Xóa thư mục tạm (thử lại 1 lần – Windows có thể giữ khóa file ngay sau khi hủy tiến trình). */
    static void deleteTree(Path dir) {
        if (dir == null) return;
        for (int attempt = 0; attempt < 2 && Files.exists(dir); attempt++) {
            try (Stream<Path> walk = Files.walk(dir)) {
                walk.sorted(Comparator.reverseOrder()).forEach(p -> {
                    try {
                        Files.deleteIfExists(p);
                    } catch (IOException ignored) {
                        // thử lại vòng sau
                    }
                });
            } catch (IOException ignored) {
                // thử lại vòng sau
            }
        }
        if (Files.exists(dir)) log.warn("Không xóa hết thư mục chấm tạm {} (sẽ dọn khi khởi động lại)", dir);
    }
}
