package vn.edu.vku.labmaster.service.grading;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import vn.edu.vku.labmaster.entity.GradeStatus;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * v1.16 – máy chấm chạy THẬT: javac + java của chính JDK đang chạy test ({@code java.home}). Chương trình Java nhỏ
 * trong thư mục tạm.
 */
class JavaGraderTest {

    @TempDir
    Path work;

    JavaGrader grader;

    @BeforeEach
    void setUp() {
        grader = new JavaGrader(new LocalProcessRunner(), JavaGrader.Tools.detect(null, null), work);
    }

    static SourceFiles.Source src(String path, String code) {
        return new SourceFiles.Source(path, code.getBytes(StandardCharsets.UTF_8));
    }

    static GradingConfig cfg(int timeLimitMs, GradingConfig.TestCase... tests) {
        return new GradingConfig("JAVA", null, BigDecimal.TEN, timeLimitMs, GradingConfig.CompareMode.LINES, List.of(tests));
    }

    static GradingConfig.TestCase test(String name, String input, String expected, int points) {
        return new GradingConfig.TestCase(name, input, expected, points, false);
    }

    static final String SUM = """
            import java.util.Scanner;
            public class Main {
                public static void main(String[] args) {
                    Scanner sc = new Scanner(System.in);
                    int a = sc.nextInt(), b = sc.nextInt();
                    System.out.println(a + b);
                }
            }
            """;

    @Test
    void tools_defaultToJavaHome() {
        JavaGrader.Tools t = JavaGrader.Tools.detect("", null);
        assertThat(t.javac()).startsWith(System.getProperty("java.home"));
        assertThat(JavaGrader.Tools.detect("C:/jdk/bin/javac.exe", "x").javac()).isEqualTo("C:/jdk/bin/javac.exe");
    }

    @Test
    void correctOutput_scannerStdin_fullScore() {
        JavaGrader.Outcome o = grader.grade("1-1", List.of(src("Main.java", SUM)),
                cfg(5000, test("Ví dụ 1", "3 4\n", "7\n", 1), test("Âm", "-5 2", "-3", 1)));
        assertThat(o.status()).isEqualTo(GradeStatus.DONE);
        assertThat(o.mainClass()).isEqualTo("Main");
        assertThat(o.tests()).extracting(JavaGrader.TestOutcome::status).containsExactly("PASSED", "PASSED");
        assertThat(o.score()).isEqualByComparingTo("10.00");
        assertThat(o.passed()).isEqualTo(2);
        assertThat(o.tests().get(0).actual()).isEqualToNormalizingNewlines("7\n");
        assertThat(work).isEmptyDirectory(); // thư mục tạm đã xóa
    }

    @Test
    void wrongAnswer_partialScoreByPoints() {
        String code = SUM.replace("a + b", "a * b");
        // 2*2 = 2+2 → test 2 (3 điểm) đúng tình cờ; test 1 (1 điểm) sai
        JavaGrader.Outcome o = grader.grade("1-2", List.of(src("Main.java", code)),
                cfg(5000, test("t1", "3 4", "7", 1), test("t2", "2 2", "4", 3)));
        assertThat(o.tests()).extracting(JavaGrader.TestOutcome::status).containsExactly("WRONG_ANSWER", "PASSED");
        assertThat(o.tests().get(0).earned()).isZero();
        assertThat(o.score()).isEqualByComparingTo("7.50");
    }

    @Test
    void compileError_scoreZero_relativePathsOnly() {
        JavaGrader.Outcome o = grader.grade("1-3", List.of(src("src/Main.java", "public class Main { void f( }")),
                cfg(2000, test("t", "", "", 1)));
        assertThat(o.status()).isEqualTo(GradeStatus.COMPILE_ERROR);
        assertThat(o.score()).isEqualByComparingTo("0");
        assertThat(o.message()).contains("Main.java").doesNotContain(work.toString());
    }

    @Test
    void infiniteLoop_timeLimit_killedQuickly() {
        String code = "public class Main { public static void main(String[] a) { long x = 0; while (true) { x++; } } }";
        long t0 = System.currentTimeMillis();
        JavaGrader.Outcome o = grader.grade("1-4", List.of(src("Main.java", code)), cfg(1000, test("loop", "", "", 1)));
        long elapsed = System.currentTimeMillis() - t0;
        assertThat(o.tests().get(0).status()).isEqualTo("TIME_LIMIT");
        assertThat(o.tests().get(0).timeMs()).isLessThan(1000 + 2000);
        assertThat(elapsed).isLessThan(30_000); // gồm cả javac
        assertThat(o.score()).isEqualByComparingTo("0");
    }

    @Test
    void runtimeException_runtimeError_withStderr() {
        String code = "public class Main { public static void main(String[] a) { throw new IllegalStateException(\"boom\"); } }";
        JavaGrader.Outcome o = grader.grade("1-5", List.of(src("Main.java", code)), cfg(5000, test("t", "", "", 1)));
        assertThat(o.tests().get(0).status()).isEqualTo("RUNTIME_ERROR");
        assertThat(o.tests().get(0).stderr()).contains("IllegalStateException").contains("boom");
    }

    @Test
    void packageDeclaration_fqnMainClass() {
        String code = "package vn.bai1;\n" + SUM;
        JavaGrader.Outcome o = grader.grade("1-6", List.of(src("BaiTap/src/vn/bai1/Main.java", code)),
                cfg(5000, test("t", "1 2", "3", 1)));
        assertThat(o.mainClass()).isEqualTo("vn.bai1.Main");
        assertThat(o.tests().get(0).status()).isEqualTo("PASSED");
    }

    @Test
    void scannerReadsAllLines() {
        String code = """
                import java.util.Scanner;
                public class Main {
                    public static void main(String[] args) {
                        Scanner sc = new Scanner(System.in);
                        int n = 0;
                        while (sc.hasNextLine()) { sc.nextLine(); n++; }
                        System.out.println("Số dòng: " + n);
                    }
                }
                """;
        JavaGrader.Outcome o = grader.grade("1-7", List.of(src("Main.java", code)),
                cfg(5000, test("t", "a\nb\nc\n", "Số dòng: 3\n", 1)));
        assertThat(o.tests().get(0).status()).isEqualTo("PASSED");
    }

    @Test
    void vietnameseUtf8_inputAndOutput() {
        String code = """
                import java.util.Scanner;
                public class Main {
                    public static void main(String[] args) {
                        Scanner sc = new Scanner(System.in);
                        String ten = sc.nextLine();
                        System.out.println("Xin chào " + ten + " – điểm đạt!");
                    }
                }
                """;
        JavaGrader.Outcome o = grader.grade("1-8", List.of(src("Main.java", code)),
                cfg(5000, test("t", "Nguyễn Văn Ấn\n", "Xin chào Nguyễn Văn Ấn – điểm đạt!\n", 1)));
        assertThat(o.tests().get(0).status()).isEqualTo("PASSED");
        assertThat(o.tests().get(0).actual()).contains("Nguyễn Văn Ấn");
    }

    @Test
    void outputLimit() {
        String code = "public class Main { public static void main(String[] a) { while (true) System.out.println(\"xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx\"); } }";
        JavaGrader.Outcome o = grader.grade("1-9", List.of(src("Main.java", code)), cfg(10000, test("t", "", "x", 1)));
        assertThat(o.tests().get(0).status()).isEqualTo("OUTPUT_LIMIT");
        assertThat(o.tests().get(0).actual().length()).isLessThanOrEqualTo(JavaGrader.ACTUAL_LIMIT + 50);
    }

    @Test
    void severalMainClasses_prefersMain() {
        String helper = "public class Helper { public static void main(String[] a) { System.out.println(\"helper\"); } }";
        String deep = "package x.y;\npublic class Main { public static void main(String[] a) { System.out.println(\"deep\"); } }";
        String main = "public class Main { public static void main(String[] a) { System.out.println(\"main\"); } }";
        JavaGrader.Outcome o = grader.grade("1-10", List.of(src("Helper.java", helper), src("Main.java", main)),
                cfg(5000, test("t", "", "main", 1)));
        assertThat(o.mainClass()).isEqualTo("Main");
        assertThat(o.tests().get(0).status()).isEqualTo("PASSED");
        // cùng tên Main → file ở thư mục nông nhất
        assertThat(JavaGrader.resolveMain(List.of(src("src/x/y/Main.java", deep), src("Main.java", main)), null))
                .isEqualTo("Main");
        // không có Main → nông nhất rồi theo tên
        assertThat(JavaGrader.resolveMain(List.of(src("a/b/Zeta.java", helper.replace("Helper", "Zeta")),
                src("Beta.java", helper.replace("Helper", "Beta")), src("Alpha.java", helper.replace("Helper", "Alpha"))), null))
                .isEqualTo("Alpha");
        // cấu hình tên ngắn → tên đầy đủ của lớp khớp
        assertThat(JavaGrader.resolveMain(List.of(src("src/x/y/Main.java", deep)), "Main")).isEqualTo("x.y.Main");
        assertThat(JavaGrader.resolveMain(List.of(src("Main.java", main)), "app.Start")).isEqualTo("app.Start");
    }

    @Test
    void noMain_compileError() {
        JavaGrader.Outcome o = grader.grade("1-11", List.of(src("Util.java", "public class Util { static int f() { return 1; } }")),
                cfg(2000, test("t", "", "", 1)));
        assertThat(o.status()).isEqualTo(GradeStatus.COMPILE_ERROR);
        assertThat(o.message()).contains("Không tìm thấy hàm main");
    }

    @Test
    void noSources() {
        JavaGrader.Outcome o = grader.grade("1-12", List.of(), cfg(2000, test("t", "", "", 1)));
        assertThat(o.status()).isEqualTo(GradeStatus.NO_SOURCE);
        assertThat(o.score()).isEqualByComparingTo("0");
    }

    @Test
    void runSolution_okWhenNoExpected() {
        JavaGrader.Outcome o = grader.runSolution(List.of(src("Main.java", SUM)),
                cfg(5000, test("a", "3 4", "", 1), test("b", "1 1", "3", 1)));
        assertThat(o.tests()).extracting(JavaGrader.TestOutcome::status).containsExactly("OK", "WRONG_ANSWER");
        assertThat(o.tests().get(0).actual().strip()).isEqualTo("7");
    }

    @Test
    void missingJavac_error() {
        JavaGrader bad = new JavaGrader(new LocalProcessRunner(), new JavaGrader.Tools("khong-co-javac-xyz", "java"), work);
        JavaGrader.Outcome o = bad.grade("1-13", List.of(src("Main.java", SUM)), cfg(2000, test("t", "", "", 1)));
        assertThat(o.status()).isEqualTo(GradeStatus.ERROR);
        assertThat(o.message()).contains("javac");
    }

    @Test
    void bomIsStripped() throws Exception {
        byte[] bom = {(byte) 0xEF, (byte) 0xBB, (byte) 0xBF};
        byte[] code = SUM.getBytes(StandardCharsets.UTF_8);
        byte[] all = new byte[bom.length + code.length];
        System.arraycopy(bom, 0, all, 0, 3);
        System.arraycopy(code, 0, all, 3, code.length);
        JavaGrader.Outcome o = grader.grade("1-14", List.of(new SourceFiles.Source("Main.java", all)),
                cfg(5000, test("t", "1 1", "2", 1)));
        assertThat(o.tests().get(0).status()).isEqualTo("PASSED");
        assertThat(Files.list(work).count()).isZero();
    }

    @Test
    void runTimeout_includesJvmStartupAllowance() {
        // v1.19: timeLimitMs = 500 → tiến trình java được 500 ms + thời gian khởi động JVM; javac giữ 30 s
        List<Long> timeouts = new java.util.ArrayList<>();
        ProcessRunner fake = (cmd, dir, stdin, timeoutMs, outLimit, errLimit) -> {
            timeouts.add(timeoutMs);
            boolean javac = timeouts.size() == 1;
            return new ProcessRunner.Result(0, false, false,
                    javac ? new byte[0] : "3".getBytes(StandardCharsets.UTF_8), new byte[0], 10);
        };
        JavaGrader g = new JavaGrader(fake, new JavaGrader.Tools("javac", "java"), work);
        JavaGrader.Outcome o = g.grade("1-99", List.of(src("Main.java", SUM)), cfg(500, test("t", "1 2", "3", 1)));
        assertThat(o.tests().get(0).status()).isEqualTo("PASSED");
        assertThat(timeouts).containsExactly(JavaGrader.COMPILE_TIMEOUT_MS, 500 + JavaGrader.JVM_STARTUP_MS);
    }
}
