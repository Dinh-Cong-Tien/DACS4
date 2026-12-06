package vn.edu.vku.labmaster.service.grading;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.*;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/**
 * v1.16 – lấy các file {@code *.java} từ file zip (bài nộp / file đề). Bỏ thư mục {@code __MACOSX}, {@code .git},
 * {@code out}, {@code bin}, {@code target}, {@code build} ở mọi cấp. Giới hạn 300 file / 2 MB mã.
 */
public final class SourceFiles {

    private SourceFiles() {}

    public static final int MAX_FILES = 300;
    public static final long MAX_BYTES = 2L * 1024 * 1024;
    static final Set<String> SKIP_DIRS = Set.of("__macosx", ".git", "out", "bin", "target", "build");

    /** 1 file mã nguồn: đường dẫn tương đối dùng {@code /} + nội dung byte gốc. */
    public record Source(String path, byte[] bytes) {
        /** Nội dung dạng chuỗi UTF-8 (byte lỗi → ký tự thay thế), bỏ BOM. */
        public String text() {
            return decode(bytes);
        }
    }

    public static class LimitExceededException extends IOException {
        public LimitExceededException(String m) {
            super(m);
        }
    }

    /** Sắp theo đường dẫn. */
    public static List<Source> javaFromZip(Path zip) throws IOException {
        List<Source> out = new ArrayList<>();
        long total = 0;
        try (InputStream raw = Files.newInputStream(zip); ZipInputStream zin = new ZipInputStream(raw, StandardCharsets.UTF_8)) {
            ZipEntry e;
            while ((e = zin.getNextEntry()) != null) {
                if (e.isDirectory()) continue;
                String name = normalize(e.getName());
                if (name == null || !name.toLowerCase(Locale.ROOT).endsWith(".java") || skipped(name)) continue;
                if (out.size() >= MAX_FILES) {
                    throw new LimitExceededException("Bài nộp có quá " + MAX_FILES + " file .java");
                }
                byte[] b = readLimited(zin, MAX_BYTES - total);
                total += b.length;
                out.add(new Source(name, b));
            }
        }
        out.sort(Comparator.comparing(Source::path));
        return out;
    }

    private static byte[] readLimited(InputStream in, long room) throws IOException {
        java.io.ByteArrayOutputStream buf = new java.io.ByteArrayOutputStream();
        byte[] b = new byte[8192];
        int n;
        while ((n = in.read(b)) >= 0) {
            if (buf.size() + (long) n > room) {
                throw new LimitExceededException("Tổng mã nguồn .java vượt " + (MAX_BYTES / 1024 / 1024) + " MB");
            }
            buf.write(b, 0, n);
        }
        return buf.toByteArray();
    }

    /** Chuẩn hóa đường dẫn tương đối; tuyệt đối / có {@code ..} → null. */
    public static String normalize(String raw) {
        if (raw == null) return null;
        String n = raw.replace('\\', '/');
        while (n.startsWith("./")) n = n.substring(2);
        if (n.isEmpty() || n.startsWith("/") || n.matches("^[A-Za-z]:.*")) return null;
        List<String> parts = new ArrayList<>();
        for (String p : n.split("/")) {
            if (p.isEmpty() || ".".equals(p)) continue;
            if ("..".equals(p)) return null;
            parts.add(p);
        }
        return parts.isEmpty() ? null : String.join("/", parts);
    }

    static boolean skipped(String path) {
        String[] parts = path.split("/");
        for (int i = 0; i < parts.length - 1; i++) {
            if (SKIP_DIRS.contains(parts[i].toLowerCase(Locale.ROOT))) return true;
        }
        return false;
    }

    public static String decode(byte[] b) {
        try {
            String s = StandardCharsets.UTF_8.newDecoder()
                    .onMalformedInput(CodingErrorAction.REPLACE)
                    .onUnmappableCharacter(CodingErrorAction.REPLACE)
                    .decode(java.nio.ByteBuffer.wrap(b)).toString();
            return s.startsWith("﻿") ? s.substring(1) : s;
        } catch (java.nio.charset.CharacterCodingException e) {
            return new String(b, StandardCharsets.UTF_8);
        }
    }

    /** Độ sâu thư mục (số dấu {@code /}). */
    static int depth(String path) {
        int k = 0;
        for (int i = 0; i < path.length(); i++) if (path.charAt(i) == '/') k++;
        return k;
    }
}
