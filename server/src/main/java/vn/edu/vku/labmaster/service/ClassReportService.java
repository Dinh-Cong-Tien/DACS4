package vn.edu.vku.labmaster.service;

import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import vn.edu.vku.labmaster.dto.ApiException;
import vn.edu.vku.labmaster.dto.ClassReportDtos.*;
import vn.edu.vku.labmaster.entity.*;
import vn.edu.vku.labmaster.repository.*;
import vn.edu.vku.labmaster.security.AuthUser;

import java.time.Clock;
import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.stream.Collectors;

/**
 * Hồ sơ chuyên cần & thống kê lớp (v1.13 – docs/03 Mục 18.1–18.4, docs/05 Mục 13). Quyền: chủ lớp hoặc ADMIN (lớp của
 * người khác → 404, như Mục 14). Trạng thái từng ô tính bằng {@link RosterAttendanceCalculator}.
 *
 * <p>Truy vấn theo lô – không N+1: 1 câu cho các buổi, 1 câu người vào buổi của mọi buổi, 1 câu ghi đè, 1 câu ca thi /
 * bài tập của các phòng trong khoảng thời gian, 1 câu bài nộp… rồi ghép trong bộ nhớ.
 *
 * <p>Ca thi / bài tập "của lớp": thuộc phòng của một buổi của lớp và có started_at nằm trong [startedAt, endedAt hoặc
 * hiện tại] của buổi đó; ghép với người theo mã (không phân biệt hoa thường).
 */
@Service
public class ClassReportService {

    public static final int MAX_SESSIONS = 200;
    static final int MAX_NOTE = 200;

    private final StudentClassService classes;
    private final StudentRepository students;
    private final ClassSessionRepository sessions;
    private final SessionParticipantRepository participants;
    private final StudentAttendanceOverrideRepository overrides;
    private final ComputerRepository computers;
    private final ExamRepository exams;
    private final ExamSubmissionRepository examSubmissions;
    private final WorkspaceRepository workspaces;
    private final WorkspaceSubmissionRepository workspaceSubmissions;
    private final HandRaiseRepository hands;
    private final ChatMessageRepository messages;
    private final ActivityEventRepository activity;
    private final AppBlockEventRepository appBlocks;
    private final ExamViolationRepository violations;
    private final AuditService audit;
    private Clock clock = Clock.systemDefaultZone();

    public ClassReportService(StudentClassService classes, StudentRepository students, ClassSessionRepository sessions,
                              SessionParticipantRepository participants, StudentAttendanceOverrideRepository overrides,
                              ComputerRepository computers, ExamRepository exams, ExamSubmissionRepository examSubmissions,
                              WorkspaceRepository workspaces, WorkspaceSubmissionRepository workspaceSubmissions,
                              HandRaiseRepository hands, ChatMessageRepository messages, ActivityEventRepository activity,
                              AppBlockEventRepository appBlocks, ExamViolationRepository violations, AuditService audit) {
        this.classes = classes;
        this.students = students;
        this.sessions = sessions;
        this.participants = participants;
        this.overrides = overrides;
        this.computers = computers;
        this.exams = exams;
        this.examSubmissions = examSubmissions;
        this.workspaces = workspaces;
        this.workspaceSubmissions = workspaceSubmissions;
        this.hands = hands;
        this.messages = messages;
        this.activity = activity;
        this.appBlocks = appBlocks;
        this.violations = violations;
        this.audit = audit;
    }

    void setClock(Clock clock) {
        this.clock = clock;
    }

    private LocalDateTime now() {
        return LocalDateTime.now(clock).truncatedTo(ChronoUnit.MICROS);
    }

    // ================================================================== dữ liệu chung

    /** Lớp + danh sách + các buổi (cũ → mới) + người vào buổi + ghi đè – đã nạp theo lô. */
    record Ctx(StudentClass cls, List<Student> roster, List<ClassSession> sessions,
               Map<Integer, Map<String, SessionParticipant>> parts, Map<Integer, Map<String, StudentAttendanceOverride>> ovs) {

        SessionParticipant participant(Integer sessionId, String code) {
            return parts.getOrDefault(sessionId, Map.of()).get(key(code));
        }

        RosterAttendanceCalculator.Cell cell(ClassSession s, String code) {
            return RosterAttendanceCalculator.cell(participant(s.getId(), code), s.getStartedAt(),
                    ovs.getOrDefault(s.getId(), Map.of()).get(key(code)));
        }
    }

    private Ctx load(StudentClass cls, int limit) {
        int lim = Math.max(1, Math.min(limit, MAX_SESSIONS));
        List<ClassSession> list = new ArrayList<>(sessions.findByClassIdOrderByStartedAtDescIdDesc(cls.getId(), PageRequest.of(0, lim)));
        Collections.reverse(list); // cũ → mới
        List<Student> roster = students.findByClassIdOrderByStudentCodeAsc(cls.getId());
        Map<Integer, Map<String, SessionParticipant>> parts = new HashMap<>();
        Map<Integer, Map<String, StudentAttendanceOverride>> ovs = new HashMap<>();
        if (!list.isEmpty()) {
            List<Integer> ids = list.stream().map(ClassSession::getId).toList();
            for (SessionParticipant p : participants.findBySessionIdIn(ids)) {
                parts.computeIfAbsent(p.getSessionId(), k -> new HashMap<>()).merge(key(p.getStudentCode()), p, ClassReportService::better);
            }
            for (StudentAttendanceOverride o : overrides.findBySessionIdIn(ids)) {
                ovs.computeIfAbsent(o.getSessionId(), k -> new HashMap<>()).put(key(o.getStudentCode()), o);
            }
        }
        return new Ctx(cls, roster, list, parts, ovs);
    }

    /** Trùng mã (khác hoa thường) trong 1 buổi: ưu tiên dòng đã được vào. */
    private static SessionParticipant better(SessionParticipant a, SessionParticipant b) {
        return SessionParticipant.ADMITTED.equals(b.getStatus()) && !SessionParticipant.ADMITTED.equals(a.getStatus()) ? b : a;
    }

    static String key(String code) {
        return code == null ? "" : code.trim().toUpperCase(Locale.ROOT);
    }

    private LocalDateTime endOf(ClassSession s) {
        return s.getEndedAt() != null ? s.getEndedAt() : now();
    }

    /** Buổi (cùng phòng) chứa thời điểm t, hoặc null. */
    private ClassSession sessionAt(List<ClassSession> list, Integer roomId, LocalDateTime t) {
        if (t == null) return null;
        for (ClassSession s : list) {
            if (Objects.equals(s.getRoomId(), roomId) && !t.isBefore(s.getStartedAt()) && !t.isAfter(endOf(s))) return s;
        }
        return null;
    }

    /** Ca thi của lớp → buổi chứa nó (thứ tự theo started_at). */
    private LinkedHashMap<Exam, ClassSession> classExams(List<ClassSession> list) {
        LinkedHashMap<Exam, ClassSession> out = new LinkedHashMap<>();
        if (list.isEmpty()) return out;
        Set<Integer> rooms = list.stream().map(ClassSession::getRoomId).collect(Collectors.toSet());
        LocalDateTime from = list.stream().map(ClassSession::getStartedAt).min(Comparator.naturalOrder()).orElseThrow();
        LocalDateTime to = list.stream().map(this::endOf).max(Comparator.naturalOrder()).orElseThrow();
        for (Exam e : exams.findStartedInRooms(rooms, from, to)) {
            ClassSession s = sessionAt(list, e.getRoomId(), e.getStartedAt());
            if (s != null) out.put(e, s);
        }
        return out;
    }

    private LinkedHashMap<Workspace, ClassSession> classWorkspaces(List<ClassSession> list) {
        LinkedHashMap<Workspace, ClassSession> out = new LinkedHashMap<>();
        if (list.isEmpty()) return out;
        Set<Integer> rooms = list.stream().map(ClassSession::getRoomId).collect(Collectors.toSet());
        LocalDateTime from = list.stream().map(ClassSession::getStartedAt).min(Comparator.naturalOrder()).orElseThrow();
        LocalDateTime to = list.stream().map(this::endOf).max(Comparator.naturalOrder()).orElseThrow();
        for (Workspace w : workspaces.findStartedInRooms(rooms, from, to)) {
            ClassSession s = sessionAt(list, w.getRoomId(), w.getStartedAt());
            if (s != null) out.put(w, s);
        }
        return out;
    }

    // ================================================================== 18.1 bảng chuyên cần

    public ClassAttendance attendance(Integer classId, int limit, AuthUser user) {
        StudentClass cls = classes.require(user, classId);
        Ctx ctx = load(cls, limit);
        List<SessionRef> refs = ctx.sessions().stream()
                .map(s -> new SessionRef(s.getId(), s.getTitle(), s.getStartedAt(), s.getEndedAt())).toList();
        List<StudentAttendance> rows = new ArrayList<>();
        double rateSum = 0;
        int rateCount = 0, atRisk = 0;
        for (Student st : ctx.roster()) {
            Map<String, CellDto> cells = new LinkedHashMap<>();
            List<String> statuses = new ArrayList<>();
            for (ClassSession s : ctx.sessions()) {
                RosterAttendanceCalculator.Cell c = ctx.cell(s, st.getStudentCode());
                cells.put(String.valueOf(s.getId()), new CellDto(c.status(), c.overridden(), c.note()));
                statuses.add(c.status());
            }
            RosterAttendanceCalculator.Stats stats = RosterAttendanceCalculator.stats(statuses);
            if (stats.rate() != null) {
                rateSum += stats.rate();
                rateCount++;
            }
            if (stats.atRisk()) atRisk++;
            rows.add(new StudentAttendance(st.getStudentCode(), st.getFullName(), cells, stats.present(), stats.late(),
                    stats.absent(), stats.excused(), stats.rate(), stats.atRisk()));
        }
        Double avg = rateCount == 0 ? null : RosterAttendanceCalculator.round2(rateSum / rateCount);
        return new ClassAttendance(cls.getId(), cls.getName(), refs, rows,
                new AttendanceSummary(refs.size(), rows.size(), avg, atRisk));
    }

    // ================================================================== 18.2 sửa tay

    /**
     * Ghi đè trạng thái 1 người ở 1 buổi có lớp. status null / rỗng / "AUTO" = xóa ghi đè. Buổi không tồn tại → 404; buổi
     * không gắn lớp → 400; lớp không được phép → 404; mã không có trong danh sách lớp → 400; status lạ / note > 200 → 400.
     */
    public RosterCellDto editRosterAttendance(Integer sessionId, RosterAttendanceRequest req, AuthUser user) {
        ClassSession s = sessions.findById(sessionId)
                .orElseThrow(() -> ApiException.notFound("Không tìm thấy " + Terms.current().session() + " #" + sessionId));
        if (s.getClassId() == null) throw ApiException.badRequest(Terms.current().Session() + " không gắn lớp");
        classes.require(user, s.getClassId());
        if (req == null) throw ApiException.badRequest("Thiếu body");
        String code = RosterCodes.studentCode(req.studentCode());
        if (code == null || students.findByClassIdAndStudentCode(s.getClassId(), code).isEmpty()) {
            throw ApiException.badRequest("Mã " + (req.studentCode() == null ? "" : req.studentCode().trim())
                    + " không có trong danh sách lớp");
        }
        String status = req.status() == null || req.status().isBlank() ? null : req.status().trim().toUpperCase(Locale.ROOT);
        if ("AUTO".equals(status)) status = null;
        if (status != null && !RosterAttendanceCalculator.OVERRIDE_STATUSES.contains(status)) {
            throw ApiException.badRequest("Trạng thái không hợp lệ: " + req.status() + " (PRESENT, LATE, ABSENT, EXCUSED hoặc null)");
        }
        String note = req.note() == null || req.note().isBlank() ? null : req.note().trim();
        if (note != null && note.length() > MAX_NOTE) throw ApiException.badRequest("Ghi chú tối đa " + MAX_NOTE + " ký tự");

        SessionParticipant p = participants.findBySessionIdAndStudentCode(s.getId(), code).orElse(null);
        StudentAttendanceOverride.Key k = new StudentAttendanceOverride.Key(s.getId(), code);
        StudentAttendanceOverride cur = overrides.findById(k).orElse(null);
        String before = RosterAttendanceCalculator.cell(p, s.getStartedAt(), cur).status();
        RosterAttendanceCalculator.Cell after;
        if (status == null) {
            if (cur != null) overrides.delete(cur);
            after = RosterAttendanceCalculator.cell(p, s.getStartedAt(), null);
            note = null;
        } else {
            StudentAttendanceOverride o = cur != null ? cur : new StudentAttendanceOverride(s.getId(), code);
            o.setStatus(status);
            o.setNote(note);
            o.setUpdatedBy(user.id());
            o.setUpdatedAt(now());
            overrides.save(o);
            after = RosterAttendanceCalculator.cell(p, s.getStartedAt(), o);
        }
        audit.log(user.id(), null, "EDIT_ROSTER_ATTENDANCE", "session=#" + s.getId() + ", " + code + ": " + before + " → "
                + (status == null ? "AUTO (" + after.status() + ")" : status) + (note == null ? "" : ", note=" + note));
        return new RosterCellDto(code, s.getId(), after.status(), after.overridden(), after.note());
    }

    // ================================================================== 18.3 hồ sơ 1 người

    public StudentProfile profile(Integer classId, String studentCode, AuthUser user) {
        StudentClass cls = classes.require(user, classId);
        String code = key(studentCode);
        Student st = students.findByClassIdAndStudentCode(classId, code)
                .orElseThrow(() -> ApiException.notFound("Không tìm thấy " + code + " trong lớp"));
        Ctx ctx = load(cls, MAX_SESSIONS);

        // máy của người đó ở từng buổi (1 câu)
        Set<Integer> cids = new HashSet<>();
        for (ClassSession s : ctx.sessions()) {
            SessionParticipant p = ctx.participant(s.getId(), code);
            if (p != null && p.getComputerId() != null) cids.add(p.getComputerId());
        }
        Map<Integer, String> names = new HashMap<>();
        if (!cids.isEmpty()) computers.findAllById(cids).forEach(c -> names.put(c.getId(), c.getComputerName()));

        List<ProfileAttendance> att = new ArrayList<>();
        List<String> statuses = new ArrayList<>();
        for (ClassSession s : ctx.sessions()) {
            SessionParticipant p = ctx.participant(s.getId(), code);
            RosterAttendanceCalculator.Cell c = ctx.cell(s, code);
            statuses.add(c.status());
            att.add(new ProfileAttendance(s.getId(), s.getTitle(), s.getStartedAt(), c.status(), c.overridden(), c.note(),
                    p == null || p.getComputerId() == null ? null : names.get(p.getComputerId()),
                    p == null ? null : p.getJoinedAt(), p == null ? null : p.getLeftAt()));
        }
        RosterAttendanceCalculator.Stats stats = RosterAttendanceCalculator.stats(statuses);

        // ca thi của lớp + bài nộp (1 câu)
        LinkedHashMap<Exam, ClassSession> exs = classExams(ctx.sessions());
        Map<Integer, ExamSubmission> mine = new HashMap<>();
        if (!exs.isEmpty()) {
            for (ExamSubmission sub : examSubmissions.findByExamIdIn(exs.keySet().stream().map(Exam::getId).toList())) {
                if (code.equals(key(sub.getStudentCode()))) mine.putIfAbsent(sub.getExamId(), sub);
            }
        }
        List<ProfileExam> examRows = new ArrayList<>();
        double scoreSum = 0;
        int scored = 0;
        for (Exam e : exs.keySet()) {
            ExamSubmission sub = mine.get(e.getId());
            Double score = sub == null || sub.getScore() == null ? null : sub.getScore().doubleValue();
            if (score != null) {
                scoreSum += score;
                scored++;
            }
            examRows.add(new ProfileExam(e.getId(), e.getTitle(), e.getStartedAt(), score,
                    sub == null ? null : sub.getCorrectCount(), sub == null ? null : sub.getTotalQuestions(), sub != null));
        }

        // bài tập của lớp + trạng thái nộp (1 câu)
        LinkedHashMap<Workspace, ClassSession> wss = classWorkspaces(ctx.sessions());
        Map<Integer, WorkspaceSubmission> myWs = new HashMap<>();
        if (!wss.isEmpty()) {
            for (WorkspaceSubmission sub : workspaceSubmissions.findByWorkspaceIdIn(wss.keySet().stream().map(Workspace::getId).toList())) {
                if (!code.equals(key(sub.getStudentCode()))) continue;
                myWs.merge(sub.getWorkspaceId(), sub, (a, b) -> submitted(a) ? a : (submitted(b) ? b : a));
            }
        }
        List<ProfileWorkspace> wsRows = new ArrayList<>();
        int wsSubmitted = 0;
        for (Workspace w : wss.keySet()) {
            WorkspaceSubmission sub = myWs.get(w.getId());
            boolean ok = sub != null && submitted(sub);
            if (ok) wsSubmitted++;
            wsRows.add(new ProfileWorkspace(w.getId(), w.getTitle(), w.getStartedAt(), ok, ok ? sub.getSubmittedAt() : null,
                    ok ? sub.getLateSeconds() : null));
        }

        Double avgScore = scored == 0 ? null : RosterAttendanceCalculator.round2(scoreSum / scored);
        ProfileStats ps = new ProfileStats(stats.sessions(), stats.present(), stats.late(), stats.absent(), stats.excused(),
                stats.rate(), stats.atRisk(), avgScore, wsSubmitted, wss.size());
        return new StudentProfile(st.getStudentCode(), st.getFullName(), st.isActivated(), ps, att, examRows, wsRows);
    }

    private static boolean submitted(WorkspaceSubmission s) {
        return s.getState() == WorkspaceSubmissionState.SUBMITTED && s.getSubmittedAt() != null;
    }

    // ================================================================== 18.4 thống kê theo buổi

    public ClassStats stats(Integer classId, int limit, AuthUser user) {
        StudentClass cls = classes.require(user, classId);
        Ctx ctx = load(cls, limit);
        List<ClassSession> list = ctx.sessions();
        if (list.isEmpty()) return new ClassStats(List.of());
        List<Integer> ids = list.stream().map(ClassSession::getId).toList();
        Set<Integer> rooms = list.stream().map(ClassSession::getRoomId).collect(Collectors.toSet());
        LocalDateTime from = list.stream().map(ClassSession::getStartedAt).min(Comparator.naturalOrder()).orElseThrow();
        LocalDateTime to = list.stream().map(this::endOf).max(Comparator.naturalOrder()).orElseThrow();

        // ca thi theo buổi + số bài nộp / điểm TB (1 câu gộp)
        LinkedHashMap<Exam, ClassSession> exs = classExams(list);
        Map<Integer, Object[]> examAgg = new HashMap<>();
        if (!exs.isEmpty()) {
            for (Object[] r : examSubmissions.statsByExam(exs.keySet().stream().map(Exam::getId).toList())) {
                examAgg.put((Integer) r[0], r);
            }
        }
        Map<Integer, List<SessionExamStat>> examsBySession = new HashMap<>();
        exs.forEach((e, s) -> {
            Object[] r = examAgg.get(e.getId());
            long n = r == null ? 0 : ((Number) r[1]).longValue();
            Double avg = r == null || r[2] == null ? null : RosterAttendanceCalculator.round2(((Number) r[2]).doubleValue());
            examsBySession.computeIfAbsent(s.getId(), k -> new ArrayList<>()).add(new SessionExamStat(e.getId(), e.getTitle(), n, avg));
        });

        Map<Integer, Long> violationCount = bucket(list, violations.timesInRooms(rooms, from, to));
        Map<Integer, Long> blockCount = bucket(list, appBlocks.timesInRooms(rooms, from, to));
        Map<Integer, Long> handCount = counts(hands.countBySessions(ids));
        Map<Integer, Long> msgCount = counts(messages.countStudentMessagesBySessions(ids));
        Map<Integer, Long> usbCount = counts(activity.countUsbWarningsBySessions(ids));

        int total = ctx.roster().size();
        List<SessionStat> out = new ArrayList<>();
        for (ClassSession s : list) {
            int present = 0, late = 0, absent = 0, excused = 0;
            for (Student st : ctx.roster()) {
                switch (ctx.cell(s, st.getStudentCode()).status()) {
                    case "PRESENT" -> present++;
                    case "LATE" -> { present++; late++; }
                    case "EXCUSED" -> excused++;
                    default -> absent++;
                }
            }
            out.add(new SessionStat(s.getId(), s.getTitle(), s.getStartedAt(), total, present, late, absent, excused,
                    RosterAttendanceCalculator.rate(present, total - excused),
                    examsBySession.getOrDefault(s.getId(), List.of()),
                    violationCount.getOrDefault(s.getId(), 0L), blockCount.getOrDefault(s.getId(), 0L),
                    handCount.getOrDefault(s.getId(), 0L), msgCount.getOrDefault(s.getId(), 0L),
                    usbCount.getOrDefault(s.getId(), 0L)));
        }
        return new ClassStats(out);
    }

    /** Dòng [roomId, thời điểm] → số dòng theo buổi chứa nó. */
    private Map<Integer, Long> bucket(List<ClassSession> list, List<Object[]> rows) {
        Map<Integer, Long> m = new HashMap<>();
        for (Object[] r : rows) {
            ClassSession s = sessionAt(list, (Integer) r[0], (LocalDateTime) r[1]);
            if (s != null) m.merge(s.getId(), 1L, Long::sum);
        }
        return m;
    }

    private static Map<Integer, Long> counts(List<Object[]> rows) {
        Map<Integer, Long> m = new HashMap<>();
        for (Object[] r : rows) if (r[0] != null) m.put((Integer) r[0], ((Number) r[1]).longValue());
        return m;
    }
}
