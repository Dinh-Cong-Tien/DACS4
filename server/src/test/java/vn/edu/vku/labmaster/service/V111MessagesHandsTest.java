package vn.edu.vku.labmaster.service;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.test.util.ReflectionTestUtils;
import vn.edu.vku.labmaster.dto.ComputerDtos.CommandRequest;
import vn.edu.vku.labmaster.dto.ComputerDtos.CommandResult;
import vn.edu.vku.labmaster.dto.MessageDtos.Communication;
import vn.edu.vku.labmaster.dto.MessageDtos.HandDto;
import vn.edu.vku.labmaster.entity.*;
import vn.edu.vku.labmaster.repository.*;
import vn.edu.vku.labmaster.security.AuthUser;
import vn.edu.vku.labmaster.security.RoomAccessService;
import vn.edu.vku.labmaster.security.StompDestinations;
import vn.edu.vku.labmaster.tcp.Json;
import vn.edu.vku.labmaster.tcp.Opcode;
import vn.edu.vku.labmaster.tcp.PendingRequests;
import vn.edu.vku.labmaster.tcp.RecordingSession;
import vn.edu.vku.labmaster.tcp.SessionRegistry;
import vn.edu.vku.labmaster.websocket.ComputerStatusPublisher;

import java.time.LocalDateTime;
import java.util.*;
import java.util.concurrent.atomic.AtomicLong;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/** v1.11 – Tin nhắn 2 chiều & Giơ tay (docs/01 0x0037–0x0039, docs/03 Mục 16) – không cần DB. */
class V111MessagesHandsTest {

    static final LocalDateTime T0 = LocalDateTime.of(2026, 11, 29, 9, 0, 0);

    HandRaiseRepository handRepo = mock(HandRaiseRepository.class);
    ChatMessageRepository msgRepo = mock(ChatMessageRepository.class);
    ComputerRepository computers = mock(ComputerRepository.class);
    ClassSessionRepository sessions = mock(ClassSessionRepository.class);
    SessionParticipantRepository participants = mock(SessionParticipantRepository.class);
    UserRepository users = mock(UserRepository.class);
    ComputerStatusPublisher publisher = mock(ComputerStatusPublisher.class);
    SessionRegistry registry = new SessionRegistry();
    StudentIdentity identity = new StudentIdentity(participants);
    StudentMessageLimiter limiter = new StudentMessageLimiter();
    AuthUser teacher = new AuthUser(7, "teacher", "ROLE_TEACHER");

    HandService hands;
    MessageService messages;

    /** Bảng hand_raises / messages giả trong bộ nhớ. */
    List<HandRaise> handTable = new ArrayList<>();
    List<ChatMessage> msgTable = new ArrayList<>();
    long nextId = 1;
    long clockSec = 0;
    Map<Integer, Computer> pcs = new HashMap<>();

    @BeforeEach
    void setUp() {
        hands = new HandService(handRepo, computers, sessions, identity, registry, new RoomLocks(), publisher, users);
        hands.setClock(() -> T0.plusSeconds(clockSec++));
        messages = new MessageService(msgRepo, handRepo, sessions, computers, identity, limiter, publisher);
        messages.setClock(() -> T0.plusSeconds(clockSec++));

        when(handRepo.save(any(HandRaise.class))).thenAnswer(inv -> {
            HandRaise h = inv.getArgument(0);
            if (h.getId() == null) {
                ReflectionTestUtils.setField(h, "id", nextId++);
                handTable.add(h);
            }
            return h;
        });
        when(handRepo.findFirstByComputerIdAndLoweredAtIsNull(anyInt())).thenAnswer(inv -> handTable.stream()
                .filter(h -> h.isOpen() && h.getComputerId().equals(inv.getArgument(0))).findFirst());
        when(handRepo.findByRoomIdAndLoweredAtIsNullOrderByRaisedAtAscIdAsc(anyInt())).thenAnswer(inv -> handTable.stream()
                .filter(h -> h.isOpen() && h.getRoomId().equals(inv.getArgument(0)))
                .sorted(Comparator.comparing(HandRaise::getRaisedAt)).toList());
        when(msgRepo.save(any(ChatMessage.class))).thenAnswer(inv -> {
            ChatMessage m = inv.getArgument(0);
            if (m.getId() == null) {
                ReflectionTestUtils.setField(m, "id", nextId++);
                msgTable.add(m);
            }
            return m;
        });
        when(msgRepo.findByComputerIdAndMessageIdAndDirectionAndReadAtIsNull(anyInt(), anyString(), anyString()))
                .thenAnswer(inv -> msgTable.stream().filter(m -> m.getComputerId().equals(inv.getArgument(0))
                        && inv.getArgument(1).equals(m.getMessageId()) && m.getDirection().equals(inv.getArgument(2))
                        && m.getReadAt() == null).toList());
        when(computers.findById(anyInt())).thenAnswer(inv -> Optional.ofNullable(pcs.get(inv.<Integer>getArgument(0))));
        when(computers.findAllById(any())).thenAnswer(inv -> {
            List<Computer> out = new ArrayList<>();
            for (Object id : (Iterable<?>) inv.getArgument(0)) if (pcs.containsKey(id)) out.add(pcs.get(id));
            return out;
        });
        when(sessions.findFirstByRoomIdAndEndedAtIsNull(anyInt())).thenReturn(Optional.empty());
        User u = mock(User.class);
        when(u.getFullName()).thenReturn("Giảng viên Thực hành");
        when(users.findById(7)).thenReturn(Optional.of(u));
    }

    Computer pc(int id, int roomId, boolean online) {
        Computer c = new Computer();
        ReflectionTestUtils.setField(c, "id", id);
        c.setRoomId(roomId);
        c.setComputerName(String.format("LAB01-PC%02d", id));
        c.setStatus(online ? ComputerStatus.ONLINE : ComputerStatus.OFFLINE);
        c.setWindowsUser("sv" + id);
        pcs.put(id, c);
        if (online) registry.register(new RecordingSession(id, String.format("00:00:00:00:00:%02d", id), roomId, c.getComputerName()));
        return c;
    }

    RecordingSession s(int id) {
        return (RecordingSession) registry.get(id);
    }

    JsonNode lastHandState(int id) {
        RecordingSession.Sent sent = s(id).last(Opcode.HAND_STATE);
        return sent == null ? null : sent.json();
    }

    static JsonNode json(String raw) throws Exception {
        return Json.parse(raw.getBytes(java.nio.charset.StandardCharsets.UTF_8));
    }

    void raise(int id, String note) throws Exception {
        hands.onHandRaise(s(id), json(note == null ? "{\"raised\":true}" : "{\"raised\":true,\"note\":\"" + note + "\"}"));
    }

    ClassSession session(int id, int roomId, LocalDateTime start) {
        ClassSession cs = new ClassSession(roomId, "Buổi", 7, start);
        ReflectionTestUtils.setField(cs, "id", id);
        return cs;
    }

    // ================================================================== rate limiter

    @Test
    void limiter_minGap_and_window() {
        AtomicLong now = new AtomicLong(0);
        limiter.setClock(now::get);
        assertThat(limiter.tryAcquire(1)).isTrue();
        now.set(1_999);
        assertThat(limiter.tryAcquire(1)).isFalse();        // < 2 s
        assertThat(limiter.tryAcquire(2)).isTrue();         // máy khác độc lập
        now.set(2_000);
        assertThat(limiter.tryAcquire(1)).isTrue();
        // tới 30 tin trong 10 phút
        for (int i = 3; i <= 30; i++) {
            now.addAndGet(2_000);
            assertThat(limiter.tryAcquire(1)).isTrue();
        }
        now.addAndGet(2_000);
        assertThat(limiter.tryAcquire(1)).isFalse();        // tin thứ 31
        now.set(StudentMessageLimiter.WINDOW_MS);           // cửa sổ mới
        assertThat(limiter.tryAcquire(1)).isTrue();
        assertThat(limiter.tryAcquire(null)).isFalse();
    }

    @Test
    void limiter_rejectedNotCounted() {
        AtomicLong now = new AtomicLong(0);
        limiter.setClock(now::get);
        assertThat(limiter.tryAcquire(1)).isTrue();
        for (int i = 0; i < 100; i++) assertThat(limiter.tryAcquire(1)).isFalse(); // spam trong 2 s
        now.set(2_000);
        assertThat(limiter.tryAcquire(1)).isTrue();         // spam bị từ chối không ăn hạn mức 30
    }

    // ================================================================== danh tính

    @Test
    void identity_participantThenPayloadThenWindowsUser() {
        Computer c = pc(3, 1, false);
        SessionParticipant p = new SessionParticipant(40, "2251220001", "Nguyễn Văn An", SessionParticipant.ADMITTED, T0);
        SessionParticipant pending = new SessionParticipant(40, "X1", "Khách", SessionParticipant.PENDING, T0);
        when(participants.findBySessionIdAndComputerIdAndLeftAtIsNull(40, 3)).thenReturn(List.of(pending, p));
        assertThat(identity.resolve(40, c, "999", "Giả mạo")).isEqualTo(new StudentIdentity.Who("2251220001", "Nguyễn Văn An"));
        // không có buổi / không có người ADMITTED → giá trị gửi lên
        when(participants.findBySessionIdAndComputerIdAndLeftAtIsNull(41, 3)).thenReturn(List.of(pending));
        assertThat(identity.resolve(41, c, " 2251 ", "An")).isEqualTo(new StudentIdentity.Who("2251", "An"));
        assertThat(identity.resolve(null, c, "2251", null)).isEqualTo(new StudentIdentity.Who("2251", "sv3"));
        // vẫn trống → tài khoản Windows
        assertThat(identity.resolve(null, c, "  ", "")).isEqualTo(new StudentIdentity.Who(null, "sv3"));
    }

    // ================================================================== hàng chờ giơ tay

    @Test
    void raise_positionsInOrder_everyRaisedMachineNotified() throws Exception {
        pc(1, 1, true);
        pc(2, 1, true);
        pc(3, 1, true);
        raise(2, "Lỗi biên dịch");
        raise(1, null);
        raise(3, null);
        assertThat(lastHandState(2).get("position").asInt()).isEqualTo(1);
        assertThat(lastHandState(1).get("position").asInt()).isEqualTo(2);
        assertThat(lastHandState(3).get("position").asInt()).isEqualTo(3);
        assertThat(lastHandState(3).get("raised").asBoolean()).isTrue();
        List<HandDto> q = hands.list(1);
        assertThat(q).extracting(HandDto::computerId).containsExactly(2, 1, 3);
        assertThat(q).extracting(HandDto::position).containsExactly(1, 2, 3);
        assertThat(q.get(0).note()).isEqualTo("Lỗi biên dịch");
        assertThat(q.get(0).studentName()).isEqualTo("sv2");
        verify(publisher, times(3)).send(eq("/topic/rooms/1/hands"), eq(1), argThat(m -> "RAISED".equals(((Map<?, ?>) m).get("event"))));
    }

    @Test
    void raiseAgain_onlyUpdatesNote_orderUnchanged() throws Exception {
        pc(1, 1, true);
        pc(2, 1, true);
        raise(1, "a");
        raise(2, null);
        raise(1, "lý do mới");
        assertThat(handTable).hasSize(2);
        assertThat(hands.list(1)).extracting(HandDto::computerId).containsExactly(1, 2);
        assertThat(hands.list(1).get(0).note()).isEqualTo("lý do mới");
        assertThat(lastHandState(1).get("position").asInt()).isEqualTo(1);
    }

    @Test
    void selfLower_updatesOthers_andIsIdempotent() throws Exception {
        pc(1, 1, true);
        pc(2, 1, true);
        pc(3, 1, true);
        raise(1, null);
        raise(2, null);
        raise(3, null);
        hands.onHandRaise(s(2), json("{\"raised\":false}"));
        JsonNode st = lastHandState(2);
        assertThat(st.get("raised").asBoolean()).isFalse();
        assertThat(st.get("position").asInt()).isZero();
        assertThat(st.get("reason").asText()).isEqualTo("SELF");
        assertThat(lastHandState(3).get("position").asInt()).isEqualTo(2);   // dồn lên
        assertThat(lastHandState(1).get("position").asInt()).isEqualTo(1);
        assertThat(handTable.get(1).getLoweredReason()).isEqualTo("SELF");
        // hạ lần nữa → vẫn trả HAND_STATE, không đổi DB
        int before = s(2).sent.size();
        hands.onHandRaise(s(2), json("{\"raised\":false}"));
        assertThat(s(2).sent.size()).isEqualTo(before + 1);
        assertThat(handTable).filteredOn(HandRaise::isOpen).hasSize(2);
        // giơ lại → dòng mới, cuối hàng
        raise(2, null);
        assertThat(handTable).hasSize(4);
        assertThat(lastHandState(2).get("position").asInt()).isEqualTo(3);
    }

    @Test
    void teacherLower_reasonTeacher_loweredByName_idempotent() throws Exception {
        Computer c1 = pc(1, 1, true);
        pc(2, 1, true);
        raise(1, null);
        raise(2, null);
        assertThat(hands.lowerByTeacher(c1, teacher)).isTrue();
        JsonNode st = lastHandState(1);
        assertThat(st.get("raised").asBoolean()).isFalse();
        assertThat(st.get("reason").asText()).isEqualTo("TEACHER");
        assertThat(st.get("loweredBy").asText()).isEqualTo("Giảng viên Thực hành");
        assertThat(lastHandState(2).get("position").asInt()).isEqualTo(1);
        assertThat(handTable.get(0).getLoweredBy()).isEqualTo(7);
        verify(publisher).send(eq("/topic/rooms/1/hands"), eq(1),
                argThat(m -> "LOWERED".equals(((Map<?, ?>) m).get("event")) && Integer.valueOf(1).equals(((Map<?, ?>) m).get("computerId"))));
        int sent = s(1).sent.size();
        assertThat(hands.lowerByTeacher(c1, teacher)).isFalse();      // không giơ tay → không làm gì (REST 204)
        assertThat(s(1).sent.size()).isEqualTo(sent);
    }

    @Test
    void lowerAll_onlyThatRoom() throws Exception {
        pc(1, 1, true);
        pc(2, 1, true);
        pc(5, 2, true);
        raise(1, null);
        raise(2, null);
        raise(5, null);
        assertThat(hands.lowerAll(1, teacher)).isEqualTo(2);
        assertThat(hands.list(1)).isEmpty();
        assertThat(hands.list(2)).hasSize(1);
        assertThat(lastHandState(1).get("reason").asText()).isEqualTo("TEACHER");
        assertThat(lastHandState(2).get("reason").asText()).isEqualTo("TEACHER");
        assertThat(lastHandState(5).get("raised").asBoolean()).isTrue();
        assertThat(hands.lowerAll(1, teacher)).isZero();
    }

    @Test
    void handRaise_ignoredInExam() throws Exception {
        Computer c = pc(1, 1, true);
        c.setStatus(ComputerStatus.IN_EXAM);
        raise(1, null);
        assertThat(handTable).isEmpty();
        assertThat(lastHandState(1)).isNull();
    }

    // ================================================================== tự hạ

    @Test
    void autoLower_offline_noSendToOfflineMachine_othersUpdated() throws Exception {
        pc(1, 1, true);
        pc(2, 1, true);
        raise(1, null);
        raise(2, null);
        RecordingSession gone = s(1);
        int sent = gone.sent.size();
        registry.unregister(gone);
        hands.onComputerOffline(1);
        assertThat(handTable.get(0).getLoweredReason()).isEqualTo("OFFLINE");
        assertThat(gone.sent.size()).isEqualTo(sent);
        assertThat(lastHandState(2).get("position").asInt()).isEqualTo(1);
        hands.onComputerOffline(1); // idempotent
        assertThat(handTable).filteredOn(HandRaise::isOpen).hasSize(1);
    }

    @Test
    void autoLower_sessionEnd_and_examStart() throws Exception {
        pc(1, 1, true);
        pc(2, 1, true);
        pc(3, 1, true);
        raise(1, null);
        raise(2, null);
        raise(3, null);
        hands.onExamStarted(3);
        assertThat(lastHandState(3).get("reason").asText()).isEqualTo("SELF");
        assertThat(handTable.get(2).getLoweredReason()).isEqualTo("SELF");
        LocalDateTime end = T0.plusHours(2);
        hands.onSessionEnded(1, end);
        assertThat(lastHandState(1).get("reason").asText()).isEqualTo("SESSION_END");
        assertThat(lastHandState(2).get("reason").asText()).isEqualTo("SESSION_END");
        assertThat(handTable.get(0).getLoweredAt()).isEqualTo(end);
        assertThat(hands.list(1)).isEmpty();
    }

    @Test
    void syncOnRestore_sendsCurrentState() throws Exception {
        pc(1, 1, true);
        pc(2, 1, true);
        raise(1, null);
        raise(2, null);
        hands.syncOnRestore(s(2));
        JsonNode st = lastHandState(2);
        assertThat(st.get("raised").asBoolean()).isTrue();
        assertThat(st.get("position").asInt()).isEqualTo(2);
        assertThat(st.get("reason").asText()).isEqualTo("SYNC");
        pc(3, 1, true);
        hands.syncOnRestore(s(3));
        assertThat(lastHandState(3).get("raised").asBoolean()).isFalse();
        assertThat(lastHandState(3).get("reason").asText()).isEqualTo("SYNC");
    }

    @Test
    void handRaise_tiedToOpenSession() throws Exception {
        pc(1, 1, true);
        when(sessions.findFirstByRoomIdAndEndedAtIsNull(1)).thenReturn(Optional.of(session(40, 1, T0)));
        raise(1, null);
        assertThat(handTable.get(0).getSessionId()).isEqualTo(40);
    }

    // ================================================================== tin nhắn

    @Test
    void sendMessage_multiTarget_persistsOneRowPerDispatchedComputer() {
        pc(1, 1, true);
        pc(2, 1, true);
        pc(3, 1, false);   // offline → không lưu
        pc(4, 2, true);
        when(sessions.findFirstByRoomIdAndEndedAtIsNull(1)).thenReturn(Optional.of(session(40, 1, T0)));
        CommandService cmd = commandService();
        CommandResult r = cmd.dispatch(new CommandRequest(List.of(1, 2, 3, 4), "SEND_MESSAGE", "Còn 5 phút", null, null, null, "WARNING"), teacher);
        assertThat(r.dispatched()).containsExactly(1, 2, 4);
        assertThat(msgTable).hasSize(3);
        assertThat(msgTable).extracting(ChatMessage::getMessageId).containsOnly(r.messageId());
        assertThat(msgTable).extracting(ChatMessage::getComputerId).containsExactlyInAnyOrder(1, 2, 4);
        assertThat(msgTable).allSatisfy(m -> {
            assertThat(m.getDirection()).isEqualTo("TEACHER");
            assertThat(m.getLevel()).isEqualTo("WARNING");
            assertThat(m.getSenderName()).isEqualTo("Giảng viên Thực hành");
            assertThat(m.getSenderUserId()).isEqualTo(7);
            assertThat(m.getBody()).isEqualTo("Còn 5 phút");
        });
        assertThat(msgTable).filteredOn(m -> m.getRoomId() == 1).extracting(ChatMessage::getSessionId).containsOnly(40);
        assertThat(msgTable).filteredOn(m -> m.getRoomId() == 2).extracting(ChatMessage::getSessionId).containsOnlyNulls();
        verify(publisher, times(2)).send(eq("/topic/rooms/1/messages"), eq(1), argThat(m -> "NEW".equals(((Map<?, ?>) m).get("event"))));
        verify(publisher).send(eq("/topic/rooms/2/messages"), eq(2), any());
    }

    @Test
    void sendMessage_singleComputer_replyTo_and_offline409() {
        Computer c = pc(1, 1, true);
        Computer off = pc(2, 1, false);
        CommandService cmd = commandService();
        String id = cmd.sendMessage(c, "Em thử build lại", null, "m-0a1b2c3d4e5f", teacher);
        assertThat(id).matches("m-[0-9a-f]{12}");
        assertThat(msgTable).hasSize(1);
        assertThat(msgTable.get(0).getReplyTo()).isEqualTo("m-0a1b2c3d4e5f");
        assertThat(msgTable.get(0).getLevel()).isEqualTo("INFO");
        assertThat(s(1).last(Opcode.SHOW_MESSAGE).json().get("messageId").asText()).isEqualTo(id);
        org.assertj.core.api.Assertions.assertThatThrownBy(() -> cmd.sendMessage(off, "x", null, null, teacher))
                .isInstanceOf(vn.edu.vku.labmaster.dto.ApiException.class)
                .satisfies(e -> assertThat(((vn.edu.vku.labmaster.dto.ApiException) e).status().value()).isEqualTo(409));
        // máy đang thi vẫn nhận tin
        c.setStatus(ComputerStatus.IN_EXAM);
        cmd.sendMessage(c, "Còn 5 phút", "URGENT", null, teacher);
        assertThat(msgTable).hasSize(2);
    }

    @Test
    void ack_setsReadAt_publishesRead_once() {
        Computer c1 = pc(1, 1, true);
        Computer c2 = pc(2, 1, true);
        messages.recordTeacher("m-0a1b2c3d4e5f", List.of(c1, c2), 7, "GV", "INFO", "Xin chào", null);
        messages.onAck(1, "m-0a1b2c3d4e5f");
        assertThat(msgTable.get(0).getReadAt()).isNotNull();
        assertThat(msgTable.get(1).getReadAt()).isNull();     // máy 2 chưa bấm
        Long id = msgTable.get(0).getId();
        verify(publisher).send(eq("/topic/rooms/1/messages"), eq(1), argThat(m -> "READ".equals(((Map<?, ?>) m).get("event"))
                && Integer.valueOf(1).equals(((Map<?, ?>) m).get("computerId")) && List.of(id).equals(((Map<?, ?>) m).get("ids"))));
        LocalDateTime first = msgTable.get(0).getReadAt();
        messages.onAck(1, "m-0a1b2c3d4e5f");                  // lặp lại → không đổi
        assertThat(msgTable.get(0).getReadAt()).isEqualTo(first);
        verify(publisher, times(1)).send(anyString(), anyInt(), argThat(m -> "READ".equals(((Map<?, ?>) m).get("event"))));
        messages.onAck(3, "m-0a1b2c3d4e5f");                  // máy không nhận tin → không làm gì
        messages.onAck(1, "id có khoảng trắng");
        verify(publisher, times(1)).send(anyString(), anyInt(), argThat(m -> "READ".equals(((Map<?, ?>) m).get("event"))));
    }

    @Test
    void studentMessage_identity_inExam_empty_rateLimit() throws Exception {
        AtomicLong now = new AtomicLong(0);
        limiter.setClock(now::get);
        Computer c = pc(1, 1, true);
        when(sessions.findFirstByRoomIdAndEndedAtIsNull(1)).thenReturn(Optional.of(session(40, 1, T0)));
        ChatMessage m = messages.onStudentMessage(s(1), json("{\"text\":\"  Thầy ơi  \",\"replyTo\":\"m-0a1b2c3d4e5f\","
                + "\"studentCode\":\"2251220001\",\"studentName\":\"Nguyễn Văn An\"}"));
        assertThat(m).isNotNull();
        assertThat(m.getBody()).isEqualTo("Thầy ơi");
        assertThat(m.getDirection()).isEqualTo("STUDENT");
        assertThat(m.getSessionId()).isEqualTo(40);
        assertThat(m.getReplyTo()).isEqualTo("m-0a1b2c3d4e5f");
        assertThat(m.getStudentCode()).isEqualTo("2251220001");
        assertThat(m.getStudentName()).isEqualTo("Nguyễn Văn An");
        assertThat(messages.onStudentMessage(s(1), json("{\"text\":\"lần 2\"}"))).isNull();   // < 2 s
        now.set(5_000);
        assertThat(messages.onStudentMessage(s(1), json("{\"text\":\"   \"}"))).isNull();     // rỗng
        ChatMessage m2 = messages.onStudentMessage(s(1), json("{\"text\":\"lần 3\",\"replyTo\":\"có dấu cách\"}"));
        assertThat(m2.getReplyTo()).isNull();
        assertThat(m2.getStudentName()).isEqualTo("sv1");
        now.set(10_000);
        c.setStatus(ComputerStatus.IN_EXAM);
        assertThat(messages.onStudentMessage(s(1), json("{\"text\":\"đang thi\"}"))).isNull();
        assertThat(msgTable).hasSize(2);
        now.set(20_000);
        c.setStatus(ComputerStatus.ONLINE);
        ChatMessage longMsg = messages.onStudentMessage(s(1), json("{\"text\":\"" + "a".repeat(600) + "\"}"));
        assertThat(longMsg.getBody()).hasSize(500);
    }

    @Test
    void markRead_groupsByComputer() {
        ChatMessage a = new ChatMessage(1, 1, null, "STUDENT", "a", T0);
        ChatMessage b = new ChatMessage(1, 2, null, "STUDENT", "b", T0);
        ChatMessage c = new ChatMessage(1, 2, null, "STUDENT", "c", T0);
        for (ChatMessage m : List.of(a, b, c)) ReflectionTestUtils.setField(m, "id", nextId++);
        when(msgRepo.findByRoomIdAndDirectionAndAudienceAndReadAtIsNull(1, "STUDENT", "TEACHER")).thenReturn(List.of(a, b, c));
        when(msgRepo.findByRoomIdAndComputerIdAndDirectionAndAudienceAndReadAtIsNull(1, 9, "STUDENT", "TEACHER")).thenReturn(List.of());
        assertThat(messages.markRead(1, 9)).isZero();
        assertThat(messages.markRead(1, null)).isEqualTo(3);
        assertThat(List.of(a, b, c)).allSatisfy(m -> assertThat(m.getReadAt()).isNotNull());
        verify(publisher, times(2)).send(eq("/topic/rooms/1/messages"), eq(1), argThat(m -> "READ".equals(((Map<?, ?>) m).get("event"))));
    }

    @Test
    void v122_adminConversation_separateFromTeacher() throws Exception {
        Computer c = pc(1, 1, true);
        AuthUser admin = new AuthUser(7, "admin", "ROLE_ADMIN");
        CommandService cmd = commandService();
        // quản trị viên nhắn → hội thoại ADMIN, gói SHOW_MESSAGE có audience, sự kiện KHÔNG gắn header phòng (chỉ admin)
        cmd.sendMessage(c, "Máy em cần cập nhật", null, null, admin);
        assertThat(msgTable).hasSize(1);
        assertThat(msgTable.get(0).getAudience()).isEqualTo("ADMIN");
        assertThat(s(1).last(Opcode.SHOW_MESSAGE).json().get("audience").asText()).isEqualTo("ADMIN");
        verify(publisher).send(eq("/topic/rooms/1/messages"), isNull(), argThat(m -> "NEW".equals(((Map<?, ?>) m).get("event"))));
        // giảng viên nhắn → TEACHER, gói không có audience, sự kiện gắn header phòng
        cmd.sendMessage(c, "Chào em", null, null, teacher);
        assertThat(msgTable.get(1).getAudience()).isEqualTo("TEACHER");
        assertThat(s(1).last(Opcode.SHOW_MESSAGE).json().has("audience")).isFalse();
        verify(publisher).send(eq("/topic/rooms/1/messages"), eq(1), argThat(m -> "NEW".equals(((Map<?, ?>) m).get("event"))));
        // người dùng nhắn quản trị viên ("to":"ADMIN") / giảng viên (mặc định)
        ChatMessage toAdmin = messages.onStudentMessage(s(1), json("{\"text\":\"Em cần hỗ trợ máy\",\"to\":\"ADMIN\"}"));
        assertThat(toAdmin.getAudience()).isEqualTo("ADMIN");
        assertThat(MessageService.audienceOf("admin")).isEqualTo("ADMIN");
        assertThat(MessageService.audienceOf(null)).isEqualTo("TEACHER");
        assertThat(MessageService.audienceOf("STUDENT")).isEqualTo("TEACHER");
        // đánh dấu đã đọc theo hội thoại
        when(msgRepo.findByRoomIdAndDirectionAndAudienceAndReadAtIsNull(1, "STUDENT", "ADMIN")).thenReturn(List.of(toAdmin));
        assertThat(messages.markRead(1, null, "ADMIN")).isEqualTo(1);
        verify(publisher).send(eq("/topic/rooms/1/messages"), isNull(), argThat(m -> "READ".equals(((Map<?, ?>) m).get("event"))));
    }

    // ================================================================== báo cáo

    HandRaise hand(LocalDateTime raised, LocalDateTime lowered) {
        HandRaise h = new HandRaise(1, 1, 40, raised);
        if (lowered != null) h.lower(lowered, "TEACHER", 7);
        return h;
    }

    @Test
    void communication_math() {
        LocalDateTime from = T0, to = T0.plusHours(2);
        List<HandRaise> list = List.of(
                hand(T0.plusMinutes(10), T0.plusMinutes(11)),              // 60 s
                hand(T0.plusMinutes(20), T0.plusMinutes(22)),              // 120 s
                hand(T0.plusMinutes(30), null),                            // còn mở → không tính chờ
                hand(T0.minusMinutes(5), T0.plusMinutes(1)),               // giơ trước buổi → bỏ
                hand(T0.plusMinutes(110), T0.plusMinutes(130)));           // hạ sau mốc to → bỏ
        Communication c = MessageService.communication(12, 7, list, from, to);
        assertThat(c).isEqualTo(new Communication(12, 7, 5, 90));
        assertThat(MessageService.communication(0, 0, List.of(), from, to)).isEqualTo(new Communication(0, 0, 0, 0));
        assertThat(MessageService.communication(0, 0, List.of(hand(T0.plusSeconds(1), T0.plusSeconds(2)),
                hand(T0.plusSeconds(1), T0.plusSeconds(3))), from, to).avgHandWaitSeconds()).isEqualTo(2); // 1.5 → 2
    }

    @Test
    void communication_fromRepositories() {
        ClassSession cs = session(40, 1, T0);
        when(msgRepo.countTeacherMessages(40)).thenReturn(3L);
        when(msgRepo.countBySessionIdAndDirection(40, "STUDENT")).thenReturn(4L);
        when(handRepo.findBySessionId(40)).thenReturn(List.of(hand(T0.plusMinutes(1), T0.plusMinutes(3))));
        assertThat(messages.communication(cs, T0.plusHours(1))).isEqualTo(new Communication(3, 4, 1, 120));
    }

    // ================================================================== STOMP

    @Test
    void stomp_roomTopics_messagesAndHands() {
        assertThat(StompDestinations.parseSubscribe("/topic/rooms/1/messages"))
                .isEqualTo(new StompDestinations.Target(StompDestinations.Kind.ROOM, 1));
        assertThat(StompDestinations.parseSubscribe("/topic/rooms/12/hands"))
                .isEqualTo(new StompDestinations.Target(StompDestinations.Kind.ROOM, 12));
        assertThat(StompDestinations.parseSubscribe("/topic/rooms/*/messages")).isNull();
        assertThat(StompDestinations.parseSubscribe("/topic/rooms/1/hands/x")).isNull();
        assertThat(StompDestinations.parseSubscribe("/topic/rooms/1/message")).isNull();
        assertThat(StompDestinations.parseSubscribe("/topic/rooms/abc/hands")).isNull();
        assertThat(MessageService.topic(3)).isEqualTo("/topic/rooms/3/messages");
        assertThat(HandService.topic(3)).isEqualTo("/topic/rooms/3/hands");
    }

    @Test
    void opcodes_registered() {
        assertThat(Opcode.STUDENT_MESSAGE).isEqualTo(0x0037);
        assertThat(Opcode.HAND_RAISE).isEqualTo(0x0038);
        assertThat(Opcode.HAND_STATE).isEqualTo(0x0039);
        assertThat(Opcode.name(0x0039)).isEqualTo("HAND_STATE");
    }

    // ------------------------------------------------------------------ helpers

    CommandService commandService() {
        ComputerService computerService = mock(ComputerService.class);
        when(computerService.requireOnline(any())).thenAnswer(inv -> {
            Computer c = inv.getArgument(0);
            if (!registry.isOnline(c.getId())) {
                throw vn.edu.vku.labmaster.dto.ApiException.conflict("COMPUTER_OFFLINE", "offline");
            }
            return registry.get(c.getId());
        });
        CommandService cmd = new CommandService(computers, computerService, registry, new RoomLocks(), publisher,
                mock(AuditService.class), mock(PendingRequests.class), users, mock(ComputerRoomRepository.class),
                mock(WakeOnLanService.class), mock(RoomAccessService.class), mock(LockTimers.class), new PowerTracker(),
                new MessageReceipts(), mock(ComputerEventService.class));
        cmd.setV111(messages);
        return cmd;
    }
}
