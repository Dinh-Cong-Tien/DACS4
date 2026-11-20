package vn.edu.vku.labmaster.tcp;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/** Cùng MAC kết nối lại: worker cũ dọn dẹp KHÔNG được xóa nhầm phiên mới (docs/05 Mục 1). */
class SessionRegistryTest {

    @Test
    void sameMacReconnect_oldCleanupDoesNotRemoveNewSession() {
        SessionRegistry reg = new SessionRegistry();
        RecordingSession first = new RecordingSession(5, "00:1A:2B:3C:4D:5E", 1, "PC05");
        RecordingSession second = new RecordingSession(5, "00:1A:2B:3C:4D:5E", 1, "PC05");

        assertThat(reg.register(first)).isNull();
        assertThat(reg.register(second)).isSameAs(first);

        assertThat(first.isReplaced()).isTrue();
        assertThat(first.isClosed()).isTrue();
        assertThat(reg.get(5)).isSameAs(second);

        // Worker cũ gặp EOF sau khi máy đã kết nối lại → unregister trả false, phiên mới vẫn còn
        assertThat(reg.unregister(first)).isFalse();
        assertThat(reg.get(5)).isSameAs(second);
        assertThat(reg.isOnline(5)).isTrue();

        // Phiên hiện hành mất kết nối → xóa thật
        assertThat(reg.unregister(second)).isTrue();
        assertThat(reg.get(5)).isNull();
    }

    @Test
    void cleanupRunsOnlyOnce() {
        RecordingSession s = new RecordingSession(1, "AA:AA:AA:AA:AA:AA", 1, "PC01");
        assertThat(s.markCleanedUp()).isTrue();
        assertThat(s.markCleanedUp()).isFalse();
    }

    @Test
    void inRoomFiltersByRoom() {
        SessionRegistry reg = new SessionRegistry();
        reg.register(new RecordingSession(1, "00:00:00:00:00:01", 1, "A"));
        reg.register(new RecordingSession(2, "00:00:00:00:00:02", 2, "B"));
        reg.register(new RecordingSession(3, "00:00:00:00:00:03", 1, "C"));
        assertThat(reg.inRoom(1)).hasSize(2);
        assertThat(reg.inRoom(2)).hasSize(1);
    }
}
