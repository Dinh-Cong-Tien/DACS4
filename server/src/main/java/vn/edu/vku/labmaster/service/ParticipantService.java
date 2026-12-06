package vn.edu.vku.labmaster.service;

import com.fasterxml.jackson.databind.JsonNode;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import vn.edu.vku.labmaster.dto.ApiException;
import vn.edu.vku.labmaster.dto.RosterDtos.*;
import vn.edu.vku.labmaster.entity.*;
import vn.edu.vku.labmaster.repository.*;
import vn.edu.vku.labmaster.tcp.ClientSession;
import vn.edu.vku.labmaster.tcp.Opcode;
import vn.edu.vku.labmaster.tcp.SessionRegistry;
import vn.edu.vku.labmaster.websocket.ComputerStatusPublisher;

import java.time.Clock;
import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.stream.Collectors;

/**
 * Người vào buổi / phòng chờ (v1.8 – docs/01 0x0080–0x0082, docs/03 Mục 14.4–14.5).
 *
 * <p>Mọi thay đổi người vào buổi của một phòng chạy trong lock phòng ({@link RoomLocks}); gói STUDENT_STATUS gửi qua
 * {@link ClientSession#sendJson} (single writer). Không bao giờ log PIN.
 */
@Service
public class ParticipantService {

    private static final Logger log = LoggerFactory.getLogger(ParticipantService.class);
    public static final int MAX_FAILURES = 5;
    public static final long FAILURE_WINDOW_MS = 5 * 60_000;

    private final ClassSessionRepository sessions;
    private final StudentClassRepository classes;
    private final StudentRepository students;
    private final SessionParticipantRepository participants;
    private final ComputerRepository computers;
    private final UserRepository users;
    private final SessionRegistry registry;
    private final RoomLocks roomLocks;
    private final ComputerStatusPublisher publisher;
    private final AuditService audit;
    private final PasswordEncoder encoder;
    private final PerKeyRateLimiter failures;
    private Clock clock = Clock.systemDefaultZone();
    private StudentAttendanceOverrideRepository studentOverrides;

    /** v1.13 (setter – giữ constructor): ghi đè chuyên cần theo người áp vào báo cáo 14.5. null (test cũ) → không ghi đè. */
    @Autowired
    public void setV113(StudentAttendanceOverrideRepository studentOverrides) {
        this.studentOverrides = studentOverrides;
    }

    @Autowired
    public ParticipantService(ClassSessionRepository sessions, StudentClassRepository classes, StudentRepository students,
                              SessionParticipantRepository participants, ComputerRepository computers, UserRepository users,
                              SessionRegistry registry, RoomLocks roomLocks, ComputerStatusPublisher publisher,
                              AuditService audit, PasswordEncoder encoder) {
        this(sessions, classes, students, participants, computers, users, registry, roomLocks, publisher, audit, encoder,
                new PerKeyRateLimiter(MAX_FAILURES, FAILURE_WINDOW_MS, System::currentTimeMillis));
    }

    ParticipantService(ClassSessionRepository sessions, StudentClassRepository classes, StudentRepository students,
                       SessionParticipantRepository participants, ComputerRepository computers, UserRepository users,
                       SessionRegistry registry, RoomLocks roomLocks, ComputerStatusPublisher publisher,
                       AuditService audit, PasswordEncoder encoder, PerKeyRateLimiter failures) {
        this.sessions = sessions;
        this.classes = classes;
        this.students = students;
        this.participants = participants;
        this.computers = computers;
        this.users = users;
        this.registry = registry;
        this.roomLocks = roomLocks;
        this.publisher = publisher;
        this.audit = audit;
        this.encoder = encoder;
        this.failures = failures;
    }

    void setClock(Clock clock) {
        this.clock = clock;
    }

    private LocalDateTime now() {
        return LocalDateTime.now(clock).truncatedTo(ChronoUnit.MICROS);
    }

    // ================================================================== TCP (Agent)

    /** STUDENT_JOIN – luôn trả lời bằng STUDENT_STATUS (có error khi thất bại). */
    public void onJoin(ClientSession cs, JsonNode n) {
        Integer roomId = cs.roomId();
        if (cs.computerId() == null || roomId == null) return;
        roomLocks.run(roomId, () -> join(cs, roomId, n));
    }

    /** Payload không phải JSON object hợp lệ → vẫn trả STUDENT_STATUS kèm lỗi. */
    public void onBadJoin(ClientSession cs) {
        Integer roomId = cs.roomId();
        if (cs.computerId() == null || roomId == null) return;
        roomLocks.run(roomId, () -> reply(cs, roomId, "Yêu cầu không hợp lệ", 0));
    }

    /** STUDENT_LEAVE: người đang ở máy (nếu có) rời buổi → trả STUDENT_STATUS NONE. */
    public void onLeave(ClientSession cs) {
        Integer roomId = cs.roomId();
        if (cs.computerId() == null || roomId == null) return;
        roomLocks.run(roomId, () -> {
            ClassSession s = sessions.findFirstByRoomIdAndEndedAtIsNull(roomId).orElse(null);
            boolean changed = false;
            if (s != null) {
                LocalDateTime now = now();
                for (SessionParticipant p : participants.findBySessionIdAndComputerIdAndLeftAtIsNull(s.getId(), cs.computerId())) {
                    p.setLeftAt(now);
                    participants.save(p);
                    changed = true;
                    log.info("{} rời buổi #{} trên {}", p.getStudentCode(), s.getId(), cs.computerName());
                }
            }
            cs.sendJson(Opcode.STUDENT_STATUS, payload(s, null, null, 0));
            if (changed) publishList(s);
        });
    }

    /** StateRestorer (máy vừa kết nối / vừa chuyển phòng – đang giữ lock phòng của máy): gửi trạng thái hiện tại. */
    public void sendStatus(ClientSession cs) {
        if (cs.computerId() == null || cs.roomId() == null) return;
        cs.sendJson(Opcode.STUDENT_STATUS, statusFor(cs.computerId(), cs.roomId(), null, 0));
    }

    private void join(ClientSession cs, Integer roomId, JsonNode n) {
        Integer cid = cs.computerId();
        long wait = failures.retryAfterMs(cid);
        if (wait > 0) {
            long secs = (wait + 999) / 1000;
            reply(cs, roomId, "Nhập sai quá nhiều lần – thử lại sau " + secs + " giây", secs);
            return;
        }
        String mode = text(n, "mode").trim().toUpperCase(Locale.ROOT);
        String code = RosterCodes.studentCode(text(n, "studentCode"));
        if (code == null) {
            reply(cs, roomId, Terms.cap(Terms.current().userCode()) + " chỉ gồm chữ, số, . _ - (1–20 ký tự)", 0);
            return;
        }
        ClassSession active = sessions.findFirstByRoomIdAndEndedAtIsNull(roomId).orElse(null);
        String noSession = "Phòng chưa có " + Terms.current().session() + " đang mở";
        switch (mode) {
            case "PIN" -> {
                String pin = text(n, "pin");
                if (!RosterCodes.validPin(pin)) {
                    reply(cs, roomId, "PIN gồm 4–6 chữ số", 0);
                    return;
                }
                if (active == null) {
                    reply(cs, roomId, noSession, 0);
                    return;
                }
                joinWithPin(cs, active, code, pin);
            }
            case "ACTIVATE" -> {
                String pin = text(n, "pin");
                if (!RosterCodes.validPin(pin)) {
                    reply(cs, roomId, "PIN gồm 4–6 chữ số", 0);
                    return;
                }
                String ac = RosterCodes.normalize(text(n, "activationCode"));
                StudentClass cls = ac.length() == RosterCodes.ACTIVATION_CODE_LEN ? classes.findByActivationCode(ac).orElse(null) : null;
                Student st = cls == null ? null : students.findByClassIdAndStudentCode(cls.getId(), code).orElse(null);
                if (st == null) {
                    fail(cs, roomId, "Mã hoặc mã kích hoạt không đúng");
                    return;
                }
                if (st.isActivated()) {
                    reply(cs, roomId, "Tài khoản đã kích hoạt – quên PIN thì nhờ " + Terms.current().manager() + " đặt lại", 0);
                    return;
                }
                st.activate(encoder.encode(pin), now());
                students.save(st);
                audit.log(null, cid, "STUDENT_ACTIVATE", "class=#" + cls.getId() + ", " + code);
                log.info("{} kích hoạt tài khoản lớp #{} trên {}", code, cls.getId(), cs.computerName());
                if (active == null) reply(cs, roomId, null, 0); // chỉ đặt PIN – trả trạng thái hiện tại
                else joinWithPin(cs, active, code, pin);
            }
            case "CODE" -> {
                if (active == null) {
                    reply(cs, roomId, noSession, 0);
                    return;
                }
                String name = StudentClassService.validStudentName(text(n, "fullName"));
                if (name == null || name.length() < 2) {
                    reply(cs, roomId, "Họ tên 2–100 ký tự", 0);
                    return;
                }
                String rc = RosterCodes.normalize(text(n, "roomCode"));
                if (active.getRoomCode() == null || !active.getRoomCode().equals(rc)) {
                    fail(cs, roomId, "Mã phòng không đúng");
                    return;
                }
                boolean inRoster = active.getClassId() != null
                        && students.findByClassIdAndStudentCode(active.getClassId(), code).isPresent();
                enter(cs, active, code, name, null, SessionParticipant.PENDING, inRoster, false);
            }
            default -> reply(cs, roomId, "Cách vào không hợp lệ", 0);
        }
    }

    /** PIN: khớp ở lớp của buổi → ADMITTED; chỉ khớp ở lớp khác / buổi không gắn lớp → PENDING (verified). */
    private void joinWithPin(ClientSession cs, ClassSession s, String code, String pin) {
        List<Student> rows = students.findByStudentCode(code);
        List<Student> matched = rows.stream().filter(r -> r.getPinHash() != null && encoder.matches(pin, r.getPinHash())).toList();
        if (matched.isEmpty()) {
            if (!rows.isEmpty() && rows.stream().noneMatch(Student::isActivated)) {
                reply(cs, s.getRoomId(), "Tài khoản chưa kích hoạt – chọn Kích hoạt lần đầu", 0);
            } else {
                fail(cs, s.getRoomId(), "Mã hoặc PIN không đúng");
            }
            return;
        }
        Integer classId = s.getClassId();
        Student inClass = classId == null ? null : matched.stream().filter(r -> classId.equals(r.getClassId())).findFirst().orElse(null);
        Student who = inClass != null ? inClass : matched.get(0);
        boolean inRoster = inClass != null || (classId != null && rows.stream().anyMatch(r -> classId.equals(r.getClassId())));
        enter(cs, s, code, who.getFullName(), who.getId(), inClass != null ? SessionParticipant.ADMITTED : SessionParticipant.PENDING,
                inRoster, true);
    }

    /**
     * Ghi người vào buổi trên máy của {@code cs}. Một máy một người (người khác đang ở máy → left_at); một người một máy
     * (đang ở máy khác → chuyển sang máy này, máy cũ nhận NONE). REJECTED xin lại → PENDING; ADMITTED gửi lại → giữ.
     */
    void enter(ClientSession cs, ClassSession s, String code, String name, Integer studentId, String wanted,
               boolean inRoster, boolean verified) {
        LocalDateTime now = now();
        Integer cid = cs.computerId();
        for (SessionParticipant other : participants.findBySessionIdAndComputerIdAndLeftAtIsNull(s.getId(), cid)) {
            if (other.getStudentCode().equals(code)) continue;
            other.setLeftAt(now);
            participants.save(other);
        }
        SessionParticipant p = participants.findBySessionIdAndStudentCode(s.getId(), code).orElse(null);
        Integer oldComputer = null;
        if (p == null) {
            p = new SessionParticipant(s.getId(), code, name, wanted, now);
            p.setVerified(verified);
        } else {
            if (p.isAtMachine() && !p.getComputerId().equals(cid)) oldComputer = p.getComputerId();
            p.setStatus(nextStatus(p.getStatus(), wanted));
            p.setVerified(p.isVerified() || verified);
        }
        p.setFullName(name);
        p.setInRoster(inRoster);
        if (studentId != null) p.setStudentId(studentId);
        p.setComputerId(cid);
        p.setLeftAt(null);
        if (SessionParticipant.ADMITTED.equals(p.getStatus()) && p.getAdmittedAt() == null) p.setAdmittedAt(now);
        p = participants.save(p);
        log.info("{} xin vào buổi #{} trên {} → {}", code, s.getId(), cs.computerName(), p.getStatus());
        cs.sendJson(Opcode.STUDENT_STATUS, payload(s, p, null, 0));
        if (oldComputer != null) {
            ClientSession old = registry.get(oldComputer);
            if (old != null && old.roomId() != null) old.sendJson(Opcode.STUDENT_STATUS, statusFor(oldComputer, old.roomId(), null, 0));
        }
        publishList(s);
    }

    static String nextStatus(String current, String wanted) {
        if (SessionParticipant.ADMITTED.equals(current)) return SessionParticipant.ADMITTED;
        if (SessionParticipant.REJECTED.equals(current)) return SessionParticipant.PENDING;
        return wanted;
    }

    /** Sai PIN / mã kích hoạt / mã phòng: tính vào giới hạn 5 lần / máy / 5 phút. */
    private void fail(ClientSession cs, Integer roomId, String message) {
        failures.tryAcquire(cs.computerId());
        long wait = failures.retryAfterMs(cs.computerId());
        reply(cs, roomId, message, wait > 0 ? (wait + 999) / 1000 : 0);
    }

    private void reply(ClientSession cs, Integer roomId, String error, long retryAfterSeconds) {
        cs.sendJson(Opcode.STUDENT_STATUS, statusFor(cs.computerId(), roomId, error, retryAfterSeconds));
    }

    /** Trạng thái của máy trong buổi đang mở của phòng. */
    Map<String, Object> statusFor(Integer computerId, Integer roomId, String error, long retryAfterSeconds) {
        ClassSession s = sessions.findFirstByRoomIdAndEndedAtIsNull(roomId).orElse(null);
        SessionParticipant p = s == null ? null
                : participants.findBySessionIdAndComputerIdAndLeftAtIsNull(s.getId(), computerId).stream().findFirst().orElse(null);
        return payload(s, p, error, retryAfterSeconds);
    }

    /** {state, session:{id,title,className,teacher}|null, student:{code,name}|null, error, retryAfterSeconds}. */
    Map<String, Object> payload(ClassSession s, SessionParticipant p, String error, long retryAfterSeconds) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("state", p == null ? "NONE" : p.getStatus());
        m.put("session", s == null ? null : sessionInfo(s));
        if (p == null) {
            m.put("student", null);
        } else {
            Map<String, Object> st = new LinkedHashMap<>();
            st.put("code", p.getStudentCode());
            st.put("name", p.getFullName());
            m.put("student", st);
        }
        m.put("error", error);
        m.put("retryAfterSeconds", retryAfterSeconds);
        return m;
    }

    private Map<String, Object> sessionInfo(ClassSession s) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", s.getId());
        m.put("title", s.getTitle());
        m.put("className", className(s.getClassId()));
        m.put("teacher", s.getStartedBy() == null ? null : users.findById(s.getStartedBy())
                .map(u -> u.getFullName() == null || u.getFullName().isBlank() ? u.getUsername() : u.getFullName()).orElse(null));
        return m;
    }

    // ================================================================== hook buổi học / máy

    /** Buổi vừa bắt đầu (trong lock phòng): mọi máy online của phòng nhận STUDENT_STATUS (NONE + session). */
    public void onSessionStarted(ClassSession s) {
        Map<String, Object> p = payload(s, null, null, 0);
        for (ClientSession cs : registry.inRoom(s.getRoomId())) cs.sendJson(Opcode.STUDENT_STATUS, p);
    }

    /**
     * Buổi vừa kết thúc (trong lock phòng): người còn ở máy → left_at = at; máy của phòng nhận session null;
     * /topic/rooms/{id}/participants rỗng.
     */
    public void onSessionEnded(ClassSession s, LocalDateTime at) {
        List<SessionParticipant> open = participants.findBySessionIdAndLeftAtIsNull(s.getId());
        for (SessionParticipant p : open) p.setLeftAt(at);
        if (!open.isEmpty()) participants.saveAll(open);
        Map<String, Object> p = payload(null, null, null, 0);
        for (ClientSession cs : registry.inRoom(s.getRoomId())) cs.sendJson(Opcode.STUDENT_STATUS, p);
        publishEvent(s.getRoomId(), s.getId(), List.of());
    }

    /** Máy bị chuyển khỏi phòng (AdminService.moveComputer – đang giữ lock phòng CŨ): người đang ở máy rời buổi. */
    public void onComputerLeavingRoom(Integer computerId, Integer roomId) {
        ClassSession s = sessions.findFirstByRoomIdAndEndedAtIsNull(roomId).orElse(null);
        if (s == null) return;
        List<SessionParticipant> open = participants.findBySessionIdAndComputerIdAndLeftAtIsNull(s.getId(), computerId);
        if (open.isEmpty()) return;
        LocalDateTime now = now();
        for (SessionParticipant p : open) p.setLeftAt(now);
        participants.saveAll(open);
        publishList(s);
    }

    // ================================================================== REST

    public List<ParticipantDto> list(Integer sessionId) {
        return toDtos(participants.findBySessionId(sessionId));
    }

    public List<ParticipantDto> admit(Integer sessionId, Integer participantId, Integer actorId) {
        return decide(sessionId, participantId, actorId, true);
    }

    public List<ParticipantDto> reject(Integer sessionId, Integer participantId, Integer actorId) {
        return decide(sessionId, participantId, actorId, false);
    }

    private List<ParticipantDto> decide(Integer sessionId, Integer participantId, Integer actorId, boolean admit) {
        ClassSession s0 = sessions.findById(sessionId)
                .orElseThrow(() -> ApiException.notFound("Không tìm thấy " + Terms.current().session() + " #" + sessionId));
        return roomLocks.call(s0.getRoomId(), () -> {
            ClassSession s = sessions.findById(sessionId).orElseThrow();
            SessionParticipant p = participants.findById(participantId).filter(x -> x.getSessionId().equals(sessionId))
                    .orElseThrow(() -> ApiException.notFound("Không tìm thấy người #" + participantId + " trong " + Terms.current().session()));
            if (!s.isActive()) throw ApiException.conflict("INVALID_STATE", Terms.current().Session() + " đã kết thúc");
            String from = p.getStatus();
            boolean allowed = admit ? !SessionParticipant.ADMITTED.equals(from) : !SessionParticipant.REJECTED.equals(from);
            if (!allowed) {
                throw ApiException.conflict("INVALID_STATE", admit ? "Người này đã được cho vào" : "Người này đã bị từ chối");
            }
            LocalDateTime now = now();
            p.setStatus(admit ? SessionParticipant.ADMITTED : SessionParticipant.REJECTED);
            p.setDecidedBy(actorId);
            if (admit && p.getAdmittedAt() == null) p.setAdmittedAt(now);
            p = participants.save(p);
            if (p.isAtMachine()) {
                ClientSession cs = registry.get(p.getComputerId());
                if (cs != null) cs.sendJson(Opcode.STUDENT_STATUS, payload(s, p, null, 0));
            }
            audit.log(actorId, p.getComputerId(), admit ? "PARTICIPANT_ADMIT" : "PARTICIPANT_REJECT",
                    "session=#" + s.getId() + ", " + p.getStudentCode() + " " + p.getFullName());
            return publishList(s);
        });
    }

    /** [đã vào (ADMITTED), đang chờ (PENDING còn ở máy)]. */
    public long[] counts(Integer sessionId) {
        long admitted = 0, pending = 0;
        for (SessionParticipant p : participants.findBySessionId(sessionId)) {
            if (SessionParticipant.ADMITTED.equals(p.getStatus())) admitted++;
            else if (SessionParticipant.PENDING.equals(p.getStatus()) && p.getLeftAt() == null) pending++;
        }
        return new long[]{admitted, pending};
    }

    public long rosterCount(Integer classId) {
        return classId == null ? 0 : students.countByClassId(classId);
    }

    public String className(Integer classId) {
        return classId == null ? null : classes.findById(classId).map(StudentClass::getName).orElse(null);
    }

    /**
     * Báo cáo (docs/03 14.5): 1 dòng / người trong danh sách lớp + 1 dòng / khách. null khi buổi không gắn lớp và không
     * có ai vào buổi. LATE = đã vào với admitted_at sau started_at + 15 phút. v1.13: ghi đè chuyên cần theo người
     * (student_attendance_overrides) áp cho người trong danh sách – RosterAttendanceCalculator.
     */
    public Roster roster(ClassSession s) {
        List<SessionParticipant> ps = participants.findBySessionId(s.getId());
        if (s.getClassId() == null && ps.isEmpty()) return null;
        List<Student> roster = s.getClassId() == null ? List.of() : students.findByClassIdOrderByStudentCodeAsc(s.getClassId());
        Map<String, SessionParticipant> byCode = new HashMap<>();
        ps.forEach(p -> byCode.put(p.getStudentCode().toUpperCase(Locale.ROOT), p));
        Map<String, StudentAttendanceOverride> ovs = new HashMap<>();
        if (studentOverrides != null && s.getClassId() != null) {
            studentOverrides.findBySessionId(s.getId()).forEach(o -> ovs.put(o.getStudentCode().toUpperCase(Locale.ROOT), o));
        }
        Map<Integer, String> names = computerNames(ps);

        List<RosterRow> rows = new ArrayList<>();
        Set<String> rosterCodes = new HashSet<>();
        long present = 0, late = 0, absent = 0, guests = 0, pending = 0, rejected = 0, excused = 0;
        for (Student st : roster) {
            String code = st.getStudentCode().toUpperCase(Locale.ROOT);
            rosterCodes.add(code);
            SessionParticipant p = byCode.get(code);
            RosterAttendanceCalculator.Cell cell = RosterAttendanceCalculator.reportCell(p, s.getStartedAt(), ovs.get(code));
            switch (cell.status()) {
                case "PRESENT" -> present++;
                case "LATE" -> { present++; late++; }
                case "PENDING" -> pending++;
                case "REJECTED" -> rejected++;
                case "EXCUSED" -> excused++;
                default -> absent++;
            }
            if (p == null) {
                rows.add(new RosterRow(st.getStudentCode(), st.getFullName(), true, false, cell.status(), null, null, null, null,
                        cell.autoStatus(), cell.overridden(), cell.note()));
            } else {
                rows.add(row(p, st.getFullName(), true, cell, names));
            }
        }
        List<SessionParticipant> guestList = ps.stream().filter(p -> !rosterCodes.contains(p.getStudentCode().toUpperCase(Locale.ROOT)))
                .sorted(Comparator.comparing(SessionParticipant::getStudentCode)).toList();
        for (SessionParticipant p : guestList) {
            RosterAttendanceCalculator.Cell cell = RosterAttendanceCalculator.reportCell(p, s.getStartedAt(), null);
            switch (cell.status()) {
                case "PRESENT", "LATE" -> guests++;
                case "PENDING" -> pending++;
                case "REJECTED" -> rejected++;
                default -> { }
            }
            rows.add(row(p, p.getFullName(), false, cell, names));
        }
        return new Roster(new RosterSummary(roster.size(), present, late, absent, guests, pending, rejected, excused), rows);
    }

    private static RosterRow row(SessionParticipant p, String name, boolean inRoster, RosterAttendanceCalculator.Cell cell,
                                 Map<Integer, String> names) {
        return new RosterRow(p.getStudentCode(), name, inRoster, p.isVerified(), cell.status(),
                p.getComputerId() == null ? null : names.get(p.getComputerId()), p.getJoinedAt(), p.getAdmittedAt(), p.getLeftAt(),
                cell.autoStatus(), cell.overridden(), cell.note());
    }

    // ================================================================== helpers

    /** Đẩy danh sách đầy đủ lên /topic/rooms/{roomId}/participants. @return danh sách đã đẩy. */
    private List<ParticipantDto> publishList(ClassSession s) {
        List<ParticipantDto> list = list(s.getId());
        publishEvent(s.getRoomId(), s.getId(), list);
        return list;
    }

    private void publishEvent(Integer roomId, Integer sessionId, List<ParticipantDto> list) {
        Map<String, Object> ev = new LinkedHashMap<>();
        ev.put("sessionId", sessionId);
        ev.put("participants", list);
        publisher.send("/topic/rooms/" + roomId + "/participants", roomId, ev);
    }

    /** PENDING trước, rồi theo giờ vào. */
    List<ParticipantDto> toDtos(List<SessionParticipant> ps) {
        Map<Integer, String> names = computerNames(ps);
        Set<Integer> deciders = ps.stream().map(SessionParticipant::getDecidedBy).filter(Objects::nonNull).collect(Collectors.toSet());
        Map<Integer, String> usernames = deciders.isEmpty() ? Map.of()
                : users.findAllById(deciders).stream().collect(Collectors.toMap(User::getId, User::getUsername));
        return ps.stream()
                .sorted(Comparator.comparing((SessionParticipant p) -> !SessionParticipant.PENDING.equals(p.getStatus()))
                        .thenComparing(SessionParticipant::getJoinedAt, Comparator.nullsLast(Comparator.naturalOrder()))
                        .thenComparing(SessionParticipant::getId, Comparator.nullsLast(Comparator.naturalOrder())))
                .map(p -> new ParticipantDto(p.getId(), p.getStudentCode(), p.getFullName(), p.getStatus(), p.isInRoster(),
                        p.isVerified(), p.getComputerId(), p.getComputerId() == null ? null : names.get(p.getComputerId()),
                        p.getJoinedAt(), p.getAdmittedAt(), p.getDecidedBy() == null ? null : usernames.get(p.getDecidedBy()),
                        p.getLeftAt()))
                .toList();
    }

    private Map<Integer, String> computerNames(List<SessionParticipant> ps) {
        Set<Integer> ids = ps.stream().map(SessionParticipant::getComputerId).filter(Objects::nonNull).collect(Collectors.toSet());
        if (ids.isEmpty()) return Map.of();
        Map<Integer, String> m = new HashMap<>();
        computers.findAllById(ids).forEach(c -> m.put(c.getId(), c.getComputerName()));
        return m;
    }

    private static String text(JsonNode n, String field) {
        JsonNode v = n == null ? null : n.get(field);
        return v != null && v.isTextual() ? v.asText() : "";
    }
}
