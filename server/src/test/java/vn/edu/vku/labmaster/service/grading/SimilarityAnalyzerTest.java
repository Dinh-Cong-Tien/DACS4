package vn.edu.vku.labmaster.service.grading;

import org.junit.jupiter.api.Test;
import vn.edu.vku.labmaster.entity.SimilarityLevel;
import vn.edu.vku.labmaster.service.grading.SimilarityAnalyzer.*;

import java.util.ArrayList;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * v1.16 – phân tích độ giống. Nguyên tắc được kiểm: giống nhau KHÔNG có nghĩa là chép – bài đơn giản cả lớp giống
 * nhau thì không bị đẩy lên; chỉ cặp bất thường so với lớp + đặc điểm hiếm chung mới thành "Nghi vấn cao – cần xem".
 */
class SimilarityAnalyzerTest {

    /** Lời giải "tổng số lẻ" – cùng cấu trúc, đổi tên biến / chú thích / chuỗi. */
    static String template(String arr, String sum, String cnt, String comment, String label) {
        return """
                import java.util.Scanner;

                public class Main {
                    public static void main(String[] args) {
                        Scanner sc = new Scanner(System.in);
                        int n = sc.nextInt();
                        int[] %1$s = new int[n];
                        for (int i = 0; i < n; i++) {
                            %1$s[i] = sc.nextInt();
                        }
                        int %2$s = 0;
                        int %3$s = 0;
                        for (int i = 0; i < n; i++) {
                            if (%1$s[i] %% 2 != 0) {
                                %2$s += %1$s[i];
                                %3$s++;
                            }
                        }
                        %4$s
                        System.out.println("%5$s" + %2$s + " " + %3$s);
                    }
                }
                """.formatted(arr, sum, cnt, comment, label);
    }

    static Submission sub(int id, String code) {
        return new Submission(id, List.of(new SourceFile("Main.java", code)));
    }

    static Pair pair(Report r, int a, int b) {
        return r.pairs().stream().filter(p -> p.a() == a && p.b() == b).findFirst().orElseThrow();
    }

    // ------------------------------------------------------------------ các bài khác hẳn nhau

    static final String D1 = """
            public class Main {
                public static void main(String[] args) {
                    java.util.Scanner in = new java.util.Scanner(System.in);
                    int n = in.nextInt();
                    int[] a = new int[n];
                    for (int i = 0; i < n; i++) a[i] = in.nextInt();
                    for (int i = 0; i < n; i++)
                        for (int j = 0; j + 1 < n - i; j++)
                            if (a[j] > a[j + 1]) { int t = a[j]; a[j] = a[j + 1]; a[j + 1] = t; }
                    StringBuilder sb = new StringBuilder();
                    for (int x : a) sb.append(x).append(' ');
                    System.out.println(sb.toString().trim());
                }
            }
            """;
    static final String D2 = """
            import java.io.*;
            public class Main {
                static long fact(int k) { return k <= 1 ? 1 : k * fact(k - 1); }
                public static void main(String[] args) throws IOException {
                    BufferedReader br = new BufferedReader(new InputStreamReader(System.in));
                    String line = br.readLine();
                    try {
                        int k = Integer.parseInt(line.trim());
                        System.out.println("fact=" + fact(k));
                    } catch (NumberFormatException e) {
                        System.out.println("invalid");
                    }
                }
            }
            """;
    static final String D3 = """
            import java.util.*;
            import java.util.stream.*;
            public class Main {
                public static void main(String[] args) {
                    Scanner s = new Scanner(System.in);
                    List<String> words = new ArrayList<>();
                    while (s.hasNext()) words.add(s.next());
                    Map<String, Long> freq = words.stream()
                            .collect(Collectors.groupingBy(w -> w, TreeMap::new, Collectors.counting()));
                    freq.forEach((k, v) -> System.out.println(k + ":" + v));
                }
            }
            """;
    static final String D4 = """
            public class Main {
                public static void main(String[] args) {
                    java.util.Scanner sc = new java.util.Scanner(System.in);
                    double x = sc.nextDouble();
                    String op = sc.next();
                    double y = sc.nextDouble();
                    double r;
                    switch (op) {
                        case "+": r = x + y; break;
                        case "-": r = x - y; break;
                        case "*": r = x * y; break;
                        default: r = y == 0 ? Double.NaN : x / y;
                    }
                    System.out.printf("%.2f%n", r);
                }
            }
            """;
    static final String D5 = """
            public class Main {
                private int a, b;
                Main(int a, int b) { this.a = a; this.b = b; }
                int gcd() {
                    int p = a, q = b;
                    do { int t = p % q; p = q; q = t; } while (q != 0);
                    return p;
                }
                public static void main(String[] args) {
                    java.util.Scanner sc = new java.util.Scanner(System.in);
                    Main m = new Main(sc.nextInt(), sc.nextInt());
                    System.out.println(m.gcd());
                }
            }
            """;

    @Test
    void copiedPair_rareCommentAndIdentifiers_isHigh_othersNot() {
        String copy = template("mangSoNguyenNhap", "tongSoLeCuaMang", "demPhanTuLe",
                "// tinh tong cac so le roi in ra man hinh", "Ket qua tong le: ");
        String copy2 = copy.replace("    ", "  ").replace("int n = sc.nextInt();", "int n = sc.nextInt();   ");
        List<Submission> subs = List.of(sub(1, D1), sub(2, D2), sub(3, D3), sub(4, D4), sub(5, D5), sub(6, copy), sub(7, copy2));
        Report r = SimilarityAnalyzer.analyze(subs, List.of());
        assertThat(r.compared()).isEqualTo(7);
        assertThat(r.median()).isLessThan(0.5);
        Pair p = pair(r, 6, 7);
        assertThat(p.level()).isEqualTo(SimilarityLevel.HIGH);
        assertThat(p.structural()).isGreaterThanOrEqualTo(0.95);
        assertThat(p.reasons()).extracting(Reason::code).contains("STRUCTURE", "VERBATIM", "COMMENT", "IDENT", "LITERAL");
        assertThat(p.reasons().stream().filter(x -> x.code().equals("IDENT")).findFirst().orElseThrow().text())
                .contains("tongSoLeCuaMang").contains("demPhanTuLe");
        assertThat(p.reasons().get(0).text()).startsWith("Cấu trúc giống ").contains("mức chung của lớp");
        assertThat(r.pairs()).filteredOn(x -> !(x.a() == 6 && x.b() == 7))
                .allMatch(x -> x.level() != SimilarityLevel.HIGH);
    }

    @Test
    void manyNearIdenticalSimpleSolutions_notHigh_baselineProtects() {
        List<Submission> subs = new ArrayList<>();
        for (int i = 1; i <= 8; i++) {
            subs.add(sub(i, template("arrX" + i, "sumOdd" + i, "cntOdd" + i, "", "Tong: ")));
        }
        Report r = SimilarityAnalyzer.analyze(subs, List.of());
        assertThat(r.median()).isGreaterThanOrEqualTo(0.9);
        assertThat(r.pairs()).hasSize(28);
        assertThat(r.pairs()).allMatch(p -> p.level() == SimilarityLevel.LOW);
        assertThat(r.pairs().get(0).reasons()).extracting(Reason::code).containsExactly("COMMON");
        assertThat(r.pairs().get(0).reasons().get(0).text()).isEqualTo("Giống ở mức thường gặp với đề này");
    }

    @Test
    void commonIdentifiers_areNotRare_butUnusualNamesAre() {
        // 5 bài cùng cấu trúc; bài 1 và 2 dùng chung tên → chỉ 2 bài này có
        List<Submission> common = new ArrayList<>();
        common.add(sub(1, template("array", "result", "count", "", "Tong: ")));
        common.add(sub(2, template("array", "result", "count", "", "Tong: ")));
        for (int i = 3; i <= 5; i++) common.add(sub(i, template("arrX" + i, "sumOdd" + i, "cntOdd" + i, "", "Tong: ")));
        Pair pc = pair(SimilarityAnalyzer.analyze(common, List.of()), 1, 2);
        assertThat(pc.level()).isEqualTo(SimilarityLevel.LOW);
        assertThat(pc.reasons()).extracting(Reason::code).doesNotContain("IDENT");

        List<Submission> rare = new ArrayList<>();
        rare.add(sub(1, template("mangSoNguyenNhap", "tongSoLeCuaMang", "demPhanTuLe", "", "Tong: ")));
        rare.add(sub(2, template("mangSoNguyenNhap", "tongSoLeCuaMang", "demPhanTuLe", "", "Tong: ")));
        for (int i = 3; i <= 5; i++) rare.add(sub(i, template("arrX" + i, "sumOdd" + i, "cntOdd" + i, "", "Tong: ")));
        Pair pr = pair(SimilarityAnalyzer.analyze(rare, List.of()), 1, 2);
        // không bất thường (cả lớp giống nhau) nhưng ≥ 2 tên hiếm chung → chỉ "Cần xem", không phải "Nghi vấn cao"
        assertThat(pr.level()).isEqualTo(SimilarityLevel.REVIEW);
        assertThat(pr.reasons()).extracting(Reason::code).contains("IDENT");
    }

    @Test
    void rareFeatures_needEnoughSubmissions() {
        String a = template("mangSoNguyenNhap", "tongSoLeCuaMang", "demPhanTuLe", "// tinh tong cac so le cua mang", "Ket qua: ");
        Report r = SimilarityAnalyzer.analyze(List.of(sub(1, a), sub(2, a), sub(3, D1)), List.of());
        Pair p = pair(r, 1, 2);
        assertThat(p.reasons()).extracting(Reason::code).doesNotContain("IDENT", "COMMENT", "LITERAL");
    }

    @Test
    void variableRenaming_highStructural_lowVerbatim() {
        String a = template("numbers", "oddSum", "oddCount", "", "Tong: ");
        String b = template("qwe", "asd", "zxc", "", "Tong: ");
        double[] s = SimilarityAnalyzer.compare(List.of(new SourceFile("Main.java", a)),
                List.of(new SourceFile("Main.java", b)), List.of());
        assertThat(s[0]).isGreaterThanOrEqualTo(0.95);
        assertThat(s[1]).isLessThan(0.6);
    }

    @Test
    void shortSubmissions_skipped() {
        String tiny = "public class Main { public static void main(String[] a) { System.out.println(1); } }";
        Report r = SimilarityAnalyzer.analyze(List.of(sub(1, tiny), sub(2, tiny), sub(3, D1), sub(4, D2),
                new Submission(5, List.of())), List.of());
        assertThat(r.skipped()).containsExactly(new Skipped(1, SimilarityAnalyzer.SHORT), new Skipped(2, SimilarityAnalyzer.SHORT),
                new Skipped(5, SimilarityAnalyzer.NO_JAVA));
        assertThat(r.compared()).isEqualTo(2);
        assertThat(r.pairs()).hasSize(1).allMatch(p -> p.a() == 3 && p.b() == 4);
    }

    static final String STARTER = """
            import java.util.Scanner;

            public class Main {
                // TODO: viết hàm tính tổng các phần tử
                static int tinhTong(int[] mang) {
                    return 0;
                }

                public static void main(String[] args) {
                    Scanner sc = new Scanner(System.in);
                    int n = sc.nextInt();
                    int[] mang = new int[n];
                    for (int i = 0; i < n; i++) {
                        mang[i] = sc.nextInt();
                    }
                    System.out.println(tinhTong(mang));
                }
            }
            """;

    @Test
    void starterCode_isRemovedBeforeComparing() {
        String s1 = STARTER.replace("return 0;", "int s = 0;\n        for (int x : mang) s += x;\n        return s;");
        String s2 = STARTER.replace("return 0;", "return java.util.Arrays.stream(mang).sum();");
        List<SourceFile> starter = List.of(new SourceFile("Main.java", STARTER));
        // không bỏ code mẫu: 2 bài đủ dài để so
        Report without = SimilarityAnalyzer.analyze(List.of(sub(1, s1), sub(2, s2)), List.of());
        assertThat(without.compared()).isEqualTo(2);
        // bỏ code mẫu: phần tự viết quá ngắn → không xếp mức
        Report with = SimilarityAnalyzer.analyze(List.of(sub(1, s1), sub(2, s2)), starter);
        assertThat(with.compared()).isZero();
        assertThat(with.skipped()).extracting(Skipped::reason).containsOnly(SimilarityAnalyzer.SHORT);
        // file giống hệt file đề bị bỏ cả file (kể cả khác \r\n)
        Report same = SimilarityAnalyzer.analyze(List.of(sub(1, STARTER.replace("\n", "\r\n")), sub(2, D1)), starter);
        assertThat(same.skipped()).containsExactly(new Skipped(1, SimilarityAnalyzer.SHORT));
    }

    @Test
    void matchRegions_mapToLineRanges_andSkipStarter() {
        String block = template("numbers", "oddSum", "oddCount", "", "Tong: ");
        int blockLines = block.split("\n").length;
        String a = "// a1\n// a2\n// a3\n" + block;             // khối bắt đầu ở dòng 4
        String b = "// b\n".repeat(8) + block;                    // khối bắt đầu ở dòng 9
        List<Match> m = SimilarityAnalyzer.matches(List.of(new SourceFile("A.java", a)),
                List.of(new SourceFile("B.java", b)), List.of());
        assertThat(m).hasSize(1);
        Match x = m.get(0);
        assertThat(x.fileA()).isEqualTo("A.java");
        assertThat(x.fileB()).isEqualTo("B.java");
        // token đầu tiên được so là "public" (import bị bỏ) ở dòng 3 của khối; token cuối là "}" ở dòng cuối khối
        assertThat(x.linesA()).containsExactly(3 + 3, 3 + blockLines);
        assertThat(x.linesB()).containsExactly(8 + 3, 8 + blockLines);

        // khối là code mẫu → không có đoạn trùng nào
        List<Match> none = SimilarityAnalyzer.matches(List.of(new SourceFile("A.java", a)),
                List.of(new SourceFile("B.java", b)), List.of(new SourceFile("Main.java", block)));
        assertThat(none).isEmpty();
    }

    @Test
    void matchRegions_splitAroundStarterLineInTheMiddle() {
        // dòng 4 ("a[i] = sc.nextInt();") là code mẫu của đề, nằm giữa 1 khối giống nhau → không được tô
        String code = String.join("\n",
                "public class Main {",
                "    public static void main(String[] args) {",
                "        for (int bienDemNgoai = 0; bienDemNgoai < soLuongPhanTu; bienDemNgoai++) {",
                "            a[i] = sc.nextInt();",
                "            tongCacSoLe += mangDuLieu[bienDemNgoai] % 2 != 0 ? mangDuLieu[bienDemNgoai] : 0;",
                "            demSoLanXuatHien = demSoLanXuatHien + (mangDuLieu[bienDemNgoai] > 0 ? 1 : 0);",
                "        }",
                "    }",
                "}");
        String starter = "        a[i] = sc.nextInt();\n";
        List<Match> m = SimilarityAnalyzer.matches(List.of(new SourceFile("A.java", code)),
                List.of(new SourceFile("B.java", code)), List.of(new SourceFile("Main.java", starter)));
        assertThat(m).isNotEmpty();
        for (Match x : m) {
            assertThat(x.linesA().get(0) <= 4 && 4 <= x.linesA().get(1)).as("A tô dòng code mẫu %s", x).isFalse();
            assertThat(x.linesB().get(0) <= 4 && 4 <= x.linesB().get(1)).as("B tô dòng code mẫu %s", x).isFalse();
        }
        assertThat(m).anySatisfy(x -> assertThat(x.linesA().get(1)).isEqualTo(3));
        assertThat(m).anySatisfy(x -> assertThat(x.linesA().get(0)).isEqualTo(5));
    }

    @Test
    void classify_levels() {
        List<String> none = List.of();
        assertThat(SimilarityAnalyzer.classify(1, 2, 0.95, 0.9, 0.4, 0.65, none, none, none).level())
                .isEqualTo(SimilarityLevel.HIGH);
        assertThat(SimilarityAnalyzer.classify(1, 2, 0.95, 0.3, 0.4, 0.65, none, List.of("a", "b"), List.of("c")).level())
                .isEqualTo(SimilarityLevel.HIGH);
        assertThat(SimilarityAnalyzer.classify(1, 2, 0.95, 0.3, 0.4, 0.65, none, none, none).level())
                .isEqualTo(SimilarityLevel.REVIEW);
        assertThat(SimilarityAnalyzer.classify(1, 2, 0.3, 0.1, 0.4, 0.65, List.of("x"), List.of("y"), none).level())
                .isEqualTo(SimilarityLevel.REVIEW);
        assertThat(SimilarityAnalyzer.classify(1, 2, 0.55, 0.9, 0.4, 0.65, none, List.of("y"), none).level())
                .isEqualTo(SimilarityLevel.LOW);
        assertThat(SimilarityAnalyzer.classify(1, 2, 0.4, 0.9, 0.4, 0.65, none, none, none).level())
                .isEqualTo(SimilarityLevel.NONE);
        assertThat(SimilarityAnalyzer.classify(1, 2, 0.4, 0.9, 0.4, 0.65, none, none, none).reasons()).isEmpty();
    }

    @Test
    void lexer_basics() {
        JavaLexer.Result r = JavaLexer.lex("""
                package a.b; // chú thích
                /* khối
                   nhiều dòng */
                class X { String s = "x\\"y"; char c = '\\''; int v = 0x1F + 1_000 + 1.5e-3; }
                """);
        assertThat(r.comments()).hasSize(2);
        assertThat(r.comments().get(1).endLine()).isEqualTo(3);
        assertThat(JavaLexer.packageName(r.tokens())).isEqualTo("a.b");
        assertThat(r.tokens()).filteredOn(t -> t.kind() == JavaLexer.Kind.STRING).extracting(JavaLexer.Token::text)
                .containsExactly("\"x\\\"y\"");
        assertThat(r.tokens()).filteredOn(t -> t.kind() == JavaLexer.Kind.NUMBER).extracting(JavaLexer.Token::text)
                .containsExactly("0x1F", "1_000", "1.5e-3");
        assertThat(r.tokens().stream().filter(t -> t.text().equals("class")).findFirst().orElseThrow().line()).isEqualTo(4);
        assertThat(JavaLexer.mainClasses(JavaLexer.lex(
                "class A { static class B { public static void main(String... a) {} } void main(String[] x) {} }").tokens()))
                .containsExactly("A$B");
    }
}
