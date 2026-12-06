package vn.edu.vku.labmaster.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;
import vn.edu.vku.labmaster.dto.ApiException;
import vn.edu.vku.labmaster.dto.AppPolicyDtos.ExceptionItem;
import vn.edu.vku.labmaster.dto.AppPolicyDtos.ExceptionsRequest;
import vn.edu.vku.labmaster.dto.AppPolicyDtos.PolicyRequest;
import vn.edu.vku.labmaster.dto.ClassReportDtos.*;
import vn.edu.vku.labmaster.entity.*;
import vn.edu.vku.labmaster.repository.*;
import vn.edu.vku.labmaster.security.AuthUser;
import vn.edu.vku.labmaster.tcp.Opcode;
import vn.edu.vku.labmaster.tcp.RecordingSession;
import vn.edu.vku.labmaster.tcp.SessionRegistry;
import vn.edu.vku.labmaster.websocket.ComputerStatusPublisher;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.*;
import java.util.concurrent.atomic.AtomicLong;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/**
 * v1.13 – hồ sơ chuyên cần, thống kê lớp, thời gian dùng ứng dụng, ngoại lệ ứng dụng (docs/03 Mục 18). Không DB thật.
 */
class V113ReportsTest {

    static final LocalDateTime T0 = LocalDateTime.of(2026, 11, 30, 8, 0);

    static SessionParticipant part(int sessionId, String code, String status, LocalDateTime admittedAt) {
        SessionParticipant p = new SessionParticipant(sessionId, code, "Tên " + code, status, admittedAt == null ? T0 : admittedAt);
        p.setAdmittedAt(admittedAt);
        return p;
    }

    static StudentAttendanceOverride ov(int sessionId, String code, String status, String note) {
        StudentAttendanceOverride o = new StudentAttendanceOverride(sessionId, code);
        o.setStatus(status);
        o.setNote(note);
        return o;
    }

    // ================================================================== RosterAttendanceCalculator

    @Test
    void calculator_autoStatus_lateAfter15Minutes_pendingRejectedAreAbsent() {
        assertThat(RosterAttendanceCalculator.autoStatus(null, T0)).isEqualTo("ABSENT");
        assertThat(RosterAttendanceCalculator.autoStatus(part(1, "A", "ADMITTED", T0.plusMinutes(15)), T0)).isEqualTo("PRESENT");
        assertThat(RosterAttendanceCalculator.autoStatus(part(1, "A", "ADMITTED", T0.plusMinutes(16)), T0)).isEqualTo("LATE");
        // 14.5 giữ PENDING / REJECTED; hồ sơ chuyên cần (18.x) coi là ABSENT
        assertThat(RosterAttendanceCalculator.reportCell(part(1, "A", "PENDING", null), T0, null).status()).isEqualTo("PENDING");
        assertThat(RosterAttendanceCalculator.cell(part(1, "A", "PENDING", null), T0, null).status()).isEqualTo("ABSENT");
        assertThat(RosterAttendanceCalculator.cell(part(1, "A", "REJECTED", null), T0, null).status()).isEqualTo("ABSENT");
    }

    @Test
    void calculator_overrideWins_keepsAutoStatusAndNote() {
        var c = RosterAttendanceCalculator.cell(null, T0, ov(1, "A", "EXCUSED", "Ốm"));
        assertThat(c.status()).isEqualTo("EXCUSED");
        assertThat(c.autoStatus()).isEqualTo("ABSENT");
        assertThat(c.overridden()).isTrue();
        assertThat(c.note()).isEqualTo("Ốm");
        var r = RosterAttendanceCalculator.reportCell(part(1, "A", "REJECTED", null), T0, ov(1, "A", "PRESENT", null));
        assertThat(r.status()).isEqualTo("PRESENT");
        assertThat(r.autoStatus()).isEqualTo("REJECTED");
    }

    @Test
    void calculator_rateAndAtRisk() {
        // ví dụ docs/03 18.1: 5 có mặt, 1 trễ, 1 vắng, 1 có phép → (5+1)/(8-1) = 0.857 → 0.86
        var st = RosterAttendanceCalculator.stats(List.of("PRESENT", "PRESENT", "PRESENT", "PRESENT", "PRESENT", "LATE", "ABSENT", "EXCUSED"));
        assertThat(st.sessions()).isEqualTo(8);
        assertThat(st.present()).isEqualTo(5);
        assertThat(st.late()).isEqualTo(1);
        assertThat(st.absent()).isEqualTo(1);
        assertThat(st.excused()).isEqualTo(1);
        assertThat(st.rate()).isEqualTo(0.86);
        assertThat(st.atRisk()).isFalse();
        // không có buổi → null; toàn có phép → null
        assertThat(RosterAttendanceCalculator.stats(List.of()).rate()).isNull();
        assertThat(RosterAttendanceCalculator.stats(List.of("EXCUSED", "EXCUSED", "EXCUSED")).rate()).isNull();
        // PENDING / REJECTED tính là vắng
        assertThat(RosterAttendanceCalculator.stats(List.of("PENDING", "REJECTED")).absent()).isEqualTo(2);
        // < 3 buổi: không cần chú ý dù vắng hết
        assertThat(RosterAttendanceCalculator.stats(List.of("ABSENT", "ABSENT")).atRisk()).isFalse();
        // ≥ 3 buổi và vắng ≥ 3
        assertThat(RosterAttendanceCalculator.stats(List.of("ABSENT", "ABSENT", "ABSENT", "PRESENT", "PRESENT",
                "PRESENT", "PRESENT", "PRESENT", "PRESENT", "PRESENT", "PRESENT", "PRESENT", "PRESENT", "PRESENT", "PRESENT")).atRisk()).isTrue();
        // tỉ lệ < 80 % (3/4 = 0.75), vắng chỉ 1
        assertThat(RosterAttendanceCalculator.stats(List.of("PRESENT", "PRESENT", "LATE", "ABSENT")).atRisk()).isTrue();
        // đúng 80 % → không
        assertThat(RosterAttendanceCalculator.stats(List.of("PRESENT", "PRESENT", "PRESENT", "PRESENT", "ABSENT")).atRisk()).isFalse();
    }

    // ================================================================== effectiveFor

    static final AppPolicyService.Normalized BL = new AppPolicyService.Normalized(AppPolicyMode.BLACKLIST,
            List.of("zalo.exe", "steam.exe", "discord.exe"), "Không chat");
    static final AppPolicyService.Normalized WL = new AppPolicyService.Normalized(AppPolicyMode.WHITELIST,
            List.of("code.exe"), null);

    @Test
    void effectiveFor_rules() {
        // không có ngoại lệ → chính sách phòng
        assertThat(AppPolicyService.effectiveFor(BL, (List<String>) null)).isEqualTo(BL);
        // phòng OFF → OFF dù có ngoại lệ
        var off = new AppPolicyService.Normalized(AppPolicyMode.OFF, List.of("zalo.exe"), null);
        assertThat(AppPolicyService.effectiveFor(off, List.of("photoshop.exe")).mode()).isEqualTo(AppPolicyMode.OFF);
        // máy miễn → OFF
        assertThat(AppPolicyService.effectiveFor(BL, List.of()).mode()).isEqualTo(AppPolicyMode.OFF);
        assertThat(AppPolicyService.effectiveFor(WL, List.of()).mode()).isEqualTo(AppPolicyMode.OFF);
        // BLACKLIST trừ extra
        var b = AppPolicyService.effectiveFor(BL, List.of("steam.exe", "notin.exe"));
        assertThat(b.mode()).isEqualTo(AppPolicyMode.BLACKLIST);
        assertThat(b.processes()).containsExactly("zalo.exe", "discord.exe");
        assertThat(b.message()).isEqualTo("Không chat");
        // WHITELIST cộng extra (không trùng)
        var w = AppPolicyService.effectiveFor(WL, List.of("photoshop.exe", "code.exe"));
        assertThat(w.mode()).isEqualTo(AppPolicyMode.WHITELIST);
        assertThat(w.processes()).containsExactly("code.exe", "photoshop.exe");
        // payload OFF luôn rỗng
        var eff = AppPolicyService.effectiveFor(BL, List.of());
        assertThat(AppPolicyService.payload(eff.mode(), eff.processes(), eff.message()).get("processes")).isEqualTo(List.of());
    }

    // ================================================================== kiểm tra ngoại lệ

    @Test
    void normalizeExceptions_validation() {
        Set<Integer> room = Set.of(12, 15);
        var ok = AppPolicyService.normalizeExceptions(new ExceptionsRequest(List.of(
                new ExceptionItem(12, List.of(), "  Máy giảng viên "),
                new ExceptionItem(15, List.of(" Photoshop ", "C:\\Apps\\photoshop.EXE", "GIMP"), " "))), room);
        assertThat(ok.get(0).extraProcesses()).isEmpty();
        assertThat(ok.get(0).note()).isEqualTo("Máy giảng viên");
        assertThat(ok.get(1).extraProcesses()).containsExactly("photoshop.exe", "gimp.exe");
        assertThat(ok.get(1).note()).isNull();
        // rỗng = xóa hết ngoại lệ
        assertThat(AppPolicyService.normalizeExceptions(new ExceptionsRequest(List.of()), room)).isEmpty();

        assertThatThrownBy(() -> AppPolicyService.normalizeExceptions(new ExceptionsRequest(List.of(
                new ExceptionItem(99, List.of(), null))), room)).isInstanceOf(ApiException.class).hasMessageContaining("#99");
        assertThatThrownBy(() -> AppPolicyService.normalizeExceptions(new ExceptionsRequest(List.of(
                new ExceptionItem(12, List.of(), null), new ExceptionItem(12, List.of(), null))), room))
                .isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> AppPolicyService.normalizeExceptions(null, room)).isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> AppPolicyService.normalizeExceptions(new ExceptionsRequest(List.of(
                new ExceptionItem(null, List.of(), null))), room)).isInstanceOf(ApiException.class);
        // > 100 máy
        Set<Integer> big = new HashSet<>();
        List<ExceptionItem> many = new ArrayList<>();
        for (int i = 1; i <= 101; i++) {
            big.add(i);
            many.add(new ExceptionItem(i, List.of(), null));
        }
        assertThatThrownBy(() -> AppPolicyService.normalizeExceptions(new ExceptionsRequest(many), big))
                .isInstanceOf(ApiException.class).hasMessageContaining("100");
        assertThat(AppPolicyService.normalizeExceptions(new ExceptionsRequest(many.subList(0, 100)), big)).hasSize(100);
        // > 50 ứng dụng / máy
        List<String> procs = IntStream.range(0, 51).mapToObj(i -> "app" + i).toList();
        assertThatThrownBy(() -> AppPolicyService.normalizeExceptions(new ExceptionsRequest(List.of(
                new ExceptionItem(12, procs, null))), room)).isInstanceOf(ApiException.class).hasMessageContaining("50");
        assertThat(AppPolicyService.normalizeExceptions(new ExceptionsRequest(List.of(
                new ExceptionItem(12, procs.subList(0, 50), null))), room).get(0).extraProcesses()).hasSize(50);
        // tên sai, ghi chú > 100
        assertThatThrownBy(() -> AppPolicyService.normalizeExceptions(new ExceptionsRequest(List.of(
                new ExceptionItem(12, List.of("bad*name"), null))), room)).isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> AppPolicyService.normalizeExceptions(new ExceptionsRequest(List.of(
                new ExceptionItem(12, List.of(), "x".repeat(101)))), room)).isInstanceOf(ApiException.class);
    }

    // ================================================================== AppPolicyService gửi chính sách hiệu lực

    AppPolicyRepository policyRepo = mock(AppPolicyRepository.class);
    AppPolicyExceptionRepository exRepo = mock(AppPolicyExceptionRepository.class);
    ComputerRepository computerRepo = mock(ComputerRepository.class);
    SessionRegistry registry = new SessionRegistry();
    AuditService audit = mock(AuditService.class);
    ComputerStatusPublisher publisher = mock(ComputerStatusPublisher.class);
    AppPolicyService policySvc = new AppPolicyService(policyRepo, mock(AppBlockEventRepository.class), computerRepo,
            mock(UserRepository.class), registry, new RoomLocks(), publisher, audit,
            new PerKeyRateLimiter(30, 60_000, new AtomicLong()::get));
    Map<Integer, AppPolicy> storedPolicies = new HashMap<>();
    List<AppPolicyException> storedEx = new ArrayList<>();
    RecordingSession pc12 = new RecordingSession(12, "00:00:00:00:00:12", 1, "PC12");
    RecordingSession pc15 = new RecordingSession(15, "00:00:00:00:00:15", 1, "PC15");
    RecordingSession pc16 = new RecordingSession(16, "00:00:00:00:00:16", 1, "PC16");

    static Computer computer(int id, int room, String name) {
        Computer c = new Computer();
        ReflectionTestUtils.setField(c, "id", id);
        c.setRoomId(room);
        c.setComputerName(name);
        return c;
    }

    @BeforeEach
    void setUpPolicy() {
        policySvc.setV113(exRepo);
        when(policyRepo.findById(anyInt())).thenAnswer(i -> Optional.ofNullable(storedPolicies.get((Integer) i.getArgument(0))));
        when(policyRepo.save(any())).thenAnswer(i -> {
            AppPolicy p = i.getArgument(0);
            storedPolicies.put(p.getRoomId(), p);
            return p;
        });
        when(exRepo.findByRoomId(anyInt())).thenAnswer(i -> storedEx.stream().filter(e -> e.getRoomId().equals(i.getArgument(0))).toList());
        when(exRepo.findByRoomIdAndComputerId(anyInt(), anyInt())).thenAnswer(i -> storedEx.stream()
                .filter(e -> e.getRoomId().equals(i.getArgument(0)) && e.getComputerId().equals(i.getArgument(1))).findFirst());
        when(exRepo.deleteByRoomId(anyInt())).thenAnswer(i -> {
            storedEx.removeIf(e -> e.getRoomId().equals(i.getArgument(0)));
            return 0;
        });
        when(exRepo.saveAll(any())).thenAnswer(i -> {
            for (Object o : (Iterable<?>) i.getArgument(0)) storedEx.add((AppPolicyException) o);
            return i.getArgument(0);
        });
        List<Computer> room1 = List.of(computer(12, 1, "PC12"), computer(15, 1, "PC15"), computer(16, 1, "PC16"));
        when(computerRepo.findByRoomIdOrderByComputerNameAsc(1)).thenReturn(room1);
        when(computerRepo.findAllById(any())).thenReturn(room1);
        registry.register(pc12);
        registry.register(pc15);
        registry.register(pc16);
    }

    @Test
    void policy_sentPerMachineEffective_onUpdateExceptionsAndRestore() {
        policySvc.update(1, new PolicyRequest("BLACKLIST", List.of("zalo", "photoshop"), null), 7, null);
        assertThat(pc15.last(Opcode.APP_POLICY).json().path("processes")).hasSize(2);

        var dto = policySvc.updateExceptions(1, new ExceptionsRequest(List.of(
                new ExceptionItem(12, List.of(), "Máy giảng viên"),
                new ExceptionItem(15, List.of("Photoshop"), "Đồ án"))), 7);
        assertThat(dto.exceptions()).extracting(e -> e.computerName()).containsExactly("PC12", "PC15");
        assertThat(dto.exceptions().get(0).exempt()).isTrue();
        assertThat(dto.exceptions().get(1).extraProcesses()).containsExactly("photoshop.exe");
        // máy miễn → OFF; máy 15 → danh sách trừ photoshop; máy 16 → chính sách phòng
        assertThat(pc12.last(Opcode.APP_POLICY).json().path("mode").asText()).isEqualTo("OFF");
        assertThat(pc15.last(Opcode.APP_POLICY).json().path("processes")).hasSize(1);
        assertThat(pc15.last(Opcode.APP_POLICY).json().path("processes").get(0).asText()).isEqualTo("zalo.exe");
        assertThat(pc16.last(Opcode.APP_POLICY).json().path("processes")).hasSize(2);
        verify(audit).log(7, null, "APP_POLICY_EXCEPTIONS", "roomId=1, n=2, exempt=1");
        verify(publisher, atLeastOnce()).send(eq("/topic/rooms/1/app-policy"), eq(1), any());

        // đổi chính sách phòng → vẫn áp ngoại lệ
        policySvc.update(1, new PolicyRequest("WHITELIST", List.of("code"), null), 7, null);
        assertThat(pc12.last(Opcode.APP_POLICY).json().path("mode").asText()).isEqualTo("OFF");
        assertThat(pc15.last(Opcode.APP_POLICY).json().path("processes")).hasSize(2); // code + photoshop
        assertThat(pc16.last(Opcode.APP_POLICY).json().path("processes")).hasSize(1);

        // kết nối lại → chính sách hiệu lực của máy
        RecordingSession back = new RecordingSession(12, "00:00:00:00:00:12", 1, "PC12");
        policySvc.sendOnRestore(back, 1);
        assertThat(back.last(Opcode.APP_POLICY).json().path("mode").asText()).isEqualTo("OFF");

        // máy chuyển phòng → xóa ngoại lệ ở phòng cũ
        policySvc.onComputerMoved(15, 1);
        verify(exRepo).deleteOne(1, 15);
    }

    @Test
    void updateExceptions_machineNotInRoom_400_nothingSaved() {
        assertThatThrownBy(() -> policySvc.updateExceptions(1, new ExceptionsRequest(List.of(new ExceptionItem(99, List.of(), null))), 7))
                .isInstanceOf(ApiException.class);
        verify(exRepo, never()).deleteByRoomId(anyInt());
    }

    @Test
    void updateExceptions_unconfiguredRoom_savesButSendsNothing() {
        policySvc.updateExceptions(1, new ExceptionsRequest(List.of(new ExceptionItem(12, List.of(), null))), 7);
        assertThat(storedEx).hasSize(1);
        assertThat(pc12.last(Opcode.APP_POLICY)).isNull();
        assertThat(policySvc.get(1).exceptions()).hasSize(1);
    }

    // ================================================================== AppUsageReport

    static AppUsageReport.Segment seg(int cid, String p, LocalDateTime a, LocalDateTime b) {
        return new AppUsageReport.Segment(cid, p, a, b, (int) java.time.Duration.between(a, b).getSeconds());
    }

    @Test
    void appUsage_clipMergeCaseInsensitive_sortAndPolicy() {
        LocalDateTime from = T0, to = T0.plusHours(2);
        List<AppUsageReport.Segment> segs = List.of(
                seg(1, "Code.exe", T0.plusMinutes(10), T0.plusMinutes(40)),          // 1800
                seg(1, "code.exe", T0.minusMinutes(10), T0.plusMinutes(5)),         // cắt → 300
                seg(2, "CODE.EXE", T0.plusMinutes(100), T0.plusMinutes(130)),       // cắt → 1200
                seg(2, "zalo.exe", T0.plusMinutes(10), T0.plusMinutes(20)),         // 600
                seg(2, "chrome.exe", T0.minusHours(2), T0.minusHours(1)),           // ngoài buổi → 0
                new AppUsageReport.Segment(1, "idle.exe", T0.plusMinutes(1), T0.plusMinutes(11), 30)); // giữ seconds gốc
        var r = AppUsageReport.build(40, from, to, segs, Map.of(1, "PC-B", 2, "PC-A"), BL);
        assertThat(r.sessionId()).isEqualTo(40);
        assertThat(r.totalSeconds()).isEqualTo(1800 + 300 + 1200 + 600 + 30);
        assertThat(r.apps()).extracting(AppUsageApp::process).containsExactly("Code.exe", "zalo.exe", "idle.exe");
        assertThat(r.apps().get(0).seconds()).isEqualTo(3300);
        assertThat(r.apps().get(0).computers()).isEqualTo(2);
        assertThat(r.apps().get(0).policy()).isEqualTo("ALLOWED");
        assertThat(r.apps().get(1).policy()).isEqualTo("BLOCKED");
        // computers theo tên máy
        assertThat(r.computers()).extracting(AppUsageComputer::computerName).containsExactly("PC-A", "PC-B");
        assertThat(r.computers().get(0).totalSeconds()).isEqualTo(1800);
        assertThat(r.computers().get(0).apps().get(0).process()).isEqualTo("Code.exe");
        // chính sách: WHITELIST / OFF
        assertThat(AppUsageReport.policyOf("Code.exe", WL)).isEqualTo("ALLOWED");
        assertThat(AppUsageReport.policyOf("zalo.exe", WL)).isEqualTo("BLOCKED");
        assertThat(AppUsageReport.policyOf("zalo.exe", null)).isEqualTo("NONE");
        assertThat(AppUsageReport.policyOf("zalo.exe", new AppPolicyService.Normalized(AppPolicyMode.OFF, List.of("zalo.exe"), null)))
                .isEqualTo("NONE");
        assertThat(AppUsageReport.top(r, 5)).hasSize(3);
    }

    @Test
    void appUsage_limits50AppsAnd10PerComputer() {
        List<AppUsageReport.Segment> segs = new ArrayList<>();
        for (int i = 0; i < 60; i++) segs.add(seg(1, "app" + i + ".exe", T0, T0.plusSeconds(10 + i)));
        var r = AppUsageReport.build(1, T0, T0.plusHours(1), segs, Map.of(), null);
        assertThat(r.apps()).hasSize(50);
        assertThat(r.apps().get(0).process()).isEqualTo("app59.exe");
        assertThat(r.computers().get(0).apps()).hasSize(10);
        assertThat(r.computers().get(0).computerName()).isEqualTo("#1");
        assertThat(AppUsageReport.top(r, 5)).hasSize(5);
    }

    // ================================================================== 18.1 / 18.2 / 18.4 (ClassReportService)

    StudentClassRepository classRepo = mock(StudentClassRepository.class);
    StudentRepository studentRepo = mock(StudentRepository.class);
    ClassSessionRepository sessionRepo = mock(ClassSessionRepository.class);
    SessionParticipantRepository partRepo = mock(SessionParticipantRepository.class);
    StudentAttendanceOverrideRepository ovRepo = mock(StudentAttendanceOverrideRepository.class);
    ExamRepository examRepo = mock(ExamRepository.class);
    ExamSubmissionRepository subRepo = mock(ExamSubmissionRepository.class);
    WorkspaceRepository wsRepo = mock(WorkspaceRepository.class);
    WorkspaceSubmissionRepository wsSubRepo = mock(WorkspaceSubmissionRepository.class);
    StudentClassService classSvc = new StudentClassService(classRepo, studentRepo, mock(UserRepository.class), audit);
    ClassReportService reports = new ClassReportService(classSvc, studentRepo, sessionRepo, partRepo, ovRepo, computerRepo,
            examRepo, subRepo, wsRepo, wsSubRepo, mock(HandRaiseRepository.class), mock(ChatMessageRepository.class),
            mock(ActivityEventRepository.class), mock(AppBlockEventRepository.class), mock(ExamViolationRepository.class), audit);

    AuthUser owner = new AuthUser(2, "teacher", "ROLE_TEACHER");
    AuthUser other = new AuthUser(9, "other", "ROLE_TEACHER");
    List<StudentAttendanceOverride> storedOv = new ArrayList<>();
    List<SessionParticipant> parts = new ArrayList<>();

    ClassSession classSession(int id, Integer classId, LocalDateTime start) {
        ClassSession s = new ClassSession(1, "Buổi " + id, 2, start);
        ReflectionTestUtils.setField(s, "id", id);
        s.setClassId(classId);
        s.end(2, start.plusHours(2));
        return s;
    }

    void setUpClass(List<ClassSession> sessions) {
        StudentClass cls = new StudentClass("DACS4", "ABCDEFGH", 2);
        ReflectionTestUtils.setField(cls, "id", 3);
        when(classRepo.findById(3)).thenReturn(Optional.of(cls));
        List<Student> roster = List.of(new Student(3, "A1", "An"), new Student(3, "B2", "Bình"), new Student(3, "C3", "Chi"));
        when(studentRepo.findByClassIdOrderByStudentCodeAsc(3)).thenReturn(roster);
        when(studentRepo.findByClassIdAndStudentCode(eq(3), anyString())).thenAnswer(i -> roster.stream()
                .filter(s -> s.getStudentCode().equals(i.getArgument(1))).findFirst());
        List<ClassSession> desc = new ArrayList<>(sessions);
        Collections.reverse(desc);
        when(sessionRepo.findByClassIdOrderByStartedAtDescIdDesc(eq(3), any())).thenReturn(desc);
        for (ClassSession s : sessions) when(sessionRepo.findById(s.getId())).thenReturn(Optional.of(s));
        when(partRepo.findBySessionIdIn(any())).thenAnswer(i -> parts);
        when(partRepo.findBySessionIdAndStudentCode(anyInt(), anyString())).thenAnswer(i -> parts.stream()
                .filter(p -> p.getSessionId().equals(i.getArgument(0)) && p.getStudentCode().equals(i.getArgument(1))).findFirst());
        when(ovRepo.findBySessionIdIn(any())).thenAnswer(i -> storedOv);
        when(ovRepo.findById(any())).thenAnswer(i -> {
            StudentAttendanceOverride.Key k = i.getArgument(0);
            return storedOv.stream().filter(o -> new StudentAttendanceOverride.Key(o.getSessionId(), o.getStudentCode()).equals(k)).findFirst();
        });
        when(ovRepo.save(any())).thenAnswer(i -> {
            StudentAttendanceOverride o = i.getArgument(0);
            if (!storedOv.contains(o)) storedOv.add(o);
            return o;
        });
        doAnswer(i -> storedOv.remove((StudentAttendanceOverride) i.getArgument(0))).when(ovRepo).delete(any());
    }

    @Test
    void editRoster_validation() {
        ClassSession noClass = classSession(50, null, T0);
        setUpClass(List.of(classSession(40, 3, T0)));
        when(sessionRepo.findById(50)).thenReturn(Optional.of(noClass));
        // buổi không gắn lớp → 400
        assertThatThrownBy(() -> reports.editRosterAttendance(50, new RosterAttendanceRequest("A1", "EXCUSED", null), owner))
                .isInstanceOf(ApiException.class).extracting("status").hasToString("400 BAD_REQUEST");
        // buổi không tồn tại → 404
        when(sessionRepo.findById(77)).thenReturn(Optional.empty());
        assertThatThrownBy(() -> reports.editRosterAttendance(77, new RosterAttendanceRequest("A1", "EXCUSED", null), owner))
                .isInstanceOf(ApiException.class).extracting("status").hasToString("404 NOT_FOUND");
        // lớp của người khác → 404
        assertThatThrownBy(() -> reports.editRosterAttendance(40, new RosterAttendanceRequest("A1", "EXCUSED", null), other))
                .isInstanceOf(ApiException.class).extracting("status").hasToString("404 NOT_FOUND");
        // mã không có trong danh sách → 400
        assertThatThrownBy(() -> reports.editRosterAttendance(40, new RosterAttendanceRequest("ZZ9", "EXCUSED", null), owner))
                .isInstanceOf(ApiException.class).extracting("status").hasToString("400 BAD_REQUEST");
        // trạng thái lạ / ghi chú dài → 400
        assertThatThrownBy(() -> reports.editRosterAttendance(40, new RosterAttendanceRequest("A1", "SICK", null), owner))
                .isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> reports.editRosterAttendance(40, new RosterAttendanceRequest("A1", "EXCUSED", "x".repeat(201)), owner))
                .isInstanceOf(ApiException.class);
        verify(ovRepo, never()).save(any());
    }

    @Test
    void editRoster_setThenNullClears_auditsBeforeAfter() {
        setUpClass(List.of(classSession(40, 3, T0)));
        var cell = reports.editRosterAttendance(40, new RosterAttendanceRequest(" a1 ", "excused", " Ốm, có giấy "), owner);
        assertThat(cell).isEqualTo(new RosterCellDto("A1", 40, "EXCUSED", true, "Ốm, có giấy"));
        verify(audit).log(2, null, "EDIT_ROSTER_ATTENDANCE", "session=#40, A1: ABSENT → EXCUSED, note=Ốm, có giấy");
        assertThat(storedOv).hasSize(1);

        var cleared = reports.editRosterAttendance(40, new RosterAttendanceRequest("A1", null, null), owner);
        assertThat(cleared).isEqualTo(new RosterCellDto("A1", 40, "ABSENT", false, null));
        assertThat(storedOv).isEmpty();
        verify(audit).log(2, null, "EDIT_ROSTER_ATTENDANCE", "session=#40, A1: EXCUSED → AUTO (ABSENT)");
    }

    @Test
    void attendanceGrid_andStats_useOverridesAndPendingIsAbsent() {
        List<ClassSession> ss = List.of(classSession(40, 3, T0), classSession(41, 3, T0.plusDays(7)), classSession(42, 3, T0.plusDays(14)));
        setUpClass(ss);
        // A1: có mặt cả 3 buổi (buổi 41 trễ); B2: chỉ chờ duyệt ở 40, vắng 41, có phép 42; C3: vắng hết
        parts.add(part(40, "A1", "ADMITTED", T0.plusMinutes(2)));
        parts.add(part(41, "a1", "ADMITTED", T0.plusDays(7).plusMinutes(20)));
        parts.add(part(42, "A1", "ADMITTED", T0.plusDays(14)));
        parts.add(part(40, "B2", "PENDING", null));
        storedOv.add(ov(42, "B2", "EXCUSED", "Ốm"));
        when(examRepo.findStartedInRooms(any(), any(), any())).thenReturn(List.of());
        when(wsRepo.findStartedInRooms(any(), any(), any())).thenReturn(List.of());

        ClassAttendance g = reports.attendance(3, 50, owner);
        assertThat(g.sessions()).extracting(SessionRef::id).containsExactly(40, 41, 42); // cũ → mới
        Map<String, StudentAttendance> by = new HashMap<>();
        g.students().forEach(s -> by.put(s.studentCode(), s));
        assertThat(by.get("A1").cells().get("41").status()).isEqualTo("LATE");
        assertThat(by.get("A1").rate()).isEqualTo(1.0);
        assertThat(by.get("B2").cells().get("40").status()).isEqualTo("ABSENT");
        assertThat(by.get("B2").cells().get("42")).isEqualTo(new CellDto("EXCUSED", true, "Ốm"));
        assertThat(by.get("B2").rate()).isEqualTo(0.0);
        assertThat(by.get("B2").atRisk()).isTrue(); // tỉ lệ 0 % < 80 %
        assertThat(by.get("C3").absent()).isEqualTo(3);
        assertThat(by.get("C3").atRisk()).isTrue();
        assertThat(g.summary()).isEqualTo(new AttendanceSummary(3, 3, 0.33, 2));

        ClassStats st = reports.stats(3, 50, owner);
        assertThat(st.sessions()).hasSize(3);
        SessionStat s42 = st.sessions().get(2);
        assertThat(s42.rosterTotal()).isEqualTo(3);
        assertThat(s42.present()).isEqualTo(1);
        assertThat(s42.excused()).isEqualTo(1);
        assertThat(s42.absent()).isEqualTo(1);
        assertThat(s42.rate()).isEqualTo(0.5);
        assertThat(st.sessions().get(1).late()).isEqualTo(1);

        // lớp của người khác → 404
        assertThatThrownBy(() -> reports.attendance(3, 50, other)).isInstanceOf(ApiException.class);
    }

    @Test
    void attendance_noSessions_rateNull() {
        setUpClass(List.of());
        ClassAttendance g = reports.attendance(3, 50, owner);
        assertThat(g.sessions()).isEmpty();
        assertThat(g.students()).allMatch(s -> s.rate() == null && !s.atRisk());
        assertThat(g.summary().avgRate()).isNull();
    }

    @Test
    void profile_linksExamsAndWorkspacesByRoomWindowAndCode() {
        List<ClassSession> ss = List.of(classSession(40, 3, T0), classSession(41, 3, T0.plusDays(7)));
        setUpClass(ss);
        parts.add(part(40, "A1", "ADMITTED", T0));
        Exam e1 = exam(12, 1, T0.plusMinutes(30));
        Exam e2 = exam(13, 1, T0.plusDays(7).plusMinutes(10));
        Exam outside = exam(14, 1, T0.plusDays(3)); // ngoài mọi buổi → bỏ
        Exam otherRoom = exam(15, 2, T0.plusMinutes(30)); // phòng khác → bỏ
        when(examRepo.findStartedInRooms(any(), any(), any())).thenReturn(List.of(e1, outside, otherRoom, e2));
        ExamSubmission sub = mock(ExamSubmission.class);
        when(sub.getExamId()).thenReturn(12);
        when(sub.getStudentCode()).thenReturn("a1");
        when(sub.getScore()).thenReturn(new BigDecimal("8.50"));
        when(sub.getCorrectCount()).thenReturn(17);
        when(sub.getTotalQuestions()).thenReturn(20);
        when(subRepo.findByExamIdIn(any())).thenReturn(List.of(sub));
        Workspace w = mock(Workspace.class);
        when(w.getId()).thenReturn(5);
        when(w.getRoomId()).thenReturn(1);
        when(w.getTitle()).thenReturn("Lab 3");
        when(w.getStartedAt()).thenReturn(T0.plusMinutes(5));
        when(wsRepo.findStartedInRooms(any(), any(), any())).thenReturn(List.of(w));
        WorkspaceSubmission ws = new WorkspaceSubmission(5, 1);
        ReflectionTestUtils.setField(ws, "studentCode", "A1");
        ReflectionTestUtils.setField(ws, "state", WorkspaceSubmissionState.SUBMITTED);
        ReflectionTestUtils.setField(ws, "submittedAt", T0.plusMinutes(50));
        ReflectionTestUtils.setField(ws, "lateSeconds", -120);
        when(wsSubRepo.findByWorkspaceIdIn(any())).thenReturn(List.of(ws));

        StudentProfile p = reports.profile(3, "a1", owner);
        assertThat(p.studentCode()).isEqualTo("A1");
        assertThat(p.exams()).extracting(ProfileExam::examId).containsExactly(12, 13);
        assertThat(p.exams().get(0).score()).isEqualTo(8.5);
        assertThat(p.exams().get(0).submitted()).isTrue();
        assertThat(p.exams().get(1).submitted()).isFalse();
        assertThat(p.exams().get(1).score()).isNull();
        assertThat(p.stats().avgScore()).isEqualTo(8.5);
        assertThat(p.stats().workspacesTotal()).isEqualTo(1);
        assertThat(p.stats().workspacesSubmitted()).isEqualTo(1);
        assertThat(p.workspaces().get(0).lateSeconds()).isEqualTo(-120);
        assertThat(p.attendance()).extracting(ProfileAttendance::status).containsExactly("PRESENT", "ABSENT");
        assertThat(p.stats().rate()).isEqualTo(0.5);
        assertThatThrownBy(() -> reports.profile(3, "ZZ", owner)).isInstanceOf(ApiException.class);
    }

    static Exam exam(int id, int room, LocalDateTime startedAt) {
        Exam e = mock(Exam.class);
        when(e.getId()).thenReturn(id);
        when(e.getRoomId()).thenReturn(room);
        when(e.getTitle()).thenReturn("Thi " + id);
        when(e.getStartedAt()).thenReturn(startedAt);
        return e;
    }
}
