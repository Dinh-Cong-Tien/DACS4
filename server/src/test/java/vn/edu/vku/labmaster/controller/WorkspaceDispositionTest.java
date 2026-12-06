package vn.edu.vku.labmaster.controller;

import org.junit.jupiter.api.Test;
import org.springframework.http.ContentDisposition;

import java.nio.charset.StandardCharsets;

import static org.assertj.core.api.Assertions.assertThat;

/** v1.10: Content-Disposition của file tải về có filename* (RFC 5987) + bản ASCII dự phòng. */
class WorkspaceDispositionTest {

    @Test
    void utf8NameHasAsciiFallbackAndRfc5987() {
        String h = WorkspaceController.disposition("Bài 3 – Đề.zip");
        assertThat(h).startsWith("attachment; filename=\"Bai 3 - De.zip\"; filename*=UTF-8''");
        assertThat(h).contains("B%C3%A0i%203%20%E2%80%93%20%C4%90%E1%BB%81.zip");
        ContentDisposition cd = ContentDisposition.parse(h);
        assertThat(cd.getFilename()).isEqualTo("Bài 3 – Đề.zip");
        assertThat(cd.getCharset()).isEqualTo(StandardCharsets.UTF_8);
    }

    @Test
    void asciiNameUnchanged() {
        String h = WorkspaceController.disposition("2251220001_Nguyen Van An_Lab 3.zip");
        assertThat(h).isEqualTo("attachment; filename=\"2251220001_Nguyen Van An_Lab 3.zip\"; "
                + "filename*=UTF-8''2251220001_Nguyen%20Van%20An_Lab%203.zip");
    }
}
