package vn.edu.vku.labmaster.security;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.*;

/** v1.6: topic mới vào danh sách trắng SUBSCRIBE – theo phòng (layout/session/app-policy) và toàn cục (app-blocks, schedules). */
class StompV16TopicsTest {

    @Test
    void roomTopics_parsedWithRoomId_strict() {
        for (String t : new String[]{"layout", "session", "app-policy", "thumbnails", "participants"}) {
            StompDestinations.Target target = StompDestinations.parseSubscribe("/topic/rooms/12/" + t);
            assertThat(target).as(t).isEqualTo(new StompDestinations.Target(StompDestinations.Kind.ROOM, 12));
        }
        assertThat(StompDestinations.parseSubscribe("/topic/rooms/*/layout")).isNull();
        assertThat(StompDestinations.parseSubscribe("/topic/rooms/1/session/x")).isNull();
        assertThat(StompDestinations.parseSubscribe("/topic/rooms/1/app-policies")).isNull();
        assertThat(StompDestinations.parseSubscribe("/topic/rooms/abc/layout")).isNull();
    }

    @Test
    void globalTopics() {
        assertThat(StompDestinations.parseSubscribe("/topic/app-blocks").kind()).isEqualTo(StompDestinations.Kind.GLOBAL);
        assertThat(StompDestinations.parseSubscribe("/topic/schedules").kind()).isEqualTo(StompDestinations.Kind.GLOBAL);
        assertThat(StompDestinations.parseSubscribe("/topic/app-blocks/1")).isNull();
    }

    @Test
    void subscribe_roomTopic_requiresAssignment() {
        RoomAccessService access = mock(RoomAccessService.class);
        when(access.canAccessRoom(5, 1)).thenReturn(true);
        when(access.canAccessRoom(5, 2)).thenReturn(false);
        when(access.exists(5)).thenReturn(true);
        StompAuthInterceptor i = new StompAuthInterceptor(mock(JwtService.class), access, new StompSessionUsers());
        assertThat(i.canSubscribe(5, "/topic/rooms/1/session")).isTrue();
        assertThat(i.canSubscribe(5, "/topic/rooms/2/session")).isFalse();
        assertThat(i.canSubscribe(5, "/topic/rooms/2/app-policy")).isFalse();
        assertThat(i.canSubscribe(5, "/topic/rooms/2/layout")).isFalse();
        assertThat(i.canSubscribe(5, "/topic/app-blocks")).isTrue(); // lọc từng frame theo header phòng ở chiều ra
    }
}
