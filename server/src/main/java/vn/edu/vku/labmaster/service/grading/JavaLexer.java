package vn.edu.vku.labmaster.service.grading;

import java.util.ArrayList;
import java.util.List;
import java.util.Set;

/**
 * v1.16 – lexer Java đơn giản (hàm thuần) cho máy chấm (tìm {@code package} / lớp có {@code main}) và phân tích độ
 * giống. Không cần đúng tuyệt đối ngữ pháp: chỉ tách chú thích, chuỗi / ký tự (kể cả text block), số, tên, từ khóa và
 * toán tử. Mỗi token mang số dòng 1-based.
 */
public final class JavaLexer {

    private JavaLexer() {}

    public enum Kind { KEYWORD, IDENT, NUMBER, STRING, CHAR, OP }

    public record Token(Kind kind, String text, int line) {
        public boolean isLiteral() {
            return kind == Kind.NUMBER || kind == Kind.STRING || kind == Kind.CHAR;
        }
    }

    /** Chú thích: nội dung gốc (gồm {@code //} hoặc {@code /* *}{@code /}), dòng đầu, dòng cuối. */
    public record Comment(String text, int line, int endLine) {}

    public record Result(List<Token> tokens, List<Comment> comments) {}

    public static final Set<String> KEYWORDS = Set.of(
            "abstract", "assert", "boolean", "break", "byte", "case", "catch", "char", "class", "const", "continue",
            "default", "do", "double", "else", "enum", "extends", "final", "finally", "float", "for", "goto", "if",
            "implements", "import", "instanceof", "int", "interface", "long", "native", "new", "package", "private",
            "protected", "public", "return", "short", "static", "strictfp", "super", "switch", "synchronized", "this",
            "throw", "throws", "transient", "try", "void", "volatile", "while", "true", "false", "null", "var",
            "record", "yield");

    private static final String[] OPS = {">>>=", "<<=", ">>=", ">>>", "...", "->", "::", "++", "--", "&&", "||", "==",
            "!=", "<=", ">=", "+=", "-=", "*=", "/=", "%=", "&=", "|=", "^=", "<<", ">>"};

    public static Result lex(String src) {
        List<Token> tokens = new ArrayList<>();
        List<Comment> comments = new ArrayList<>();
        int n = src.length();
        int i = 0;
        int line = 1;
        while (i < n) {
            char c = src.charAt(i);
            if (c == '\n') {
                line++;
                i++;
                continue;
            }
            if (Character.isWhitespace(c) || c == '﻿') {
                i++;
                continue;
            }
            // chú thích
            if (c == '/' && i + 1 < n && src.charAt(i + 1) == '/') {
                int e = src.indexOf('\n', i);
                if (e < 0) e = n;
                comments.add(new Comment(src.substring(i, e), line, line));
                i = e;
                continue;
            }
            if (c == '/' && i + 1 < n && src.charAt(i + 1) == '*') {
                int e = src.indexOf("*/", i + 2);
                e = e < 0 ? n : e + 2;
                String text = src.substring(i, e);
                int startLine = line;
                line += count(text, '\n');
                comments.add(new Comment(text, startLine, line));
                i = e;
                continue;
            }
            // text block """ ... """
            if (c == '"' && src.startsWith("\"\"\"", i)) {
                int e = src.indexOf("\"\"\"", i + 3);
                e = e < 0 ? n : e + 3;
                String text = src.substring(i, e);
                tokens.add(new Token(Kind.STRING, text, line));
                line += count(text, '\n');
                i = e;
                continue;
            }
            if (c == '"' || c == '\'') {
                int j = i + 1;
                while (j < n) {
                    char d = src.charAt(j);
                    if (d == '\\') {
                        j += 2;
                        continue;
                    }
                    if (d == c || d == '\n') break;
                    j++;
                }
                int e = Math.min(n, j < n && src.charAt(j) == c ? j + 1 : j);
                tokens.add(new Token(c == '"' ? Kind.STRING : Kind.CHAR, src.substring(i, e), line));
                i = e;
                continue;
            }
            if (Character.isDigit(c) || (c == '.' && i + 1 < n && Character.isDigit(src.charAt(i + 1)))) {
                int j = i + 1;
                while (j < n) {
                    char d = src.charAt(j);
                    if (Character.isLetterOrDigit(d) || d == '_' || d == '.') {
                        j++;
                    } else if ((d == '+' || d == '-') && (src.charAt(j - 1) == 'e' || src.charAt(j - 1) == 'E'
                            || src.charAt(j - 1) == 'p' || src.charAt(j - 1) == 'P') && !src.startsWith("0x", i)
                            && !src.startsWith("0X", i)) {
                        j++;
                    } else if ((d == '+' || d == '-') && (src.charAt(j - 1) == 'p' || src.charAt(j - 1) == 'P')) {
                        j++;
                    } else {
                        break;
                    }
                }
                tokens.add(new Token(Kind.NUMBER, src.substring(i, j), line));
                i = j;
                continue;
            }
            if (Character.isJavaIdentifierStart(c)) {
                int j = i + 1;
                while (j < n && Character.isJavaIdentifierPart(src.charAt(j)) && src.charAt(j) != '﻿') j++;
                String w = src.substring(i, j);
                tokens.add(new Token(KEYWORDS.contains(w) ? Kind.KEYWORD : Kind.IDENT, w, line));
                i = j;
                continue;
            }
            String op = null;
            for (String o : OPS) {
                if (src.startsWith(o, i)) {
                    op = o;
                    break;
                }
            }
            if (op == null) op = String.valueOf(c);
            tokens.add(new Token(Kind.OP, op, line));
            i += op.length();
        }
        return new Result(tokens, comments);
    }

    /** Tên {@code package} của file (null = gói mặc định). */
    public static String packageName(List<Token> tokens) {
        for (int i = 0; i < tokens.size(); i++) {
            Token t = tokens.get(i);
            if (t.kind() == Kind.OP && "@".equals(t.text())) continue;
            if (t.kind() == Kind.KEYWORD && "package".equals(t.text())) {
                StringBuilder sb = new StringBuilder();
                for (int j = i + 1; j < tokens.size() && !";".equals(tokens.get(j).text()); j++) sb.append(tokens.get(j).text());
                return sb.length() == 0 ? null : sb.toString();
            }
            if (t.kind() == Kind.KEYWORD && ("import".equals(t.text()) || "class".equals(t.text())
                    || "interface".equals(t.text()) || "enum".equals(t.text()) || "record".equals(t.text()))) {
                return null;
            }
        }
        return null;
    }

    /**
     * Tên nhị phân (không gồm package, lớp lồng nối bằng {@code $}) của các lớp có
     * {@code public static void main(String…)} (hoặc {@code static public}).
     */
    public static List<String> mainClasses(List<Token> tokens) {
        List<String> out = new ArrayList<>();
        // ngăn xếp (tên lớp, độ sâu ngoặc nhọn ở thân lớp)
        List<String> names = new ArrayList<>();
        List<Integer> depths = new ArrayList<>();
        String pendingType = null;
        int depth = 0;
        for (int i = 0; i < tokens.size(); i++) {
            Token t = tokens.get(i);
            String x = t.text();
            if (t.kind() == Kind.KEYWORD && ("class".equals(x) || "interface".equals(x) || "enum".equals(x))
                    || t.kind() == Kind.IDENT && "record".equals(x)) {
                boolean decl = i + 1 < tokens.size() && tokens.get(i + 1).kind() == Kind.IDENT
                        && !(i > 0 && ".".equals(tokens.get(i - 1).text())); // Foo.class
                if (decl) pendingType = tokens.get(i + 1).text();
            } else if (t.kind() == Kind.KEYWORD && "record".equals(x)) {
                if (i + 1 < tokens.size() && tokens.get(i + 1).kind() == Kind.IDENT) pendingType = tokens.get(i + 1).text();
            } else if (t.kind() == Kind.OP && "{".equals(x)) {
                depth++;
                if (pendingType != null) {
                    names.add(pendingType);
                    depths.add(depth);
                    pendingType = null;
                }
            } else if (t.kind() == Kind.OP && "}".equals(x)) {
                if (!depths.isEmpty() && depths.get(depths.size() - 1) == depth) {
                    names.remove(names.size() - 1);
                    depths.remove(depths.size() - 1);
                }
                depth--;
            } else if (t.kind() == Kind.OP && ";".equals(x)) {
                pendingType = null;
            } else if (t.kind() == Kind.IDENT && "main".equals(x) && !names.isEmpty()
                    && depths.get(depths.size() - 1) == depth && isMainSignature(tokens, i)) {
                String bin = String.join("$", names);
                if (!out.contains(bin)) out.add(bin);
            }
        }
        return out;
    }

    /** tokens[i] = "main": trước là {@code void} và có {@code public}, {@code static}; sau là {@code ( [final] String}. */
    private static boolean isMainSignature(List<Token> tokens, int i) {
        if (i < 3 || !"void".equals(tokens.get(i - 1).text())) return false;
        boolean pub = false, stat = false;
        for (int k = i - 2; k >= 0 && k >= i - 6; k--) {
            String m = tokens.get(k).text();
            if ("public".equals(m)) pub = true;
            else if ("static".equals(m)) stat = true;
            else if (!"final".equals(m) && !"synchronized".equals(m) && !"strictfp".equals(m)) break;
        }
        if (!pub || !stat) return false;
        int j = i + 1;
        if (j >= tokens.size() || !"(".equals(tokens.get(j).text())) return false;
        j++;
        if (j < tokens.size() && "final".equals(tokens.get(j).text())) j++;
        if (j + 2 < tokens.size() && "java".equals(tokens.get(j).text())) j += 4; // java.lang.String
        return j < tokens.size() && "String".equals(tokens.get(j).text());
    }

    private static int count(String s, char c) {
        int k = 0;
        for (int i = 0; i < s.length(); i++) if (s.charAt(i) == c) k++;
        return k;
    }
}
