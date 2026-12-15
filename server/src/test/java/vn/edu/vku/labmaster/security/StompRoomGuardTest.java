package vn.edu.vku.labmaster.security;

import org.junit.jupiter.api.Test;
import org.springframework.messaging.Message;
import org.springframework.messaging.MessagingException;
import org.springframework.messaging.simp.SimpMessageHeaderAccessor;
import org.springframework.messaging.simp.SimpMessageType;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.MessageBuilder;
import vn.edu.vku.labmaster.security.StompDestinations.Kind;
import vn.edu.vku.labmaster.websocket.ComputerStatusPublisher;
import vn.edu.vku.labmaster.websocket.RoomOutboundInterceptor;

import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/** v1.5 – phân tích destination, SUBSCRIBE/SEND (lớp 1) và bộ lọc chiều ra (lớp 2). */
class StompRoomGuardTest {

    // ------------------------------------------------------------------ destination parsing

    @Test
    void parseSubscribe_whitelistOnly_strictNumericIds() {
        assertThat(StompDestinations.parseSubscribe("/topic/computers/status").kind()).isEqualTo(Kind.GLOBAL);
        assertThat(StompDestinations.parseSubscribe("/topic/computers/metrics").kind()).isEqualTo(Kind.GLOBAL);
        assertThat(StompDestinations.parseSubscribe("/topic/alerts").kind()).isEqualTo(Kind.GLOBAL);
        assertThat(StompDestinations.parseSubscribe("/topic/broadcast").kind()).isEqualTo(Kind.GLOBAL);
        assertThat(StompDestinations.parseSubscribe("/topic/rooms/12/thumbnails"))
                .isEqualTo(new StompDestinations.Target(Kind.ROOM, 12));
        assertThat(StompDestinations.parseSubscribe("/topic/remote/7")).isEqualTo(new StompDestinations.Target(Kind.COMPUTER, 7));
        assertThat(StompDestinations.parseSubscribe("/topic/exams/3/submissions")).isEqualTo(new StompDestinations.Target(Kind.EXAM, 3));
        assertThat(StompDestinations.parseSubscribe("/topic/exams/3/alerts").kind()).isEqualTo(Kind.EXAM);
        assertThat(StompDestinations.parseSubscribe("/topic/exams/3/status").kind()).isEqualTo(Kind.EXAM);
        // v1.15
        assertThat(StompDestinations.parseSubscribe("/topic/exams/3/evidence")).isEqualTo(new StompDestinations.Target(Kind.EXAM, 3));
        assertThat(StompDestinations.parseSubscribe("/topic/exams/3/integrity")).isEqualTo(new StompDestinations.Target(Kind.EXAM, 3));
        assertThat(StompDestinations.parseSubscribe("/topic/exams/3/evidence/x")).isNull();
        assertThat(StompDestinations.parseSubscribe("/topic/exams/*/integrity")).isNull();

        for (String bad : new String[]{null, "", "/topic", "/topic/", "/topic/**", "/topic/rooms/*/thumbnails",
                "/topic/rooms/**", "/topic/remote/*", "/topic/remote/{id}", "/topic/remote/abc", "/topic/remote/-1",
                "/topic/remote/1/", "/topic/remote/01x", "/topic/remote/1234567890", "/topic/rooms/1/../2/thumbnails",
                "/topic/rooms/1/thumbnails/x", "/topic/exams/1/other", "/topic/computers/status/", "/topic/computers/*",
                "/topic/computers/**", "/user/queue/x", "/app/remote/1/input", "/topic/remote/ 1", "/topic/remote/１"}) {
            assertThat(StompDestinations.parseSubscribe(bad)).as(bad).isNull();
        }
    }

    @Test
    void parseSend_onlyRemoteInput() {
        assertThat(StompDestinations.parseSend("/app/remote/5/input")).isEqualTo(5);
        assertThat(StompDestinations.parseSend("/topic/computers/status")).isNull();
        assertThat(StompDestinations.parseSend("/topic/remote/5")).isNull();
        assertThat(StompDestinations.parseSend("/app/remote/x/input")).isNull();
        assertThat(StompDestinations.parseSend(null)).isNull();
    }

    // ------------------------------------------------------------------ lớp 1: SUBSCRIBE / SEND

    RoomAccessService access = mock(RoomAccessService.class);
    StompSessionUsers sessions = new StompSessionUsers();
    StompAuthInterceptor inbound = new StompAuthInterceptor(mock(JwtService.class), access, sessions);

    private Message<byte[]> frame(StompCommand cmd, String dest, Integer userId) {
        StompHeaderAccessor acc = StompHeaderAccessor.create(cmd);
        acc.setDestination(dest);
        acc.setSessionId("s1");
        if (userId != null) acc.setUser(JwtService.toAuthentication(new AuthUser(userId, "u", "ROLE_TEACHER")));
        acc.setLeaveMutable(true);
        return MessageBuilder.createMessage(new byte[0], acc.getMessageHeaders());
    }

    @Test
    void subscribe_checksRoomComputerExam_andRejectsUnknown() {
        when(access.exists(2)).thenReturn(true);
        when(access.canAccessRoom(2, 1)).thenReturn(true);
        when(access.canAccessComputer(2, 10)).thenReturn(true);
        when(access.canAccessExam(2, 5)).thenReturn(true);

        assertThat(inbound.canSubscribe(2, "/topic/rooms/1/thumbnails")).isTrue();
        assertThat(inbound.canSubscribe(2, "/topic/rooms/2/thumbnails")).isFalse();
        assertThat(inbound.canSubscribe(2, "/topic/remote/10")).isTrue();
        assertThat(inbound.canSubscribe(2, "/topic/remote/20")).isFalse();
        assertThat(inbound.canSubscribe(2, "/topic/exams/5/alerts")).isTrue();
        assertThat(inbound.canSubscribe(2, "/topic/exams/6/alerts")).isFalse();
        assertThat(inbound.canSubscribe(2, "/topic/exams/5/evidence")).isTrue();   // v1.15
        assertThat(inbound.canSubscribe(2, "/topic/exams/6/evidence")).isFalse();
        assertThat(inbound.canSubscribe(2, "/topic/exams/5/integrity")).isTrue();
        assertThat(inbound.canSubscribe(2, "/topic/exams/6/integrity")).isFalse();
        assertThat(inbound.canSubscribe(2, "/topic/computers/status")).isTrue();
        assertThat(inbound.canSubscribe(3, "/topic/computers/status")).isFalse(); // user không tồn tại
        assertThat(inbound.canSubscribe(2, "/topic/**")).isFalse();

        assertThatThrownBy(() -> inbound.preSend(frame(StompCommand.SUBSCRIBE, "/topic/rooms/2/thumbnails", 2), null))
                .isInstanceOf(MessagingException.class).hasMessageContaining("FORBIDDEN");
        assertThatThrownBy(() -> inbound.preSend(frame(StompCommand.SUBSCRIBE, "/topic/rooms/1/thumbnails", null), null))
                .isInstanceOf(MessagingException.class).hasMessageContaining("UNAUTHORIZED");
        assertThat(inbound.preSend(frame(StompCommand.SUBSCRIBE, "/topic/rooms/1/thumbnails", 2), null)).isNotNull();
    }

    @Test
    void send_toTopic_isRejected_onlyRemoteInputAllowed() {
        when(access.exists(2)).thenReturn(true);
        assertThatThrownBy(() -> inbound.preSend(frame(StompCommand.SEND, "/topic/computers/status", 2), null))
                .isInstanceOf(MessagingException.class).hasMessageContaining("FORBIDDEN");
        assertThatThrownBy(() -> inbound.preSend(frame(StompCommand.SEND, "/topic/remote/10", 2), null))
                .isInstanceOf(MessagingException.class);
        assertThat(inbound.preSend(frame(StompCommand.SEND, "/app/remote/10/input", 2), null)).isNotNull();
    }

    // ------------------------------------------------------------------ lớp 2: chiều ra

    RoomOutboundInterceptor outbound = new RoomOutboundInterceptor(access, sessions);

    private static Message<byte[]> out(SimpMessageType type, String session, String roomHeader, String... extra) {
        return outTo("/topic/computers/status", type, session, roomHeader, extra);
    }

    private static Message<byte[]> outTo(String dest, SimpMessageType type, String session, String roomHeader, String... extra) {
        SimpMessageHeaderAccessor acc = SimpMessageHeaderAccessor.create(type);
        acc.setSessionId(session);
        acc.setDestination(dest);
        if (roomHeader != null) acc.addNativeHeader(ComputerStatusPublisher.ROOM_HEADER, roomHeader);
        for (String e : extra) acc.addNativeHeader(ComputerStatusPublisher.ROOM_HEADER, e);
        return MessageBuilder.createMessage(new byte[0], acc.getMessageHeaders());
    }

    @Test
    void outbound_filtersByRoomHeader_failClosed() {
        sessions.put("t", 2);
        sessions.put("adm", 1);
        sessions.put("gone", 9);
        when(access.access(2)).thenReturn(new RoomAccessService.Access(true, false, Set.of(1), Long.MAX_VALUE));
        when(access.access(1)).thenReturn(new RoomAccessService.Access(true, true, Set.of(), Long.MAX_VALUE));
        when(access.access(9)).thenReturn(new RoomAccessService.Access(false, false, Set.of(), Long.MAX_VALUE));
        when(access.access(null)).thenReturn(new RoomAccessService.Access(false, false, Set.of(), 0));

        assertThat(outbound.preSend(out(SimpMessageType.MESSAGE, "t", "1"), null)).isNotNull();
        assertThat(outbound.preSend(out(SimpMessageType.MESSAGE, "t", "2"), null)).isNull();
        assertThat(outbound.preSend(out(SimpMessageType.MESSAGE, "t", null), null)).isNull();       // thiếu header
        assertThat(outbound.preSend(out(SimpMessageType.MESSAGE, "t", "abc"), null)).isNull();      // sai định dạng
        assertThat(outbound.preSend(out(SimpMessageType.MESSAGE, "t", "1", "2"), null)).isNull();   // 2 giá trị → mơ hồ
        assertThat(outbound.preSend(out(SimpMessageType.MESSAGE, "adm", "2"), null)).isNotNull();
        assertThat(outbound.preSend(out(SimpMessageType.MESSAGE, "adm", null), null)).isNotNull(); // admin: cả frame không nhãn
        assertThat(outbound.preSend(out(SimpMessageType.MESSAGE, "gone", "1"), null)).isNull();     // user đã bị xóa
        assertThat(outbound.preSend(out(SimpMessageType.MESSAGE, "unknown-session", "1"), null)).isNull();

        // Không đụng frame không phải MESSAGE
        assertThat(outbound.preSend(out(SimpMessageType.HEARTBEAT, "unknown-session", null), null)).isNotNull();
        assertThat(outbound.preSend(out(SimpMessageType.CONNECT_ACK, "unknown-session", null), null)).isNotNull();
        assertThat(outbound.preSend(out(SimpMessageType.DISCONNECT_ACK, "t", null), null)).isNotNull();

        sessions.remove("t"); // DISCONNECT → không còn frame nào
        assertThat(outbound.preSend(out(SimpMessageType.MESSAGE, "t", "1"), null)).isNull();
    }

    @Test
    void outbound_v122_messages_teacherAndAdminConversationsSeparated() {
        sessions.put("t", 2);
        sessions.put("adm", 1);
        when(access.access(2)).thenReturn(new RoomAccessService.Access(true, false, Set.of(1), Long.MAX_VALUE));
        when(access.access(1)).thenReturn(new RoomAccessService.Access(true, true, Set.of(), Long.MAX_VALUE));
        String dest = "/topic/rooms/1/messages";
        // hội thoại với giảng viên (có header phòng): giảng viên phòng 1 nhận, quản trị viên KHÔNG
        assertThat(outbound.preSend(outTo(dest, SimpMessageType.MESSAGE, "t", "1"), null)).isNotNull();
        assertThat(outbound.preSend(outTo(dest, SimpMessageType.MESSAGE, "adm", "1"), null)).isNull();
        // hội thoại với quản trị viên (không header): chỉ quản trị viên
        assertThat(outbound.preSend(outTo(dest, SimpMessageType.MESSAGE, "adm", null), null)).isNotNull();
        assertThat(outbound.preSend(outTo(dest, SimpMessageType.MESSAGE, "t", null), null)).isNull();
        // topic khác của phòng (giơ tay) không đổi: quản trị viên vẫn nhận
        assertThat(outbound.preSend(outTo("/topic/rooms/1/hands", SimpMessageType.MESSAGE, "adm", "1"), null)).isNotNull();
        assertThat(RoomOutboundInterceptor.isRoomMessages("/topic/rooms/12/messages")).isTrue();
        assertThat(RoomOutboundInterceptor.isRoomMessages("/topic/rooms/12/messages/x")).isFalse();
    }
}
