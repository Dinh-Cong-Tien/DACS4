package vn.edu.vku.labmaster.service;

import org.junit.jupiter.api.Test;
import vn.edu.vku.labmaster.dto.AdminDtos.UserPresence;
import vn.edu.vku.labmaster.websocket.ComputerStatusPublisher;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;

class PresenceServiceTest {

    static final String ELECTRON = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) "
            + "LabMaster/1.0 Chrome/120.0 Electron/28.0.0 Safari/537.36";

    /** Đồng hồ chỉnh được để kiểm "từ lúc". */
    static final class MutableClock extends Clock {
        final AtomicReference<Instant> now = new AtomicReference<>(Instant.parse("2026-12-15T08:00:00Z"));
        @Override public ZoneId getZone() { return ZoneOffset.UTC; }
        @Override public Clock withZone(ZoneId zone) { return this; }
        @Override public Instant instant() { return now.get(); }
        void plusMinutes(long m) { now.set(now.get().plusSeconds(m * 60)); }
    }

    @Test
    void onlineWhileAnySessionOpen_thenLastSeenWhenAllClosed() {
        MutableClock clock = new MutableClock();
        PresenceService p = new PresenceService(clock);

        assertThat(p.of(2).online()).isFalse();
        assertThat(p.of(2).lastSeenAt()).isNull();

        p.connected("s1", 2, ELECTRON);
        clock.plusMinutes(3);
        p.connected("s2", 2, "okhttp/4.12.0");
        UserPresence on = p.of(2);
        assertThat(on.online()).isTrue();
        assertThat(on.desktopSessions()).isEqualTo(1);
        assertThat(on.mobileSessions()).isEqualTo(1);
        assertThat(on.onlineSince()).isEqualTo(LocalDateTime.of(2026, 12, 15, 8, 0));

        clock.plusMinutes(5);
        p.disconnected("s1");
        assertThat(p.of(2).online()).isTrue(); // điện thoại vẫn mở
        assertThat(p.of(2).lastSeenAt()).isNull();

        clock.plusMinutes(2);
        p.disconnected("s2");
        UserPresence off = p.of(2);
        assertThat(off.online()).isFalse();
        assertThat(off.lastSeenAt()).isEqualTo(LocalDateTime.of(2026, 12, 15, 8, 10));
        assertThat(p.snapshot()).containsKey(2);
    }

    @Test
    void unauthenticatedOrDuplicateSessionsIgnored() {
        PresenceService p = new PresenceService(new MutableClock());
        ComputerStatusPublisher ops = mock(ComputerStatusPublisher.class);
        p.setPublisher(ops);

        p.connected("s1", null, ELECTRON); // chưa xác thực → không tính
        p.disconnected("unknown");
        verify(ops, never()).send(any(String.class), any(), any());

        p.connected("s1", 7, ELECTRON);
        p.connected("s1", 7, ELECTRON); // sự kiện lặp
        verify(ops, times(1)).send(eq(PresenceService.TOPIC), isNull(), any());
        assertThat(p.of(7).desktopSessions()).isEqualTo(1);

        p.disconnected("s1");
        p.disconnected("s1");
        verify(ops, times(2)).send(eq(PresenceService.TOPIC), isNull(), any());
    }

    @Test
    void deviceFromUserAgent() {
        assertThat(PresenceService.deviceOf(ELECTRON)).isEqualTo(PresenceService.Device.DESKTOP);
        assertThat(PresenceService.deviceOf("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120 Safari/537.36"))
                .isEqualTo(PresenceService.Device.DESKTOP);
        assertThat(PresenceService.deviceOf("okhttp/4.12.0")).isEqualTo(PresenceService.Device.MOBILE);
        assertThat(PresenceService.deviceOf("Expo Go/2.31 CFNetwork/1568 Darwin/24.0.0")).isEqualTo(PresenceService.Device.MOBILE);
        assertThat(PresenceService.deviceOf("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)")).isEqualTo(PresenceService.Device.MOBILE);
        assertThat(PresenceService.deviceOf(null)).isEqualTo(PresenceService.Device.MOBILE);
    }
}
