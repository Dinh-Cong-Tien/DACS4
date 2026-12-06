package vn.edu.vku.labmaster.service;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.io.*;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.text.Normalizer;
import java.util.*;
import java.util.regex.Pattern;
import java.util.zip.ZipEntry;
import java.util.zip.ZipException;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;

/**
 * Hàm THUẦN cho bài tập thực hành (v1.10 – docs/05 Mục 10): kiểm tra zip (chống zip slip / zip bomb), gom nhiều file
 * thành zip, làm sạch tên (bỏ dấu tiếng Việt), token HMAC cho Agent, sha256, chép luồng có giới hạn. Không phụ thuộc
 * Spring → kiểm thử đơn vị trực tiếp.
 */
public final class WorkspaceArchives {

    private WorkspaceArchives() {}

    public static final int MAX_ENTRIES = 5_000;
    public static final long MAX_UNCOMPRESSED = 200L * 1024 * 1024;
    public static final long MAX_UPLOAD_BYTES = 50L * 1024 * 1024;
    public static final int MAX_FILES = 2_000;
    public static final int MAX_FOLDER_NAME = 60;
    public static final int MAX_NAME_PART = 40;
    public static final String UNKNOWN = "UNKNOWN";

    /** Zip không hợp lệ (→ 400). */
    public static class InvalidArchiveException extends Exception {
        public InvalidArchiveException(String message) { super(message); }
    }

    /** Vượt giới hạn dung lượng khi chép luồng (→ 413 / 400). */
    public static class TooLargeException extends IOException {
        public TooLargeException(String message) { super(message); }
    }

    /** fileCount = số mục không phải thư mục; entries = tổng số mục; uncompressed = tổng byte giải nén đã đếm. */
    public record ZipInfo(int entries, int fileCount, long uncompressed) {}

    /** 1 file đầu vào để gom thành zip: đường dẫn tương đối (dùng '/') + nguồn dữ liệu. */
    public record SourceFile(String path, IoSupplier<InputStream> data) {}

    @FunctionalInterface
    public interface IoSupplier<T> {
        T get() throws IOException;
    }

    // ------------------------------------------------------------------ kiểm tra zip

    public static ZipInfo validateZip(Path file) throws IOException, InvalidArchiveException {
        return validateZip(file, MAX_ENTRIES, MAX_UNCOMPRESSED);
    }

    /**
     * Mở bằng {@link ZipInputStream}, đếm byte giải nén KHI ĐỌC (không tin kích thước khai báo trong header – chống zip
     * bomb), ≤ maxEntries mục, tên mục hợp lệ ({@link #isSafeEntryName}). Tên mục không phải UTF-8 → thử lại với CP437
     * (zip tạo bằng Windows Explorer cũ).
     */
    public static ZipInfo validateZip(Path file, int maxEntries, long maxUncompressed) throws IOException, InvalidArchiveException {
        if (!hasZipSignature(file)) throw new InvalidArchiveException("File không phải định dạng .zip");
        try {
            return scan(file, StandardCharsets.UTF_8, maxEntries, maxUncompressed);
        } catch (IllegalArgumentException malformedName) {
            try {
                return scan(file, Charset.forName("IBM437"), maxEntries, maxUncompressed);
            } catch (IllegalArgumentException e) {
                throw new InvalidArchiveException("Tên mục trong zip không đọc được");
            }
        }
    }

    private static ZipInfo scan(Path file, Charset cs, int maxEntries, long maxUncompressed)
            throws IOException, InvalidArchiveException {
        int entries = 0, files = 0;
        long total = 0;
        byte[] buf = new byte[16 * 1024];
        try (ZipInputStream zin = new ZipInputStream(new BufferedInputStream(Files.newInputStream(file)), cs)) {
            ZipEntry e;
            while ((e = zin.getNextEntry()) != null) {
                if (++entries > maxEntries) throw new InvalidArchiveException("Zip có quá " + maxEntries + " mục");
                String name = e.getName();
                if (!isSafeEntryName(name)) throw new InvalidArchiveException("Tên mục không hợp lệ trong zip: " + clip(name, 100));
                if (!e.isDirectory()) files++;
                int n;
                while ((n = zin.read(buf)) > 0) {
                    total += n;
                    if (total > maxUncompressed) {
                        throw new InvalidArchiveException("Zip giải nén vượt " + (maxUncompressed / (1024 * 1024)) + " MB");
                    }
                }
            }
        } catch (ZipException | EOFException e) {
            throw new InvalidArchiveException("Zip hỏng / không đọc được: " + e.getMessage());
        }
        return new ZipInfo(entries, files, total);
    }

    /** "PK\3\4" (zip thường) hoặc "PK\5\6" (zip rỗng). */
    static boolean hasZipSignature(Path file) throws IOException {
        byte[] head = new byte[4];
        try (InputStream in = Files.newInputStream(file)) {
            if (in.readNBytes(head, 0, 4) < 4) return false;
        }
        return head[0] == 'P' && head[1] == 'K' && ((head[2] == 3 && head[3] == 4) || (head[2] == 5 && head[3] == 6));
    }

    private static final Pattern DRIVE = Pattern.compile("^[A-Za-z]:.*");

    /** Đường dẫn tương đối an toàn: không rỗng, không '\\', không tuyệt đối ('/', 'C:'), không đoạn "..", không NUL. */
    public static boolean isSafeEntryName(String name) {
        if (name == null || name.isEmpty() || name.length() > 1000) return false;
        if (name.indexOf('\\') >= 0 || name.indexOf('\0') >= 0) return false;
        if (name.startsWith("/") || DRIVE.matcher(name).matches()) return false;
        for (String seg : name.split("/")) {
            if (seg.equals("..")) return false;
        }
        return true;
    }

    /**
     * Chuẩn hóa đường dẫn tương đối của file giảng viên gửi (multipart): '\\' → '/', bỏ "./" và '/' đầu, gộp "//".
     * @return null nếu không hợp lệ (rỗng, "..", tuyệt đối, là thư mục)
     */
    public static String normalizeRelativePath(String raw) {
        if (raw == null) return null;
        String p = raw.replace('\\', '/').trim();
        if (DRIVE.matcher(p).matches() || p.indexOf('\0') >= 0) return null;
        List<String> parts = new ArrayList<>();
        for (String seg : p.split("/")) {
            if (seg.isEmpty() || seg.equals(".")) continue;
            if (seg.equals("..")) return null;
            parts.add(seg);
        }
        if (parts.isEmpty() || p.endsWith("/")) return null;
        String out = String.join("/", parts);
        return out.length() > 1000 ? null : out;
    }

    /**
     * Gom nhiều file thành 1 zip (đường dẫn đã chuẩn hóa). Trùng đường dẫn / sai đường dẫn → {@link InvalidArchiveException}.
     * @return số file đã ghi
     */
    public static int buildZip(List<SourceFile> files, OutputStream out) throws IOException, InvalidArchiveException {
        if (files.isEmpty()) throw new InvalidArchiveException("Không có file nào");
        if (files.size() > MAX_FILES) throw new InvalidArchiveException("Tối đa " + MAX_FILES + " file");
        Set<String> seen = new HashSet<>();
        List<String> names = new ArrayList<>();
        for (SourceFile f : files) {
            String n = normalizeRelativePath(f.path());
            if (n == null) throw new InvalidArchiveException("Đường dẫn file không hợp lệ: " + clip(String.valueOf(f.path()), 100));
            if (!seen.add(n.toLowerCase(Locale.ROOT))) throw new InvalidArchiveException("Trùng đường dẫn file: " + clip(n, 100));
            names.add(n);
        }
        ZipOutputStream zout = new ZipOutputStream(out, StandardCharsets.UTF_8);
        for (int i = 0; i < files.size(); i++) {
            zout.putNextEntry(new ZipEntry(names.get(i)));
            try (InputStream in = files.get(i).data().get()) {
                in.transferTo(zout);
            }
            zout.closeEntry();
        }
        zout.finish();
        return files.size();
    }

    // ------------------------------------------------------------------ chép luồng / băm

    /** Chép luồng vào file, đếm byte; vượt max → {@link TooLargeException} (file đích dở dang do người gọi xóa). */
    public static long copyLimited(InputStream in, Path target, long max) throws IOException {
        long total = 0;
        byte[] buf = new byte[64 * 1024];
        try (OutputStream out = new BufferedOutputStream(Files.newOutputStream(target))) {
            int n;
            while ((n = in.read(buf)) > 0) {
                total += n;
                if (total > max) throw new TooLargeException("Vượt giới hạn " + (max / (1024 * 1024)) + " MB");
                out.write(buf, 0, n);
            }
        }
        return total;
    }

    public static String sha256Hex(Path file) throws IOException {
        MessageDigest md = sha256();
        byte[] buf = new byte[64 * 1024];
        try (InputStream in = Files.newInputStream(file)) {
            int n;
            while ((n = in.read(buf)) > 0) md.update(buf, 0, n);
        }
        return HexFormat.of().formatHex(md.digest());
    }

    private static MessageDigest sha256() {
        try {
            return MessageDigest.getInstance("SHA-256");
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    // ------------------------------------------------------------------ token Agent (docs/01 0x0090)

    /** 32 ký tự hex đầu của HMAC-SHA256(secret, "ws:<workspaceId>:<computerId>"). */
    public static String token(String secret, int workspaceId, int computerId) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            byte[] h = mac.doFinal(("ws:" + workspaceId + ":" + computerId).getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(h).substring(0, 32);
        } catch (Exception e) {
            throw new IllegalStateException("Không tính được HMAC", e);
        }
    }

    /** So sánh thời gian hằng ({@link MessageDigest#isEqual}); không phân biệt hoa/thường. */
    public static boolean tokenMatches(String secret, int workspaceId, int computerId, String given) {
        if (given == null || secret == null || secret.isEmpty()) return false;
        byte[] a = token(secret, workspaceId, computerId).getBytes(StandardCharsets.US_ASCII);
        byte[] b = given.trim().toLowerCase(Locale.ROOT).getBytes(StandardCharsets.US_ASCII);
        return MessageDigest.isEqual(a, b);
    }

    // ------------------------------------------------------------------ tên file / thư mục

    private static final Pattern MARKS = Pattern.compile("\\p{M}+");
    private static final Pattern SPACES = Pattern.compile("\\s+");
    private static final Set<String> WINDOWS_RESERVED = Set.of("CON", "PRN", "AUX", "NUL",
            "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8", "COM9",
            "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9");

    /** Bỏ dấu tiếng Việt (NFD + bỏ dấu, đ→d, Đ→D), gạch ngang Unicode → '-', khoảng trắng gộp 1. */
    public static String stripDiacritics(String s) {
        if (s == null) return "";
        String t = s.replace('đ', 'd').replace('Đ', 'D')
                .replace('–', '-').replace('—', '-').replace('‒', '-').replace('−', '-');
        t = MARKS.matcher(Normalizer.normalize(t, Normalizer.Form.NFD)).replaceAll("");
        return SPACES.matcher(t).replaceAll(" ").trim();
    }

    /** Tên thư mục bài tập: bỏ dấu, chỉ [A-Za-z0-9 ._()-] (ký tự khác → '_'), ≤ 60, hợp lệ trên Windows. */
    public static String folderName(String title) {
        String t = clean(stripDiacritics(title), "[^A-Za-z0-9 ._()\\-]", MAX_FOLDER_NAME);
        return t.isEmpty() ? "BaiTap" : t;
    }

    /** 1 phần tên bài nộp: bỏ dấu, chỉ [A-Za-z0-9 ._-] (khác → '_'), ≤ 40. Có thể trả chuỗi rỗng. */
    public static String namePart(String s) {
        return clean(stripDiacritics(s), "[^A-Za-z0-9 ._\\-]", MAX_NAME_PART);
    }

    /** [MaSV]_[HoTen]_[TenBai].zip – mã trống → UNKNOWN, họ tên trống → tên máy. */
    public static String submissionFileName(String studentCode, String studentName, String title, String computerName) {
        String code = namePart(studentCode);
        if (code.isEmpty()) code = UNKNOWN;
        String name = namePart(studentName);
        if (name.isEmpty()) name = namePart(computerName);
        if (name.isEmpty()) name = UNKNOWN;
        String t = namePart(title);
        if (t.isEmpty()) t = "BaiTap";
        return code + "_" + name + "_" + t + ".zip";
    }

    /**
     * Tên trong file zip tổng hợp: trùng (không phân biệt hoa/thường) → thêm {@code _<TênMáy>} trước ".zip"; vẫn trùng
     * → thêm {@code _<số>}. Giữ thứ tự đầu vào.
     * @param items danh sách [tên gốc, tên máy]
     */
    public static List<String> uniqueNames(List<String[]> items) {
        Map<String, Integer> count = new HashMap<>();
        for (String[] it : items) count.merge(it[0].toLowerCase(Locale.ROOT), 1, Integer::sum);
        Set<String> used = new HashSet<>();
        List<String> out = new ArrayList<>();
        for (String[] it : items) {
            String name = it[0];
            if (count.get(name.toLowerCase(Locale.ROOT)) > 1) {
                String pc = namePart(it[1]);
                name = stem(name) + "_" + (pc.isEmpty() ? UNKNOWN : pc) + ".zip";
            }
            String candidate = name;
            for (int i = 2; !used.add(candidate.toLowerCase(Locale.ROOT)); i++) candidate = stem(name) + "_" + i + ".zip";
            out.add(candidate);
        }
        return out;
    }

    private static String stem(String zipName) {
        return zipName.toLowerCase(Locale.ROOT).endsWith(".zip") ? zipName.substring(0, zipName.length() - 4) : zipName;
    }

    private static String clean(String s, String disallowed, int max) {
        String t = s.replaceAll(disallowed, "_");
        if (t.length() > max) t = t.substring(0, max);
        t = t.strip();
        // Windows không cho tên kết thúc bằng '.' hoặc khoảng trắng; ".", ".." cũng không phải tên hợp lệ
        while (!t.isEmpty() && (t.endsWith(".") || t.endsWith(" "))) t = t.substring(0, t.length() - 1);
        while (!t.isEmpty() && t.startsWith(".")) t = t.substring(1);
        t = t.strip();
        if (WINDOWS_RESERVED.contains(t.toUpperCase(Locale.ROOT))) t = t + "_";
        return t;
    }

    // ------------------------------------------------------------------ CSV

    /** 1 ô CSV: bọc "…" khi có dấu phẩy / nháy / xuống dòng. */
    public static String csvCell(Object v) {
        if (v == null) return "";
        String s = v.toString();
        if (s.contains(",") || s.contains("\"") || s.contains("\n") || s.contains("\r")) {
            return "\"" + s.replace("\"", "\"\"") + "\"";
        }
        return s;
    }

    /** Số phút trễ (làm tròn lên); nộp sớm / đúng hạn → 0; chưa nộp → null. */
    public static Long lateMinutes(Integer lateSeconds) {
        if (lateSeconds == null) return null;
        return lateSeconds <= 0 ? 0L : (lateSeconds + 59L) / 60;
    }

    private static String clip(String s, int n) {
        return s.length() <= n ? s : s.substring(0, n) + "…";
    }
}
