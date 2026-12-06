package vn.edu.vku.labmaster.service;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.test.util.ReflectionTestUtils;
import vn.edu.vku.labmaster.dto.ApiException;
import vn.edu.vku.labmaster.dto.RosterDtos.*;
import vn.edu.vku.labmaster.dto.SessionDtos.SessionDto;
import vn.edu.vku.labmaster.entity.*;
import vn.edu.vku.labmaster.repository.*;
import vn.edu.vku.labmaster.security.AuthUser;
import vn.edu.vku.labmaster.tcp.Json;
import vn.edu.vku.labmaster.tcp.Opcode;
import vn.edu.vku.labmaster.tcp.RecordingSession;
import vn.edu.vku.labmaster.tcp.SessionRegistry;
import vn.edu.vku.labmaster.websocket.ComputerStatusPublisher;

import java.time.*;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/** v1.8 – danh sách lớp, mã phòng, phòng chờ: mã, nhập danh sách, STUDENT_JOIN/LEAVE, cho vào / từ chối, báo cáo. */
class RosterTest {

    static final LocalDateTime T0 = LocalDateTime.of(2026, 11, 22, 8, 0);
    static final BCryptPasswordEncoder ENC = new BCryptPasswordEncoder(4);

    // ------------------------------------------------------------------ mã

    @Test
    void codes_formatAndNormalize() {
        Random rnd = new Random(1);
        for (int i = 0; i < 500; i++) {
            String c = RosterCodes.random(6, rnd);
            assertThat(c).hasSize(6).matches("[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6}");
        }
        assertThat(RosterCodes.display("K7M2QX")).isEqualTo("K7M-2QX");
        assertThat(RosterCodes.display("ABCDEFGH")).isEqualTo("ABCD-EFGH");
        assertThat(RosterCodes.display(null)).isNull();
        assertThat(RosterCodes.normalize(" k7m-2qx ")).isEqualTo("K7M2QX");
        assertThat(RosterCodes.normalize("abcd - efgh")).isEqualTo("ABCDEFGH");
        assertThat(RosterCodes.studentCode(" sv.01_a-b ")).isEqualTo("SV.01_A-B");
        assertThat(RosterCodes.studentCode("x y")).isNull();
        assertThat(RosterCodes.studentCode("123456789012345678901")).isNull();
        assertThat(RosterCodes.validPin("1234")).isTrue();
        assertThat(RosterCodes.validPin("123456")).isTrue();
        assertThat(RosterCodes.validPin("123")).isFalse();
        assertThat(RosterCodes.validPin("12a4")).isFalse();
        assertThat(RosterCodes.ALPHABET).doesNotContain("0", "O", "1", "I", "L");
    }

    // ------------------------------------------------------------------ fixture trong bộ nhớ

    ClassSessionRepository sessionRepo = mock(ClassSessionRepository.class);
    StudentClassRepository classRepo = mock(StudentClassRepository.class);
    StudentRepository studentRepo = mock(StudentRepository.class);
    SessionParticipantRepository partRepo = mock(SessionParticipantRepository.class);
    ComputerRepository computerRepo = mock(ComputerRepository.class);
    UserRepository userRepo = mock(UserRepository.class);
    ComputerStatusPublisher publisher = mock(ComputerStatusPublisher.class);
    AuditService audit = mock(AuditService.class);
    SessionRegistry registry = new SessionRegistry();
    AtomicLong clockMs = new AtomicLong(1_000_000);
    PerKeyRateLimiter limiter = new PerKeyRateLimiter(5, 300_000, clockMs::get);
    ParticipantService svc = new ParticipantService(sessionRepo, classRepo, studentRepo, partRepo, computerRepo, userRepo,
            registry, new RoomLocks(), publisher, audit, ENC, limiter);

    final List<Student> students = new ArrayList<>();
    final List<SessionParticipant> parts = new ArrayList<>();
    final AtomicInteger ids = new AtomicInteger(100);
    StudentClass cls = new StudentClass("DACS4 – Nhóm 1", "ABCDEFGH", 2);
    ClassSession session = new ClassSession(1, "Thực hành Lab 302", 2, T0);
    RecordingSession pc1 = new RecordingSession(1, "00:00:00:00:00:01", 1, "PC01");
    RecordingSession pc2 = new RecordingSession(2, "00:00:00:00:00:02", 1, "PC02");

    @BeforeEach
    void setUp() {
        ReflectionTestUtils.setField(cls, "id", 3);
        ReflectionTestUtils.setField(session, "id", 12);
        session.setClassId(3);
        session.setRoomCode("K7M2QX");
        svc.setClock(Clock.fixed(T0.plusMinutes(5).atZone(ZoneId.systemDefault()).toInstant(), ZoneId.systemDefault()));
        registry.register(pc1);
        registry.register(pc2);

        when(sessionRepo.findFirstByRoomIdAndEndedAtIsNull(1)).thenAnswer(i -> session.isActive() ? Optional.of(session) : Optional.empty());
        when(sessionRepo.findById(12)).thenReturn(Optional.of(session));
        when(classRepo.findById(3)).thenReturn(Optional.of(cls));
        when(classRepo.findByActivationCode(anyString())).thenAnswer(i -> "ABCDEFGH".equals(i.getArgument(0)) ? Optional.of(cls) : Optional.empty());
        User teacher = new User();
        ReflectionTestUtils.setField(teacher, "id", 2);
        teacher.setUsername("teacher");
        teacher.setFullName("Giảng viên Thực hành");
        when(userRepo.findById(2)).thenReturn(Optional.of(teacher));
        when(userRepo.findAllById(any())).thenReturn(List.of(teacher));
        when(computerRepo.findAllById(any())).thenAnswer(i -> {
            List<Computer> out = new ArrayList<>();
            for (Object o : (Iterable<?>) i.getArgument(0)) {
                Computer c = new Computer();
                ReflectionTestUtils.setField(c, "id", o);
                c.setComputerName("PC0" + o);
                out.add(c);
            }
            return out;
        });

        when(studentRepo.findByStudentCode(anyString())).thenAnswer(i -> students.stream()
                .filter(s -> s.getStudentCode().equals(i.getArgument(0))).toList());
        when(studentRepo.findByClassIdAndStudentCode(anyInt(), anyString())).thenAnswer(i -> students.stream()
                .filter(s -> s.getClassId().equals(i.getArgument(0)) && s.getStudentCode().equals(i.getArgument(1))).findFirst());
        when(studentRepo.findByClassIdOrderByStudentCodeAsc(anyInt())).thenAnswer(i -> students.stream()
                .filter(s -> s.getClassId().equals(i.getArgument(0)))
                .sorted(Comparator.comparing(Student::getStudentCode)).toList());
        when(studentRepo.save(any())).thenAnswer(i -> i.getArgument(0));

        when(partRepo.findBySessionId(anyInt())).thenAnswer(i -> parts.stream().filter(p -> p.getSessionId().equals(i.getArgument(0))).toList());
        when(partRepo.findBySessionIdAndStudentCode(anyInt(), anyString())).thenAnswer(i -> parts.stream()
                .filter(p -> p.getSessionId().equals(i.getArgument(0)) && p.getStudentCode().equals(i.getArgument(1))).findFirst());
        when(partRepo.findBySessionIdAndComputerIdAndLeftAtIsNull(anyInt(), anyInt())).thenAnswer(i -> parts.stream()
                .filter(p -> p.getSessionId().equals(i.getArgument(0)) && Objects.equals(p.getComputerId(), i.getArgument(1))
                        && p.getLeftAt() == null).toList());
        when(partRepo.findBySessionIdAndLeftAtIsNull(anyInt())).thenAnswer(i -> parts.stream()
                .filter(p -> p.getSessionId().equals(i.getArgument(0)) && p.getLeftAt() == null).toList());
        when(partRepo.findById(anyInt())).thenAnswer(i -> parts.stream().filter(p -> p.getId().equals(i.getArgument(0))).findFirst());
        when(partRepo.save(any())).thenAnswer(i -> {
            SessionParticipant p = i.getArgument(0);
            if (p.getId() == null) {
                ReflectionTestUtils.setField(p, "id", ids.incrementAndGet());
                parts.add(p);
            }
            return p;
        });
        when(partRepo.saveAll(any())).thenAnswer(i -> i.getArgument(0));
    }

    Student student(int classId, String code, String name, String pin) {
        Student s = new Student(classId, code, name);
        ReflectionTestUtils.setField(s, "id", ids.incrementAndGet());
        if (pin != null) s.activate(ENC.encode(pin), T0.minusDays(1));
        students.add(s);
        return s;
    }

    static JsonNode json(String s) {
        try {
            return Json.MAPPER.readTree(s);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    JsonNode lastStatus(RecordingSession s) {
        RecordingSession.Sent sent = s.last(Opcode.STUDENT_STATUS);
        assertThat(sent).as("STUDENT_STATUS tới " + s.computerName()).isNotNull();
        return sent.json();
    }

    SessionParticipant part(String code) {
        return parts.stream().filter(p -> p.getStudentCode().equals(code)).findFirst().orElseThrow();
    }

    // ------------------------------------------------------------------ payload

    @Test
    void statusPayload_shape() {
        student(3, "2251220001", "Nguyễn Văn An", "482913");
        svc.onJoin(pc1, json("{\"mode\":\"PIN\",\"studentCode\":\" 2251220001 \",\"pin\":\"482913\"}"));
        JsonNode n = lastStatus(pc1);
        assertThat(n.fieldNames()).toIterable().containsExactly("state", "session", "student", "error", "retryAfterSeconds");
        assertThat(n.path("state").asText()).isEqualTo("ADMITTED");
        assertThat(n.path("session").path("id").asInt()).isEqualTo(12);
        assertThat(n.path("session").path("title").asText()).isEqualTo("Thực hành Lab 302");
        assertThat(n.path("session").path("className").asText()).isEqualTo("DACS4 – Nhóm 1");
        assertThat(n.path("session").path("teacher").asText()).isEqualTo("Giảng viên Thực hành");
        assertThat(n.path("student").path("code").asText()).isEqualTo("2251220001");
        assertThat(n.path("student").path("name").asText()).isEqualTo("Nguyễn Văn An");
        assertThat(n.get("error").isNull()).isTrue();
        assertThat(n.path("retryAfterSeconds").asInt()).isZero();

        // không có buổi: session null, student null, state NONE
        session.end(2, T0.plusHours(1));
        svc.sendStatus(pc2);
        JsonNode none = lastStatus(pc2);
        assertThat(none.path("state").asText()).isEqualTo("NONE");
        assertThat(none.get("session").isNull()).isTrue();
        assertThat(none.get("student").isNull()).isTrue();
    }

    // ------------------------------------------------------------------ PIN

    @Test
    void pin_inRoster_admittedImmediately() {
        student(3, "2251220001", "Nguyễn Văn An", "482913");
        svc.onJoin(pc1, json("{\"mode\":\"PIN\",\"studentCode\":\"2251220001\",\"pin\":\"482913\"}"));
        SessionParticipant p = part("2251220001");
        assertThat(p.getStatus()).isEqualTo("ADMITTED");
        assertThat(p.isInRoster()).isTrue();
        assertThat(p.isVerified()).isTrue();
        assertThat(p.getAdmittedAt()).isEqualTo(T0.plusMinutes(5));
        assertThat(p.getComputerId()).isEqualTo(1);
        verify(publisher).send(eq("/topic/rooms/1/participants"), eq(1), any());
    }

    @Test
    void pin_otherClassOnly_pendingVerified() {
        student(7, "SV9", "Trần Thị B", "1234");
        svc.onJoin(pc1, json("{\"mode\":\"PIN\",\"studentCode\":\"sv9\",\"pin\":\"1234\"}"));
        SessionParticipant p = part("SV9");
        assertThat(p.getStatus()).isEqualTo("PENDING");
        assertThat(p.isVerified()).isTrue();
        assertThat(p.isInRoster()).isFalse();
        assertThat(lastStatus(pc1).path("state").asText()).isEqualTo("PENDING");
    }

    @Test
    void pin_wrongOrNotActivated_errors() {
        student(3, "A1", "An", "1111");
        student(3, "B2", "Bình", null);
        svc.onJoin(pc1, json("{\"mode\":\"PIN\",\"studentCode\":\"A1\",\"pin\":\"2222\"}"));
        JsonNode n = lastStatus(pc1);
        assertThat(n.path("error").asText()).isEqualTo("Mã hoặc PIN không đúng");
        assertThat(n.path("state").asText()).isEqualTo("NONE");
        assertThat(n.path("session").path("id").asInt()).isEqualTo(12);

        svc.onJoin(pc1, json("{\"mode\":\"PIN\",\"studentCode\":\"B2\",\"pin\":\"2222\"}"));
        assertThat(lastStatus(pc1).path("error").asText()).isEqualTo("Tài khoản chưa kích hoạt – chọn Kích hoạt lần đầu");
        assertThat(parts).isEmpty();
    }

    // ------------------------------------------------------------------ ACTIVATE

    @Test
    void activate_setsPinThenJoins() {
        Student s = student(3, "2251220001", "Nguyễn Văn An", null);
        svc.onJoin(pc1, json("{\"mode\":\"ACTIVATE\",\"studentCode\":\"2251220001\",\"activationCode\":\"abcd-efgh\",\"pin\":\"482913\"}"));
        assertThat(s.isActivated()).isTrue();
        assertThat(ENC.matches("482913", s.getPinHash())).isTrue();
        assertThat(s.getPinHash()).doesNotContain("482913");
        verify(audit).log(isNull(), eq(1), eq("STUDENT_ACTIVATE"), eq("class=#3, 2251220001"));
        assertThat(part("2251220001").getStatus()).isEqualTo("ADMITTED");

        // lần 2 → đã kích hoạt
        svc.onJoin(pc1, json("{\"mode\":\"ACTIVATE\",\"studentCode\":\"2251220001\",\"activationCode\":\"ABCDEFGH\",\"pin\":\"111111\"}"));
        assertThat(lastStatus(pc1).path("error").asText()).startsWith("Tài khoản đã kích hoạt – quên PIN thì nhờ ");
        assertThat(ENC.matches("482913", s.getPinHash())).isTrue();
    }

    @Test
    void activate_withoutSession_onlySetsPin() {
        session.end(2, T0.plusMinutes(1));
        Student s = student(3, "A1", "An", null);
        svc.onJoin(pc1, json("{\"mode\":\"ACTIVATE\",\"studentCode\":\"A1\",\"activationCode\":\"ABCDEFGH\",\"pin\":\"4829\"}"));
        assertThat(s.isActivated()).isTrue();
        JsonNode n = lastStatus(pc1);
        assertThat(n.get("error").isNull()).isTrue();
        assertThat(n.get("session").isNull()).isTrue();
        assertThat(n.path("state").asText()).isEqualTo("NONE");
        assertThat(parts).isEmpty();
    }

    @Test
    void activate_wrongCode_error() {
        student(3, "A1", "An", null);
        svc.onJoin(pc1, json("{\"mode\":\"ACTIVATE\",\"studentCode\":\"A1\",\"activationCode\":\"ZZZZ-ZZZZ\",\"pin\":\"4829\"}"));
        assertThat(lastStatus(pc1).path("error").asText()).isEqualTo("Mã hoặc mã kích hoạt không đúng");
    }

    // ------------------------------------------------------------------ CODE

    @Test
    void code_alwaysPending_inRosterForReference() {
        student(3, "A1", "An", "1111");
        svc.onJoin(pc1, json("{\"mode\":\"CODE\",\"roomCode\":\"k7m-2qx\",\"studentCode\":\"A1\",\"fullName\":\"Nguyễn  An\"}"));
        SessionParticipant p = part("A1");
        assertThat(p.getStatus()).isEqualTo("PENDING");
        assertThat(p.isVerified()).isFalse();
        assertThat(p.isInRoster()).isTrue();
        assertThat(p.getFullName()).isEqualTo("Nguyễn An");

        svc.onJoin(pc2, json("{\"mode\":\"CODE\",\"roomCode\":\"K7M2QX\",\"studentCode\":\"G1\",\"fullName\":\"Khách\"}"));
        assertThat(part("G1").isInRoster()).isFalse();
        assertThat(part("G1").getStatus()).isEqualTo("PENDING");

        svc.onJoin(pc2, json("{\"mode\":\"CODE\",\"roomCode\":\"AAAAAA\",\"studentCode\":\"G2\",\"fullName\":\"Khách 2\"}"));
        assertThat(lastStatus(pc2).path("error").asText()).isEqualTo("Mã phòng không đúng");
        assertThat(lastStatus(pc2).path("state").asText()).isEqualTo("PENDING"); // trạng thái đang có của máy (G1)
    }

    // ------------------------------------------------------------------ chống dò

    @Test
    void rateLimit_fiveFailuresPerComputer() {
        student(3, "A1", "An", "1111");
        for (int i = 0; i < 4; i++) {
            svc.onJoin(pc1, json("{\"mode\":\"PIN\",\"studentCode\":\"A1\",\"pin\":\"9999\"}"));
            assertThat(lastStatus(pc1).path("retryAfterSeconds").asInt()).isZero();
        }
        svc.onJoin(pc1, json("{\"mode\":\"CODE\",\"roomCode\":\"BAD222\",\"studentCode\":\"X\",\"fullName\":\"Xx\"}"));
        assertThat(lastStatus(pc1).path("retryAfterSeconds").asInt()).isEqualTo(300);
        // đúng PIN vẫn bị chặn
        svc.onJoin(pc1, json("{\"mode\":\"PIN\",\"studentCode\":\"A1\",\"pin\":\"1111\"}"));
        JsonNode n = lastStatus(pc1);
        assertThat(n.path("error").asText()).startsWith("Nhập sai quá nhiều lần");
        assertThat(n.path("retryAfterSeconds").asInt()).isEqualTo(300);
        assertThat(parts).isEmpty();
        // máy khác không bị ảnh hưởng
        svc.onJoin(pc2, json("{\"mode\":\"PIN\",\"studentCode\":\"A1\",\"pin\":\"1111\"}"));
        assertThat(part("A1").getComputerId()).isEqualTo(2);
        // hết 5 phút → máy 1 thử lại được
        clockMs.addAndGet(300_000);
        svc.onJoin(pc1, json("{\"mode\":\"PIN\",\"studentCode\":\"A1\",\"pin\":\"1111\"}"));
        assertThat(lastStatus(pc1).path("state").asText()).isEqualTo("ADMITTED");
    }

    // ------------------------------------------------------------------ 1 người 1 máy, 1 máy 1 người

    @Test
    void onePersonPerMachine_andMoveBetweenMachines() {
        student(3, "A1", "An", "1111");
        student(3, "B2", "Bình", "2222");
        svc.onJoin(pc1, json("{\"mode\":\"PIN\",\"studentCode\":\"A1\",\"pin\":\"1111\"}"));
        // A1 sang máy 2 → máy 1 nhận NONE, dòng chuyển máy
        svc.onJoin(pc2, json("{\"mode\":\"PIN\",\"studentCode\":\"A1\",\"pin\":\"1111\"}"));
        assertThat(parts).hasSize(1);
        assertThat(part("A1").getComputerId()).isEqualTo(2);
        assertThat(lastStatus(pc1).path("state").asText()).isEqualTo("NONE");
        assertThat(lastStatus(pc2).path("state").asText()).isEqualTo("ADMITTED");
        // B2 vào trên máy 2 → A1 rời máy
        svc.onJoin(pc2, json("{\"mode\":\"PIN\",\"studentCode\":\"B2\",\"pin\":\"2222\"}"));
        assertThat(part("A1").getLeftAt()).isNotNull();
        assertThat(part("B2").getLeftAt()).isNull();
        assertThat(lastStatus(pc2).path("student").path("code").asText()).isEqualTo("B2");
        // A1 gửi lại → vẫn ADMITTED (không quay lại PENDING), left_at xóa
        svc.onJoin(pc1, json("{\"mode\":\"CODE\",\"roomCode\":\"K7M2QX\",\"studentCode\":\"A1\",\"fullName\":\"An\"}"));
        assertThat(part("A1").getStatus()).isEqualTo("ADMITTED");
        assertThat(part("A1").getLeftAt()).isNull();
    }

    @Test
    void leave_setsLeftAtAndRepliesNone() {
        student(3, "A1", "An", "1111");
        svc.onJoin(pc1, json("{\"mode\":\"PIN\",\"studentCode\":\"A1\",\"pin\":\"1111\"}"));
        svc.onLeave(pc1);
        assertThat(part("A1").getLeftAt()).isEqualTo(T0.plusMinutes(5));
        JsonNode n = lastStatus(pc1);
        assertThat(n.path("state").asText()).isEqualTo("NONE");
        assertThat(n.path("session").path("id").asInt()).isEqualTo(12);
    }

    // ------------------------------------------------------------------ cho vào / từ chối

    @Test
    void admitReject_stateRules() {
        svc.onJoin(pc1, json("{\"mode\":\"CODE\",\"roomCode\":\"K7M2QX\",\"studentCode\":\"G1\",\"fullName\":\"Khách\"}"));
        Integer pid = part("G1").getId();

        List<ParticipantDto> l = svc.admit(12, pid, 2);
        assertThat(l.get(0).status()).isEqualTo("ADMITTED");
        assertThat(l.get(0).decidedBy()).isEqualTo("teacher");
        assertThat(l.get(0).computerName()).isEqualTo("PC01");
        assertThat(lastStatus(pc1).path("state").asText()).isEqualTo("ADMITTED");
        verify(audit).log(2, 1, "PARTICIPANT_ADMIT", "session=#12, G1 Khách");
        assertThatThrownBy(() -> svc.admit(12, pid, 2)).isInstanceOf(ApiException.class)
                .satisfies(e -> assertThat(((ApiException) e).status().value()).isEqualTo(409));

        svc.reject(12, pid, 2);
        assertThat(lastStatus(pc1).path("state").asText()).isEqualTo("REJECTED");
        assertThatThrownBy(() -> svc.reject(12, pid, 2)).isInstanceOf(ApiException.class);

        // bị từ chối xin lại → PENDING
        svc.onJoin(pc1, json("{\"mode\":\"CODE\",\"roomCode\":\"K7M2QX\",\"studentCode\":\"G1\",\"fullName\":\"Khách\"}"));
        assertThat(part("G1").getStatus()).isEqualTo("PENDING");
        // REJECTED → admit được
        svc.reject(12, pid, 2);
        svc.admit(12, pid, 2);
        assertThat(part("G1").getStatus()).isEqualTo("ADMITTED");

        assertThatThrownBy(() -> svc.admit(12, 9999, 2)).isInstanceOf(ApiException.class)
                .satisfies(e -> assertThat(((ApiException) e).status().value()).isEqualTo(404));
        session.end(2, T0.plusHours(1));
        assertThatThrownBy(() -> svc.reject(12, pid, 2)).isInstanceOf(ApiException.class)
                .satisfies(e -> assertThat(((ApiException) e).status().value()).isEqualTo(409));
    }

    @Test
    void list_pendingFirstThenJoinTime() {
        student(3, "A1", "An", "1111");
        svc.onJoin(pc1, json("{\"mode\":\"PIN\",\"studentCode\":\"A1\",\"pin\":\"1111\"}"));
        svc.onJoin(pc2, json("{\"mode\":\"CODE\",\"roomCode\":\"K7M2QX\",\"studentCode\":\"G1\",\"fullName\":\"Khách\"}"));
        assertThat(svc.list(12)).extracting(ParticipantDto::studentCode).containsExactly("G1", "A1");
        assertThat(svc.counts(12)).containsExactly(1, 1);
    }

    @Test
    void sessionEnded_leftAtAndSessionNullToRoom() {
        student(3, "A1", "An", "1111");
        svc.onJoin(pc1, json("{\"mode\":\"PIN\",\"studentCode\":\"A1\",\"pin\":\"1111\"}"));
        LocalDateTime end = T0.plusHours(1);
        session.end(2, end);
        svc.onSessionEnded(session, end);
        assertThat(part("A1").getLeftAt()).isEqualTo(end);
        assertThat(lastStatus(pc1).get("session").isNull()).isTrue();
        assertThat(lastStatus(pc2).get("session").isNull()).isTrue();
        verify(publisher).send(eq("/topic/rooms/1/participants"), eq(1),
                argThat(o -> o instanceof Map<?, ?> m && ((List<?>) m.get("participants")).isEmpty() && m.get("sessionId").equals(12)));
    }

    // ------------------------------------------------------------------ báo cáo

    @Test
    void report_rosterStatuses() {
        student(3, "A1", "An", "1111");
        student(3, "B2", "Bình", "2222");
        student(3, "C3", "Chi", null);
        student(3, "D4", "Dũng", "4444");
        svc.onJoin(pc1, json("{\"mode\":\"PIN\",\"studentCode\":\"A1\",\"pin\":\"1111\"}")); // 08:05 → PRESENT
        svc.setClock(Clock.fixed(T0.plusMinutes(20).atZone(ZoneId.systemDefault()).toInstant(), ZoneId.systemDefault()));
        svc.onJoin(pc2, json("{\"mode\":\"PIN\",\"studentCode\":\"B2\",\"pin\":\"2222\"}")); // 08:20 → LATE
        RecordingSession pc3 = new RecordingSession(3, "00:00:00:00:00:03", 1, "PC03");
        RecordingSession pc4 = new RecordingSession(4, "00:00:00:00:00:04", 1, "PC04");
        RecordingSession pc5 = new RecordingSession(5, "00:00:00:00:00:05", 1, "PC05");
        svc.onJoin(pc3, json("{\"mode\":\"CODE\",\"roomCode\":\"K7M2QX\",\"studentCode\":\"G1\",\"fullName\":\"Khách Một\"}"));
        svc.admit(12, part("G1").getId(), 2);                                                    // khách được vào
        svc.onJoin(pc4, json("{\"mode\":\"CODE\",\"roomCode\":\"K7M2QX\",\"studentCode\":\"G2\",\"fullName\":\"Khách Hai\"}"));
        svc.onJoin(pc5, json("{\"mode\":\"CODE\",\"roomCode\":\"K7M2QX\",\"studentCode\":\"D4\",\"fullName\":\"Dũng\"}"));
        svc.reject(12, part("D4").getId(), 2);

        Roster r = svc.roster(session);
        assertThat(r.summary()).isEqualTo(new RosterSummary(4, 2, 1, 1, 1, 1, 1, 0));
        Map<String, RosterRow> byCode = new HashMap<>();
        r.rows().forEach(x -> byCode.put(x.studentCode(), x));
        assertThat(r.rows()).extracting(RosterRow::studentCode).containsExactly("A1", "B2", "C3", "D4", "G1", "G2");
        assertThat(byCode.get("A1").status()).isEqualTo("PRESENT");
        assertThat(byCode.get("A1").computerName()).isEqualTo("PC01");
        assertThat(byCode.get("B2").status()).isEqualTo("LATE");
        assertThat(byCode.get("C3").status()).isEqualTo("ABSENT");
        assertThat(byCode.get("C3").verified()).isFalse();
        assertThat(byCode.get("D4").status()).isEqualTo("REJECTED");
        assertThat(byCode.get("G1").inRoster()).isFalse();
        assertThat(byCode.get("G1").status()).isEqualTo("LATE");
        assertThat(byCode.get("G2").status()).isEqualTo("PENDING");
    }

    @Test
    void report_rosterNullWithoutClassAndParticipants() {
        session.setClassId(null);
        assertThat(svc.roster(session)).isNull();
        svc.onJoin(pc1, json("{\"mode\":\"CODE\",\"roomCode\":\"K7M2QX\",\"studentCode\":\"G1\",\"fullName\":\"Khách\"}"));
        Roster r = svc.roster(session);
        assertThat(r.summary().total()).isZero();
        assertThat(r.summary().pending()).isEqualTo(1);
    }

    @Test
    void report_rosterAppliesStudentOverrides_v113() {
        student(3, "A1", "An", "1111");
        student(3, "C3", "Chi", null);
        student(3, "D4", "Dũng", "4444");
        svc.onJoin(pc1, json("{\"mode\":\"PIN\",\"studentCode\":\"A1\",\"pin\":\"1111\"}")); // PRESENT tự động
        RecordingSession pc5 = new RecordingSession(5, "00:00:00:00:00:05", 1, "PC05");
        svc.onJoin(pc5, json("{\"mode\":\"CODE\",\"roomCode\":\"K7M2QX\",\"studentCode\":\"D4\",\"fullName\":\"Dũng\"}"));
        svc.reject(12, part("D4").getId(), 2);
        StudentAttendanceOverrideRepository ovRepo = mock(StudentAttendanceOverrideRepository.class);
        StudentAttendanceOverride a1 = new StudentAttendanceOverride(12, "A1");
        a1.setStatus("LATE");
        StudentAttendanceOverride c3 = new StudentAttendanceOverride(12, "C3");
        c3.setStatus("EXCUSED");
        c3.setNote("Ốm");
        when(ovRepo.findBySessionId(12)).thenReturn(List.of(a1, c3));
        svc.setV113(ovRepo);

        Roster r = svc.roster(session);
        Map<String, RosterRow> byCode = new HashMap<>();
        r.rows().forEach(x -> byCode.put(x.studentCode(), x));
        assertThat(byCode.get("A1").status()).isEqualTo("LATE");
        assertThat(byCode.get("A1").autoStatus()).isEqualTo("PRESENT");
        assertThat(byCode.get("A1").overridden()).isTrue();
        assertThat(byCode.get("C3").status()).isEqualTo("EXCUSED");
        assertThat(byCode.get("C3").note()).isEqualTo("Ốm");
        assertThat(byCode.get("D4").status()).isEqualTo("REJECTED");
        assertThat(byCode.get("D4").overridden()).isFalse();
        // total, present, late, absent, guests, pending, rejected, excused
        assertThat(r.summary()).isEqualTo(new RosterSummary(3, 1, 1, 0, 0, 0, 1, 1));
    }

    // ------------------------------------------------------------------ máy chuyển phòng

    @Test
    void computerLeavingRoom_participantLeaves() {
        student(3, "A1", "An", "1111");
        svc.onJoin(pc1, json("{\"mode\":\"PIN\",\"studentCode\":\"A1\",\"pin\":\"1111\"}"));
        svc.onComputerLeavingRoom(1, 1);
        assertThat(part("A1").getLeftAt()).isNotNull();
    }

    // ------------------------------------------------------------------ nhập danh sách lớp

    @Test
    void import_validationDuplicatesAndReplace() {
        StudentClassRepository classes = mock(StudentClassRepository.class);
        when(classes.findById(3)).thenReturn(Optional.of(cls));
        StudentClassService cs = new StudentClassService(classes, studentRepo, userRepo, audit);
        Student keep = student(3, "A1", "An cũ", "1111");
        student(3, "Z9", "Sẽ bị xóa", null);
        List<Student> saved = new ArrayList<>();
        List<Student> deleted = new ArrayList<>();
        when(studentRepo.saveAll(any())).thenAnswer(i -> {
            ((Iterable<Student>) i.getArgument(0)).forEach(saved::add);
            return i.getArgument(0);
        });
        doAnswer(i -> {
            ((Iterable<Student>) i.getArgument(0)).forEach(deleted::add);
            return null;
        }).when(studentRepo).deleteAll(any());
        AuthUser admin = new AuthUser(1, "admin", "ROLE_ADMIN");

        ImportResult r = cs.importStudents(3, new ImportRequest(List.of(
                new ImportRow("a1", "An Mới"),          // đã có → cập nhật họ tên, giữ PIN
                new ImportRow("B2", "Bình"),            // mới
                new ImportRow("x y", "Sai mã"),         // sai mã
                new ImportRow("b2", "Bình lặp"),        // lặp trong file
                new ImportRow("C3", "  "),              // thiếu họ tên
                new ImportRow("C4", "Chi")), true), admin);
        assertThat(r.added()).isEqualTo(2);
        assertThat(r.updated()).isEqualTo(1);
        assertThat(r.removed()).isEqualTo(1);
        assertThat(r.skipped()).extracting(SkippedRow::row).containsExactly(3, 4, 5);
        assertThat(r.skipped().get(0).studentCode()).isEqualTo("x y");
        assertThat(keep.getFullName()).isEqualTo("An Mới");
        assertThat(keep.isActivated()).isTrue();
        assertThat(saved).extracting(Student::getStudentCode).containsExactlyInAnyOrder("A1", "B2", "C4");
        assertThat(deleted).extracting(Student::getStudentCode).containsExactly("Z9");
        verify(audit).log(1, null, "CLASS_IMPORT", "class=#3, added=2, updated=1, removed=1, skipped=3");

        // replace=false không xóa; quá 1000 dòng → 400
        ImportResult r2 = cs.importStudents(3, new ImportRequest(List.of(new ImportRow("Q1", "Quân")), false), admin);
        assertThat(r2.removed()).isZero();
        List<ImportRow> tooMany = new ArrayList<>();
        for (int i = 0; i < 1001; i++) tooMany.add(new ImportRow("S" + i, "N"));
        assertThatThrownBy(() -> cs.importStudents(3, new ImportRequest(tooMany, false), admin)).isInstanceOf(ApiException.class);
    }

    @Test
    void classAccess_teacherOnlyOwn() {
        StudentClassRepository classes = mock(StudentClassRepository.class);
        when(classes.findById(3)).thenReturn(Optional.of(cls)); // owner 2
        StudentClassService cs = new StudentClassService(classes, studentRepo, userRepo, audit);
        assertThat(cs.require(new AuthUser(2, "teacher", "ROLE_TEACHER"), 3)).isSameAs(cls);
        assertThat(cs.require(new AuthUser(1, "admin", "ROLE_ADMIN"), 3)).isSameAs(cls);
        assertThatThrownBy(() -> cs.require(new AuthUser(5, "other", "ROLE_TEACHER"), 3)).isInstanceOf(ApiException.class)
                .satisfies(e -> assertThat(((ApiException) e).status().value()).isEqualTo(404));
        assertThatThrownBy(() -> cs.require(new AuthUser(1, "admin", "ROLE_ADMIN"), 99)).isInstanceOf(ApiException.class);
    }

    // ------------------------------------------------------------------ buổi học: mã phòng

    @Test
    void sessionStart_generatesRoomCode_endClearsIt() {
        ComputerRoomRepository rooms = mock(ComputerRoomRepository.class);
        when(rooms.findById(1)).thenReturn(Optional.of(new ComputerRoom()));
        ClassSessionRepository sr = mock(ClassSessionRepository.class);
        ClassSessionService css = new ClassSessionService(sr, mock(AttendanceRecordRepository.class), computerRepo, rooms,
                userRepo, registry, new RoomLocks(), publisher, audit, mock(ResourceAlertRepository.class),
                mock(ExamViolationRepository.class), mock(ExamRepository.class), mock(AppBlockEventRepository.class),
                mock(AuditLogRepository.class), mock(AttendanceOverrideRepository.class));
        css.setV18(svc);
        ClassSession[] holder = new ClassSession[1];
        when(sr.findFirstByRoomIdAndEndedAtIsNull(1)).thenReturn(Optional.empty());
        when(sr.existsByRoomCode(anyString())).thenReturn(true, false); // lần đầu trùng → sinh lại
        when(sr.saveAndFlush(any())).thenAnswer(i -> {
            ClassSession s = i.getArgument(0);
            ReflectionTestUtils.setField(s, "id", 50);
            holder[0] = s;
            return s;
        });
        when(sr.findById(50)).thenAnswer(i -> Optional.ofNullable(holder[0]));
        when(sr.markEnded(eq(50), any(), any())).thenAnswer(i -> {
            holder[0].end(i.getArgument(1), i.getArgument(2));
            return 1;
        });
        when(sr.clearRoomCode(50)).thenAnswer(i -> {
            holder[0].setRoomCode(null);
            return 1;
        });
        student(3, "A1", "An", null);

        SessionDto d = css.start(1, "Lab", 3, 2, null);
        verify(sr, times(2)).existsByRoomCode(anyString());
        assertThat(holder[0].getRoomCode()).matches("[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6}");
        assertThat(d.roomCode()).isEqualTo(RosterCodes.display(holder[0].getRoomCode())).matches("[A-Z0-9]{3}-[A-Z0-9]{3}");
        assertThat(d.classId()).isEqualTo(3);
        assertThat(d.className()).isEqualTo("DACS4 – Nhóm 1");
        when(studentRepo.countByClassId(3)).thenReturn(1L);
        // máy online của phòng nhận STUDENT_STATUS (NONE + session mới)
        JsonNode n = lastStatus(pc1);
        assertThat(n.path("state").asText()).isEqualTo("NONE");
        assertThat(n.path("session").path("id").asInt()).isEqualTo(50);

        SessionDto ended = css.end(50, 2, null);
        assertThat(ended.roomCode()).isNull();
        assertThat(holder[0].getRoomCode()).isNull();
        assertThat(lastStatus(pc2).get("session").isNull()).isTrue();
    }
}
