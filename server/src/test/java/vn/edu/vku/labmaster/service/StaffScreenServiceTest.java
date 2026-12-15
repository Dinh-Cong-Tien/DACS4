package vn.edu.vku.labmaster.service;

import org.junit.jupiter.api.Test;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;

import static org.assertj.core.api.Assertions.assertThat;

/** v1.22 – ảnh màn hình máy giảng viên (docs/03 Mục 7.9). */
class StaffScreenServiceTest {

    private static final byte[] JPEG = {(byte) 0xFF, (byte) 0xD8, (byte) 0xFF, (byte) 0xE0, 1, 2, 3};

    @Test
    void keepsLatestValidJpeg_perUser() {
        StaffScreenService s = new StaffScreenService(Clock.fixed(Instant.parse("2026-12-15T03:00:00Z"), ZoneId.of("Asia/Ho_Chi_Minh")));
        assertThat(s.put(7, JPEG, "DESKTOP-93GRENG")).isTrue();
        assertThat(s.latest(7)).hasValueSatisfying(shot -> {
            assertThat(shot.jpeg()).isEqualTo(JPEG);
            assertThat(shot.host()).isEqualTo("DESKTOP-93GRENG");
            assertThat(shot.capturedAt().toString()).isEqualTo("2026-12-15T10:00");
        });
        assertThat(s.latest(8)).isEmpty();
        s.forget(7);
        assertThat(s.latest(7)).isEmpty();
    }

    @Test
    void rejectsInvalid() {
        StaffScreenService s = new StaffScreenService();
        assertThat(s.put(7, new byte[]{1, 2, 3, 4}, null)).isFalse();             // không phải JPEG
        assertThat(s.put(7, new byte[0], null)).isFalse();
        assertThat(s.put(7, new byte[StaffScreenService.MAX_BYTES + 1], null)).isFalse();
        assertThat(s.put(null, JPEG, null)).isFalse();
        assertThat(StaffScreenService.cleanHost(" PC<script>01 ")).isEqualTo("PCscript01");
        assertThat(StaffScreenService.cleanHost("   ")).isNull();
    }
}
