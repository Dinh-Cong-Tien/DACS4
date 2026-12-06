package vn.edu.vku.labmaster.service;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** v1.10 – WorkspaceArchives: zip slip, zip bomb, làm sạch tên, token HMAC (docs/05 Mục 10). */
class WorkspaceArchivesTest {

    @TempDir
    Path dir;

    /** Tạo zip với các mục {tên, nội dung}; nội dung null = thư mục. */
    static byte[] zip(String... nameContent) throws IOException {
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        try (ZipOutputStream z = new ZipOutputStream(bos, StandardCharsets.UTF_8)) {
            for (int i = 0; i < nameContent.length; i += 2) {
                z.putNextEntry(new ZipEntry(nameContent[i]));
                if (nameContent[i + 1] != null) z.write(nameContent[i + 1].getBytes(StandardCharsets.UTF_8));
                z.closeEntry();
            }
        }
        return bos.toByteArray();
    }

    Path write(byte[] data) throws IOException {
        Path p = Files.createTempFile(dir, "t", ".zip");
        Files.write(p, data);
        return p;
    }

    // ------------------------------------------------------------------ validateZip

    @Test
    void validZip_countsFilesNotDirectories() throws Exception {
        Path p = write(zip("src/", null, "src/main.cpp", "int main(){}", "README.md", "đề bài"));
        WorkspaceArchives.ZipInfo info = WorkspaceArchives.validateZip(p);
        assertThat(info.entries()).isEqualTo(3);
        assertThat(info.fileCount()).isEqualTo(2);
        assertThat(info.uncompressed()).isEqualTo("int main(){}".length() + "đề bài".getBytes(StandardCharsets.UTF_8).length);
    }

    @Test
    void zipSlip_rejected() throws Exception {
        for (String bad : new String[]{"../evil.txt", "a/../../evil.txt", "/etc/passwd", "C:/Windows/x.dll", "a\\b.txt"}) {
            Path p = write(zip("ok.txt", "x", bad, "y"));
            assertThatThrownBy(() -> WorkspaceArchives.validateZip(p)).as(bad)
                    .isInstanceOf(WorkspaceArchives.InvalidArchiveException.class);
        }
    }

    @Test
    void zipBomb_limitCountedWhileReading() throws Exception {
        String big = "0".repeat(300_000); // nén còn vài trăm byte nhưng giải nén 300 KB
        Path p = write(zip("bomb.txt", big));
        assertThat(Files.size(p)).isLessThan(10_000);
        assertThatThrownBy(() -> WorkspaceArchives.validateZip(p, 100, 100_000))
                .isInstanceOf(WorkspaceArchives.InvalidArchiveException.class).hasMessageContaining("MB");
        assertThat(WorkspaceArchives.validateZip(p, 100, 400_000).uncompressed()).isEqualTo(300_000);
    }

    @Test
    void tooManyEntries_rejected() throws Exception {
        Path p = write(zip("a", "1", "b", "2", "c", "3"));
        assertThatThrownBy(() -> WorkspaceArchives.validateZip(p, 2, 1_000_000))
                .isInstanceOf(WorkspaceArchives.InvalidArchiveException.class).hasMessageContaining("2");
    }

    @Test
    void notAZip_orTruncated_rejected() throws Exception {
        Path text = write("hello world, not a zip".getBytes(StandardCharsets.UTF_8));
        assertThatThrownBy(() -> WorkspaceArchives.validateZip(text)).isInstanceOf(WorkspaceArchives.InvalidArchiveException.class);
        byte[] ok = zip("a.txt", "x".repeat(5000));
        byte[] cut = java.util.Arrays.copyOf(ok, 60);
        Path trunc = write(cut);
        assertThatThrownBy(() -> WorkspaceArchives.validateZip(trunc)).isInstanceOf(WorkspaceArchives.InvalidArchiveException.class);
    }

    @Test
    void emptyZip_isValidWithZeroFiles() throws Exception {
        Path p = write(zip());
        assertThat(WorkspaceArchives.validateZip(p).fileCount()).isZero();
    }

    // ------------------------------------------------------------------ đường dẫn / gom zip

    @Test
    void normalizeRelativePath() {
        assertThat(WorkspaceArchives.normalizeRelativePath("src/main.cpp")).isEqualTo("src/main.cpp");
        assertThat(WorkspaceArchives.normalizeRelativePath("./src//a\\b.txt")).isEqualTo("src/a/b.txt");
        assertThat(WorkspaceArchives.normalizeRelativePath("/abs/x.txt")).isEqualTo("abs/x.txt");
        assertThat(WorkspaceArchives.normalizeRelativePath("../x.txt")).isNull();
        assertThat(WorkspaceArchives.normalizeRelativePath("a/../../x")).isNull();
        assertThat(WorkspaceArchives.normalizeRelativePath("C:/x.txt")).isNull();
        assertThat(WorkspaceArchives.normalizeRelativePath("dir/")).isNull();
        assertThat(WorkspaceArchives.normalizeRelativePath("  ")).isNull();
        assertThat(WorkspaceArchives.normalizeRelativePath(null)).isNull();
    }

    @Test
    void buildZip_keepsNestedPaths_andValidates() throws Exception {
        List<WorkspaceArchives.SourceFile> files = List.of(
                new WorkspaceArchives.SourceFile("src/main.cpp", () -> new ByteArrayInputStream("int main(){}".getBytes())),
                new WorkspaceArchives.SourceFile("Tài liệu/đề.txt", () -> new ByteArrayInputStream("Đề".getBytes(StandardCharsets.UTF_8))));
        Path p = dir.resolve("built.zip");
        try (var out = Files.newOutputStream(p)) {
            assertThat(WorkspaceArchives.buildZip(files, out)).isEqualTo(2);
        }
        assertThat(WorkspaceArchives.validateZip(p).fileCount()).isEqualTo(2);
        assertThat(entryNames(p)).containsExactly("src/main.cpp", "Tài liệu/đề.txt");
    }

    @Test
    void buildZip_rejectsDuplicatesAndBadPaths() {
        var a = new WorkspaceArchives.SourceFile("a.txt", () -> new ByteArrayInputStream(new byte[0]));
        var a2 = new WorkspaceArchives.SourceFile("A.TXT", () -> new ByteArrayInputStream(new byte[0]));
        var bad = new WorkspaceArchives.SourceFile("../x", () -> new ByteArrayInputStream(new byte[0]));
        assertThatThrownBy(() -> WorkspaceArchives.buildZip(List.of(a, a2), new ByteArrayOutputStream()))
                .isInstanceOf(WorkspaceArchives.InvalidArchiveException.class);
        assertThatThrownBy(() -> WorkspaceArchives.buildZip(List.of(a, bad), new ByteArrayOutputStream()))
                .isInstanceOf(WorkspaceArchives.InvalidArchiveException.class);
        assertThatThrownBy(() -> WorkspaceArchives.buildZip(List.of(), new ByteArrayOutputStream()))
                .isInstanceOf(WorkspaceArchives.InvalidArchiveException.class);
    }

    static List<String> entryNames(Path p) throws IOException {
        List<String> out = new ArrayList<>();
        try (ZipInputStream z = new ZipInputStream(Files.newInputStream(p), StandardCharsets.UTF_8)) {
            ZipEntry e;
            while ((e = z.getNextEntry()) != null) out.add(e.getName());
        }
        return out;
    }

    // ------------------------------------------------------------------ copy / sha

    @Test
    void copyLimited_throwsWhenOverLimit() throws Exception {
        Path t = dir.resolve("c.bin");
        assertThat(WorkspaceArchives.copyLimited(new ByteArrayInputStream(new byte[1000]), t, 1000)).isEqualTo(1000);
        assertThatThrownBy(() -> WorkspaceArchives.copyLimited(new ByteArrayInputStream(new byte[1001]), t, 1000))
                .isInstanceOf(WorkspaceArchives.TooLargeException.class);
    }

    @Test
    void sha256Hex_knownValue() throws Exception {
        Path p = write("abc".getBytes(StandardCharsets.US_ASCII));
        assertThat(WorkspaceArchives.sha256Hex(p))
                .isEqualTo("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    }

    // ------------------------------------------------------------------ tên

    @Test
    void folderName_stripsVietnamese_andLimits() {
        assertThat(WorkspaceArchives.folderName("Lab 3 – Danh sách liên kết")).isEqualTo("Lab 3 - Danh sach lien ket");
        assertThat(WorkspaceArchives.folderName("Đồ án: Đường đi ngắn nhất (Dijkstra)"))
                .isEqualTo("Do an_ Duong di ngan nhat (Dijkstra)");
        assertThat(WorkspaceArchives.folderName("Bài/1\\*?")).isEqualTo("Bai_1___");
        assertThat(WorkspaceArchives.folderName("x".repeat(80))).hasSize(60);
        assertThat(WorkspaceArchives.folderName("...")).isEqualTo("BaiTap");
        assertThat(WorkspaceArchives.folderName("bài tập. ")).isEqualTo("bai tap");
        assertThat(WorkspaceArchives.folderName("CON")).isEqualTo("CON_");
        assertThat(WorkspaceArchives.folderName("Lab 3 – Danh sách liên kết")).matches("[A-Za-z0-9 ._()\\-]+");
    }

    @Test
    void submissionFileName_formatAndFallbacks() {
        assertThat(WorkspaceArchives.submissionFileName("2251220001", "Nguyễn Văn An", "Lab 3 – Danh sách liên kết", "LAB01-PC12"))
                .isEqualTo("2251220001_Nguyen Van An_Lab 3 - Danh sach lien ket.zip");
        assertThat(WorkspaceArchives.submissionFileName(" ", null, "Lab", "LAB01-PC12"))
                .isEqualTo("UNKNOWN_LAB01-PC12_Lab.zip");
        String longName = WorkspaceArchives.submissionFileName("1".repeat(50), "Trần ".repeat(20), "T".repeat(70), "PC");
        for (String part : longName.substring(0, longName.length() - 4).split("_")) assertThat(part.length()).isLessThanOrEqualTo(40);
        assertThat(WorkspaceArchives.submissionFileName("22/IT", "A(B)", "x", "PC")).isEqualTo("22_IT_A_B__x.zip");
    }

    @Test
    void uniqueNames_appendsComputerNameOnDuplicate() {
        List<String> out = WorkspaceArchives.uniqueNames(List.of(
                new String[]{"UNKNOWN_PC1_Lab.zip", "PC1"},
                new String[]{"A_B_Lab.zip", "PC2"},
                new String[]{"A_B_Lab.zip", "PC3"}));
        assertThat(out).containsExactly("UNKNOWN_PC1_Lab.zip", "A_B_Lab_PC2.zip", "A_B_Lab_PC3.zip");
        List<String> same = WorkspaceArchives.uniqueNames(List.of(new String[]{"x.zip", "PC"}, new String[]{"x.zip", "PC"}));
        assertThat(same).doesNotHaveDuplicates();
    }

    // ------------------------------------------------------------------ token

    @Test
    void token_is32HexOfHmac_andBoundToWorkspaceAndComputer() throws Exception {
        String t = WorkspaceArchives.token("secret", 5, 12);
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec("secret".getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
        String expected = HexFormat.of().formatHex(mac.doFinal("ws:5:12".getBytes(StandardCharsets.UTF_8))).substring(0, 32);
        assertThat(t).isEqualTo(expected).matches("[0-9a-f]{32}");
        assertThat(WorkspaceArchives.token("secret", 5, 13)).isNotEqualTo(t);
        assertThat(WorkspaceArchives.token("secret", 6, 12)).isNotEqualTo(t);
        assertThat(WorkspaceArchives.tokenMatches("secret", 5, 12, t)).isTrue();
        assertThat(WorkspaceArchives.tokenMatches("secret", 5, 12, t.toUpperCase())).isTrue();
        assertThat(WorkspaceArchives.tokenMatches("secret", 5, 13, t)).isFalse();
        assertThat(WorkspaceArchives.tokenMatches("other", 5, 12, t)).isFalse();
        assertThat(WorkspaceArchives.tokenMatches("secret", 5, 12, null)).isFalse();
        assertThat(WorkspaceArchives.tokenMatches("secret", 5, 12, t.substring(0, 31))).isFalse();
    }

    // ------------------------------------------------------------------ CSV

    @Test
    void csvAndLateMinutes() {
        assertThat(WorkspaceArchives.csvCell("Nguyễn, Văn \"A\"")).isEqualTo("\"Nguyễn, Văn \"\"A\"\"\"");
        assertThat(WorkspaceArchives.csvCell(null)).isEmpty();
        assertThat(WorkspaceArchives.lateMinutes(125)).isEqualTo(3L);
        assertThat(WorkspaceArchives.lateMinutes(60)).isEqualTo(1L);
        assertThat(WorkspaceArchives.lateMinutes(-300)).isEqualTo(0L);
        assertThat(WorkspaceArchives.lateMinutes(null)).isNull();
    }
}
