package vn.edu.vku.labmaster.service;

import jakarta.annotation.PostConstruct;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.PageRequest;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import vn.edu.vku.labmaster.dto.ApiException;
import vn.edu.vku.labmaster.dto.SessionDtos.*;
import vn.edu.vku.labmaster.entity.*;
import vn.edu.vku.labmaster.repository.*;
import vn.edu.vku.labmaster.tcp.ClientSession;
import vn.edu.vku.labmaster.tcp.SessionRegistry;
import vn.edu.vku.labmaster.websocket.ComputerStatusPublisher;

import java.time.Clock;
import java.time.Duration;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.stream.Collectors;

/**
 * Buổi học + điểm danh + báo cáo cuối buổi (v1.6 – F4).
 *
 * <p>Điểm danh theo interval: máy handshake (StateRestorer, trong lock phòng) → mở interval của bản ghi
 * (buổi, máy, tài khoản Windows); máy ngắt kết nối / đổi phòng / buổi kết thúc → cộng dồn {@code online_seconds} và đóng.
 * Mọi thay đổi interval của một phòng chạy trong lock của phòng đó. Server khởi động lại: interval còn mở từ lần chạy
 * trước được đóng ở {@code last_seen} (heartbeat cập nhật tối đa 60 s / lần) – không cộng thời gian Server tắt.
 */
@Service
public class ClassSessionService {

    private static final Logger log = LoggerFactory.getLogger(ClassSessionService.class);
    public static final Duration LATE_AFTER = Duration.ofMinutes(15);
    public static final Duration MAX_DURATION = Duration.ofHours(12);
    static final long TOUCH_INTERVAL_MS = 60_000;
    static final int REPORT_LIMIT = 2000;
    private static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("dd/MM");

    private final ClassSessionRepository sessions;
    private final AttendanceRecordRepository records;
    private final ComputerRepository computers;
    private final ComputerRoomRepository rooms;
    private final UserRepository users;
    private final SessionRegistry registry;
    private final RoomLocks roomLocks;
    private final ComputerStatusPublisher publisher;
    private final AuditService audit;
    private final ResourceAlertRepository alerts;
    private final ExamViolationRepository violations;
    private final ExamRepository exams;
    private final AppBlockEventRepository appBlocks;
    private final AuditLogRepository auditLogs;
    private final AttendanceOverrideRepository overrides;
    private Clock clock = Clock.systemDefaultZone();
    private ParticipantService participants;
    private HandService hands;
    private MessageService messages;

    /** v1.11 (setter): kết thúc buổi → hạ hết tay (SESSION_END); báo cáo thêm communication. null (test cũ) → bỏ qua. */
    @org.springframework.beans.factory.annotation.Autowired
    public void setV111(HandService hands, MessageService messages) {
        this.hands = hands;
        this.messages = messages;
    }

    /** v1.8 (setter): danh sách lớp, mã phòng, phòng chờ. null (unit test cũ) → các trường v1.8 rỗng. */
    @org.springframework.beans.factory.annotation.Autowired
    public void setV18(ParticipantService participants) {
        this.participants = participants;
    }

    private ActivityLog activity;
    private AppUsageReportService appUsage;

    /** v1.13 (setter – giữ constructor): báo cáo thêm topApps. null (test cũ) → []. */
    @org.springframework.beans.factory.annotation.Autowired
    public void setV113(AppUsageReportService appUsage) {
        this.appUsage = appUsage;
    }

    private List<vn.edu.vku.labmaster.dto.ClassReportDtos.AppUsageApp> topApps(ClassSession s, LocalDateTime to) {
        if (appUsage == null) return List.of();
        try {
            return List.copyOf(AppUsageReport.top(appUsage.forSession(s, to), AppUsageReport.TOP_APPS));
        } catch (Exception e) {
            log.warn("Báo cáo buổi #{}: không tính được topApps: {}", s.getId(), e.toString());
            return List.of();
        }
    }

    /** v1.12 (setter – giữ test cũ): buổi đang mở của phòng (session_id, tách đoạn ứng dụng khi đổi buổi) vào dòng thời gian của máy (docs/05 Mục 12). */
    @org.springframework.beans.factory.annotation.Autowired
    public void setV112(ActivityLog activity) {
        this.activity = activity;
    }

    public ClassSessionService(ClassSessionRepository sessions, AttendanceRecordRepository records, ComputerRepository computers,
                               ComputerRoomRepository rooms, UserRepository users, SessionRegistry registry,
                               RoomLocks roomLocks, ComputerStatusPublisher publisher, AuditService audit,
                               ResourceAlertRepository alerts, ExamViolationRepository violations, ExamRepository exams,
                               AppBlockEventRepository appBlocks, AuditLogRepository auditLogs,
                               AttendanceOverrideRepository overrides) {
        this.sessions = sessions;
        this.records = records;
        this.computers = computers;
        this.rooms = rooms;
        this.users = users;
        this.registry = registry;
        this.roomLocks = roomLocks;
        this.publisher = publisher;
        this.audit = audit;
        this.alerts = alerts;
        this.violations = violations;
        this.exams = exams;
        this.appBlocks = appBlocks;
        this.auditLogs = auditLogs;
        this.overrides = overrides;
    }

    void setClock(Clock clock) {
        this.clock = clock;
    }

    private LocalDateTime now() {
        return LocalDateTime.now(clock).truncatedTo(ChronoUnit.MICROS);
    }

    // ------------------------------------------------------------------ bắt đầu / kết thúc

    /** @return buổi mới (409 INVALID_STATE nếu phòng đang có buổi). Ghi điểm danh cho mọi máy đang online của phòng. */
    public SessionDto start(Integer roomId, String title, Integer actorId, String auditSuffix) {
        return start(roomId, title, null, actorId, auditSuffix);
    }

    /**
     * v1.8: classId (tùy chọn – quyền với lớp đã được kiểm tra ở controller) + sinh mã phòng 6 ký tự duy nhất trong các
     * buổi đang mở; mọi máy online của phòng nhận STUDENT_STATUS.
     */
    public SessionDto start(Integer roomId, String title, Integer classId, Integer actorId, String auditSuffix) {
        ComputerRoom room = rooms.findById(roomId).orElseThrow(() -> ApiException.notFound("Phòng máy " + roomId + " không tồn tại"));
        String t = title == null ? "" : title.trim();
        if (t.isEmpty()) t = defaultTitle(room);
        if (t.length() > 150) throw ApiException.badRequest("Tiêu đề " + vn.edu.vku.labmaster.service.Terms.current().session() + " tối đa 150 ký tự");
        final String finalTitle = t;
        ClassSession created = roomLocks.call(roomId, () -> {
            sessions.findFirstByRoomIdAndEndedAtIsNull(roomId).ifPresent(a -> {
                throw ApiException.conflict("INVALID_STATE", "Phòng đang có " + vn.edu.vku.labmaster.service.Terms.current().session() + " \"" + a.getTitle() + "\" – hãy kết thúc trước");
            });
            ClassSession s;
            try {
                ClassSession fresh = new ClassSession(roomId, finalTitle, actorId, now());
                fresh.setClassId(classId);
                fresh.setRoomCode(uniqueRoomCode());
                s = sessions.saveAndFlush(fresh);
            } catch (DataIntegrityViolationException e) {
                throw ApiException.conflict("INVALID_STATE", "Phòng đang có " + vn.edu.vku.labmaster.service.Terms.current().session() + " khác");
            }
            LocalDateTime now = s.getStartedAt();
            for (ClientSession cs : registry.inRoom(roomId)) {
                Computer c = computers.findById(cs.computerId()).orElse(null);
                if (c != null) openInterval(s.getId(), c, now);
            }
            if (participants != null) participants.onSessionStarted(s);
            return s;
        });
        audit.log(actorId, null, "SESSION_START", "roomId=" + roomId + ", sessionId=" + created.getId() + ", title=" + finalTitle
                + (classId == null ? "" : ", class=#" + classId) + (auditSuffix == null ? "" : ", " + auditSuffix));
        log.info("Bắt đầu buổi học #{} '{}' phòng {}", created.getId(), finalTitle, roomId);
        if (activity != null) activity.sessionChanged(roomId, created.getId());
        SessionDto dto = toDto(created);
        publish(roomId, created, dto);
        return dto;
    }

    public SessionDto end(Integer sessionId, Integer actorId, String auditSuffix) {
        ClassSession s = require(sessionId);
        return endAt(s, actorId, now(), auditSuffix == null ? null : auditSuffix, true);
    }

    /** Lịch END_SESSION: kết thúc buổi đang mở của phòng (không có → 409). */
    public SessionDto endActive(Integer roomId, Integer actorId, String auditSuffix) {
        ClassSession s = sessions.findFirstByRoomIdAndEndedAtIsNull(roomId)
                .orElseThrow(() -> ApiException.conflict("INVALID_STATE", "Phòng không có " + vn.edu.vku.labmaster.service.Terms.current().session() + " đang mở"));
        return endAt(s, actorId, now(), auditSuffix, true);
    }

    private SessionDto endAt(ClassSession s, Integer actorId, LocalDateTime at, String auditSuffix, boolean strict) {
        Integer roomId = s.getRoomId();
        ClassSession ended = roomLocks.call(roomId, () -> {
            if (sessions.markEnded(s.getId(), actorId, at) == 0) {
                if (strict) throw ApiException.conflict("INVALID_STATE", vn.edu.vku.labmaster.service.Terms.current().Session() + " đã kết thúc");
                return null;
            }
            sessions.clearRoomCode(s.getId()); // v1.8: mã phòng hết hạn
            List<AttendanceRecord> open = records.findOpenBySession(s.getId());
            for (AttendanceRecord r : open) r.close(at);
            if (!open.isEmpty()) records.saveAll(open);
            ClassSession e = require(s.getId());
            if (participants != null) participants.onSessionEnded(e, at);
            if (hands != null) hands.onSessionEnded(roomId, at); // v1.11
            return e;
        });
        if (ended == null) return toDto(require(s.getId()));
        if (activity != null) activity.sessionChanged(roomId, null);
        audit.log(actorId, null, "SESSION_END", "roomId=" + roomId + ", sessionId=" + s.getId()
                + (actorId == null && auditSuffix == null ? ", AUTO" : "") + (auditSuffix == null ? "" : ", " + auditSuffix));
        log.info("Kết thúc buổi học #{} phòng {}", s.getId(), roomId);
        SessionDto dto = toDto(ended);
        publish(roomId, null, dto);
        return dto;
    }

    /** v1.8: đổi mã phòng của buổi đang mở (đã kết thúc → 409). Không gửi STUDENT_STATUS (docs/01 0x0081). */
    public SessionDto rotateRoomCode(Integer sessionId, Integer actorId) {
        ClassSession s = require(sessionId);
        ClassSession updated = roomLocks.call(s.getRoomId(), () -> {
            ClassSession cur = require(sessionId);
            if (!cur.isActive()) throw ApiException.conflict("INVALID_STATE", Terms.current().Session() + " đã kết thúc");
            cur.setRoomCode(uniqueRoomCode());
            return sessions.saveAndFlush(cur);
        });
        audit.log(actorId, null, "ROOM_CODE_ROTATE", "roomId=" + s.getRoomId() + ", sessionId=" + sessionId);
        SessionDto dto = toDto(updated);
        publish(s.getRoomId(), updated, dto);
        return dto;
    }

    /** 6 ký tự từ RosterCodes.ALPHABET, chưa có buổi đang mở nào dùng (unique index phần chặn nốt trường hợp đua). */
    String uniqueRoomCode() {
        for (int i = 0; i < 50; i++) {
            String code = RosterCodes.random(RosterCodes.ROOM_CODE_LEN);
            if (!sessions.existsByRoomCode(code)) return code;
        }
        throw new IllegalStateException("Không sinh được mã phòng duy nhất");
    }

    /** Buổi mở quá 12 giờ (quên bấm Kết thúc) → tự kết thúc ở started_at + 12h. */
    @Scheduled(fixedDelay = 60_000, initialDelay = 60_000)
    public void autoEndStale() {
        try {
            LocalDateTime now = now();
            for (ClassSession s : sessions.findByEndedAtIsNull()) {
                LocalDateTime limit = s.getStartedAt().plus(MAX_DURATION);
                if (now.isAfter(limit)) {
                    endAt(s, null, limit, null, false);
                    log.warn("Tự kết thúc buổi học #{} (mở quá {} giờ)", s.getId(), MAX_DURATION.toHours());
                }
            }
        } catch (Exception e) {
            log.error("Lỗi job tự kết thúc buổi học: {}", e.toString());
        }
    }

    /** Khởi động Server (trước khi mở cổng TCP): đóng interval còn mở của lần chạy trước ở last_seen. */
    @PostConstruct
    public void recoverAfterRestart() {
        try {
            List<AttendanceRecord> open = records.findAllOpen();
            for (AttendanceRecord r : open) r.close(r.getLastSeen());
            if (!open.isEmpty()) {
                records.saveAll(open);
                log.info("Đóng {} interval điểm danh còn mở từ lần chạy trước (ở last_seen)", open.size());
            }
        } catch (Exception e) {
            log.error("Không đóng được interval điểm danh cũ: {}", e.toString());
        }
    }

    // ------------------------------------------------------------------ hook TCP

    /**
     * Máy vừa handshake / vừa chuyển sang phòng hiện tại (StateRestorer – ĐANG giữ lock phòng của máy).
     * Đóng mọi interval còn mở của máy (phiên cũ bị thay thế, phòng cũ) rồi mở interval trong buổi đang mở của phòng.
     */
    public void onComputerOnline(Computer c) {
        try {
            LocalDateTime now = now();
            Set<Integer> touched = closeOpen(c.getId(), now);
            Optional<ClassSession> active = sessions.findFirstByRoomIdAndEndedAtIsNull(c.getRoomId());
            active.ifPresent(s -> {
                openInterval(s.getId(), c, now);
                touched.add(s.getId());
            });
            publishTouched(touched);
        } catch (Exception e) {
            log.warn("Điểm danh: không ghi được máy {} online: {}", c.getComputerName(), e.toString());
        }
    }

    /** Máy ngắt kết nối (đường dọn phiên của ComputerService, trong lock phòng). */
    public void onComputerOffline(Integer computerId) {
        try {
            publishTouched(closeOpen(computerId, now()));
        } catch (Exception e) {
            log.warn("Điểm danh: không đóng được interval máy #{}: {}", computerId, e.toString());
        }
    }

    /** PING: cập nhật last_seen của interval đang mở, tối đa 1 lần / 60 s / phiên. */
    public void onHeartbeat(ClientSession s) {
        long nowMs = System.currentTimeMillis();
        if (s.computerId() == null || nowMs - s.lastAttendanceTouchMs() < TOUCH_INTERVAL_MS) return;
        s.setLastAttendanceTouchMs(nowMs);
        try {
            records.touchOpen(s.computerId(), now());
        } catch (Exception e) {
            log.debug("Điểm danh: touch lỗi {}", e.toString());
        }
    }

    /** @return id các buổi có interval vừa bị đóng. */
    private Set<Integer> closeOpen(Integer computerId, LocalDateTime now) {
        Set<Integer> touched = new LinkedHashSet<>();
        List<AttendanceRecord> open = records.findOpenByComputer(computerId);
        for (AttendanceRecord r : open) {
            r.close(now);
            touched.add(r.getSessionId());
        }
        if (!open.isEmpty()) records.saveAll(open);
        return touched;
    }

    /** Upsert (buổi, máy, windowsUser): bản ghi có rồi → mở lại interval; chưa có → tạo mới. */
    private void openInterval(Integer sessionId, Computer c, LocalDateTime now) {
        String wu = normalizeUser(c.getWindowsUser());
        AttendanceRecord r = records.findBySessionIdAndComputerIdAndWindowsUser(sessionId, c.getId(), wu).orElse(null);
        if (r == null) r = new AttendanceRecord(sessionId, c.getId(), wu, now);
        else r.open(now);
        records.save(r);
    }

    static String normalizeUser(String wu) {
        if (wu == null) return "";
        String t = wu.trim();
        return t.length() > 100 ? t.substring(0, 100) : t;
    }

    // ------------------------------------------------------------------ đọc

    public ClassSession require(Integer id) {
        return sessions.findById(id).orElseThrow(() -> ApiException.notFound("Không tìm thấy " + vn.edu.vku.labmaster.service.Terms.current().session() + " #" + id));
    }

    public Optional<SessionDto> active(Integer roomId) {
        return sessions.findFirstByRoomIdAndEndedAtIsNull(roomId).map(this::toDto);
    }

    public List<SessionDto> list(Integer roomId, int limit) {
        int lim = Math.max(1, Math.min(limit, 200));
        return sessions.findByRoomIdOrderByStartedAtDescIdDesc(roomId, PageRequest.of(0, lim)).stream().map(this::toDto).toList();
    }

    public Report report(Integer sessionId) {
        ClassSession s = require(sessionId);
        SessionDto dto = toDto(s);
        LocalDateTime from = s.getStartedAt();
        LocalDateTime to = s.getEndedAt() != null ? s.getEndedAt() : now();
        LocalDateTime lateAfter = from.plus(LATE_AFTER);

        List<Computer> roomComputers = computers.findByRoomIdOrderByComputerNameAsc(s.getRoomId());
        List<AttendanceRecord> recs = records.findBySessionIdOrderByComputerIdAscFirstSeenAsc(s.getId());
        Set<Integer> ids = new LinkedHashSet<>();
        roomComputers.forEach(c -> ids.add(c.getId()));
        recs.forEach(r -> ids.add(r.getComputerId()));
        Map<Integer, Computer> byId = new HashMap<>();
        roomComputers.forEach(c -> byId.put(c.getId(), c));
        List<Integer> missing = ids.stream().filter(i -> !byId.containsKey(i)).toList();
        if (!missing.isEmpty()) computers.findAllById(missing).forEach(c -> byId.put(c.getId(), c));

        List<AttendanceRow> rows = new ArrayList<>();
        Map<Integer, LocalDateTime> earliest = new HashMap<>();
        for (AttendanceRecord r : recs) {
            Computer c = byId.get(r.getComputerId());
            boolean late = r.getFirstSeen().isAfter(lateAfter);
            earliest.merge(r.getComputerId(), r.getFirstSeen(), (a, b) -> a.isBefore(b) ? a : b);
            String auto = late ? "LATE" : "PRESENT";
            rows.add(new AttendanceRow(r.getComputerId(), c == null ? "#" + r.getComputerId() : c.getComputerName(),
                    c == null ? null : c.getIpAddress(), seat(c), r.getWindowsUser(), auto,
                    r.getFirstSeen(), r.getLastSeen(), Math.round(r.onlineSecondsAt(to) / 60.0),
                    r.isOnline() && s.isActive(), auto, false, null, null, null));
        }
        for (Computer c : roomComputers) {
            if (earliest.containsKey(c.getId())) continue;
            rows.add(new AttendanceRow(c.getId(), c.getComputerName(), c.getIpAddress(), seat(c), null, "ABSENT",
                    null, null, 0, false, "ABSENT", false, null, null, null));
        }
        rows = applyOverrides(rows, overrides.findBySessionId(s.getId()));
        rows.sort(Comparator.comparing(AttendanceRow::computerName, String.CASE_INSENSITIVE_ORDER)
                .thenComparing(AttendanceRow::firstSeen, Comparator.nullsLast(Comparator.naturalOrder())));
        if (rows.size() > REPORT_LIMIT) rows = rows.subList(0, REPORT_LIMIT);
        long[] att = countAttendance(rows);

        PageRequest page = PageRequest.of(0, REPORT_LIMIT);
        List<Integer> idList = ids.isEmpty() ? List.of(-1) : new ArrayList<>(ids);
        List<AlertRow> alertRows = alerts.findForComputersBetween(idList, from, to, page).stream()
                .map(a -> new AlertRow(a.getStartedAt(), name(byId, a.getComputerId()), a.getMetric().name(), a.getPeakPercent(),
                        a.getStatus().name())).toList();

        List<ExamViolation> vs = violations.findInRoomBetween(s.getRoomId(), from, to, page);
        Map<Integer, String> examTitles = exams.findAllById(vs.stream().map(ExamViolation::getExamId).collect(Collectors.toSet()))
                .stream().collect(Collectors.toMap(Exam::getId, Exam::getTitle));
        List<Integer> extra = vs.stream().map(ExamViolation::getComputerId).filter(i -> !byId.containsKey(i)).distinct().toList();
        if (!extra.isEmpty()) computers.findAllById(extra).forEach(c -> byId.put(c.getId(), c));
        List<ViolationRow> violationRows = vs.stream().map(v -> new ViolationRow(v.getDetectedAt(), name(byId, v.getComputerId()),
                examTitles.get(v.getExamId()), v.getViolationType().name(), v.getDetails())).toList();

        List<AppBlockRow> blockRows = appBlocks.findInRoomBetween(s.getRoomId(), from, to, page).stream()
                .map(b -> new AppBlockRow(b.getCreatedAt(), name(byId, b.getComputerId()), b.getProcessName(), b.getWindowTitle(),
                        b.getAction().name())).toList();

        String pattern = "(^|[^0-9A-Za-z_])roomId=" + s.getRoomId() + "([^0-9]|$)";
        List<AuditLog> logs = auditLogs.findRoomActivity(idList, pattern, from, to, REPORT_LIMIT);
        Map<Integer, String> usernames = users.findAllById(logs.stream().map(AuditLog::getUserId).filter(Objects::nonNull)
                .collect(Collectors.toSet())).stream().collect(Collectors.toMap(User::getId, User::getUsername));
        List<CommandRow> commandRows = logs.stream().map(l -> new CommandRow(l.getCreatedAt(),
                l.getUserId() == null ? "Hệ thống" : usernames.getOrDefault(l.getUserId(), "#" + l.getUserId()), l.getAction(),
                l.getTargetComputerId() == null ? "Cả phòng" : name(byId, l.getTargetComputerId()), l.getDetails())).toList();

        Summary summary = new Summary(roomComputers.size(), att[0], att[2], att[1], alertRows.size(),
                violationRows.size(), blockRows.size(), commandRows.size(), att[3]);
        return new Report(dto, summary, rows, alertRows, violationRows, blockRows, commandRows,
                participants == null ? null : participants.roster(s),
                messages == null ? null : messages.communication(s, to), // v1.11 – 16.5
                topApps(s, to)); // v1.13 – 18.5
    }

    // ------------------------------------------------------------------ v1.7: sửa tay điểm danh

    static final Set<String> EDIT_STATUSES = Set.of("PRESENT", "LATE", "ABSENT", "EXCUSED");

    /**
     * Người quản lý đổi trạng thái 1 dòng điểm danh (vd. "Vắng" → "Vắng có phép" khi người dùng xin nghỉ qua mail).
     * status null / "AUTO" = bỏ sửa tay. Dòng phải có trong báo cáo: bản ghi (máy, tài khoản Windows) của buổi, hoặc dòng
     * "Vắng" tự động (windowsUser rỗng, máy thuộc phòng, không có bản ghi). Audit EDIT_ATTENDANCE. @return báo cáo mới.
     */
    public Report editAttendance(Integer sessionId, AttendanceEditRequest req, Integer actorId) {
        ClassSession s = require(sessionId);
        if (req == null || req.computerId() == null) throw ApiException.badRequest("Thiếu máy cần sửa điểm danh");
        Integer cid = req.computerId();
        String winUser = req.windowsUser() == null ? "" : req.windowsUser().trim();
        String status = req.status() == null || req.status().isBlank() ? "AUTO" : req.status().trim().toUpperCase(Locale.ROOT);
        if (!"AUTO".equals(status) && !EDIT_STATUSES.contains(status)) {
            throw ApiException.badRequest("Trạng thái điểm danh không hợp lệ: " + req.status());
        }
        String note = req.note() == null || req.note().isBlank() ? null : req.note().trim();
        if (note != null && note.length() > 200) throw ApiException.badRequest("Ghi chú tối đa 200 ký tự");

        roomLocks.run(s.getRoomId(), () -> {
            List<AttendanceRecord> recs = records.findBySessionIdOrderByComputerIdAscFirstSeenAsc(s.getId());
            boolean hasRecord = recs.stream().anyMatch(r -> r.getComputerId().equals(cid) && r.getWindowsUser().equals(winUser));
            Optional<Computer> comp = computers.findById(cid);
            boolean absentRow = winUser.isEmpty() && recs.stream().noneMatch(r -> r.getComputerId().equals(cid))
                    && comp.map(c -> Objects.equals(c.getRoomId(), s.getRoomId())).orElse(false);
            if (!hasRecord && !absentRow) {
                throw ApiException.badRequest("Không có dòng điểm danh này trong " + Terms.current().session());
            }
            Optional<AttendanceOverride> cur = overrides.findBySessionIdAndComputerIdAndWindowsUser(s.getId(), cid, winUser);
            // trạng thái trước khi sửa: sửa tay đang có, hoặc trạng thái tự động (trễ theo lần vào sớm nhất của máy)
            String auto = absentRow ? "ABSENT" : recs.stream().filter(r -> r.getComputerId().equals(cid))
                    .map(AttendanceRecord::getFirstSeen).min(Comparator.naturalOrder())
                    .map(t -> t.isAfter(s.getStartedAt().plus(LATE_AFTER)) ? "LATE" : "PRESENT").orElse("ABSENT");
            String before = cur.map(AttendanceOverride::getStatus).orElse(auto);
            if ("AUTO".equals(status)) {
                cur.ifPresent(overrides::delete);
            } else {
                AttendanceOverride o = cur.orElseGet(() -> new AttendanceOverride(s.getId(), cid, winUser));
                o.setStatus(status);
                o.setNote(note);
                o.setUpdatedBy(actorId);
                o.setUpdatedAt(now());
                overrides.save(o);
            }
            String who = winUser.isEmpty() ? "" : ", user=" + winUser;
            audit.log(actorId, cid, "EDIT_ATTENDANCE", "session=#" + s.getId() + who + ", " + before + " -> " + status
                    + (note == null ? "" : ", note=" + note));
            if (s.isActive()) publish(s.getRoomId(), s, toDto(s));
        });
        return report(sessionId);
    }

    /** Áp sửa tay lên dòng báo cáo (khóa = máy + tài khoản Windows, dòng "Vắng" = ""). */
    List<AttendanceRow> applyOverrides(List<AttendanceRow> rows, List<AttendanceOverride> ovs) {
        if (ovs.isEmpty()) return rows;
        Map<String, AttendanceOverride> byKey = new HashMap<>();
        for (AttendanceOverride o : ovs) byKey.put(o.getComputerId() + ":" + o.getWindowsUser(), o);
        Map<Integer, String> names = users.findAllById(ovs.stream().map(AttendanceOverride::getUpdatedBy).filter(Objects::nonNull)
                .collect(Collectors.toSet())).stream().collect(Collectors.toMap(User::getId, User::getUsername));
        List<AttendanceRow> out = new ArrayList<>(rows.size());
        for (AttendanceRow r : rows) {
            AttendanceOverride o = byKey.get(r.computerId() + ":" + (r.windowsUser() == null ? "" : r.windowsUser()));
            out.add(o == null ? r : new AttendanceRow(r.computerId(), r.computerName(), r.ipAddress(), r.seat(), r.windowsUser(),
                    o.getStatus(), r.firstSeen(), r.lastSeen(), r.onlineMinutes(), r.online(), r.autoStatus(), true, o.getNote(),
                    o.getUpdatedBy() == null ? null : names.get(o.getUpdatedBy()), o.getUpdatedAt()));
        }
        return out;
    }

    /**
     * Đếm theo máy từ trạng thái cuối: [có mặt (gồm trễ), trễ, vắng, vắng có phép]. Máy có ≥ 1 dòng PRESENT/LATE = có mặt
     * (trễ nếu không dòng nào PRESENT); không có mặt mà có dòng EXCUSED = vắng có phép; còn lại = vắng.
     */
    static long[] countAttendance(List<AttendanceRow> rows) {
        Map<Integer, Set<String>> byMachine = new LinkedHashMap<>();
        for (AttendanceRow r : rows) byMachine.computeIfAbsent(r.computerId(), k -> new HashSet<>()).add(r.status());
        long present = 0, late = 0, absent = 0, excused = 0;
        for (Set<String> st : byMachine.values()) {
            if (st.contains("PRESENT") || st.contains("LATE")) {
                present++;
                if (!st.contains("PRESENT")) late++;
            } else if (st.contains("EXCUSED")) {
                excused++;
            } else {
                absent++;
            }
        }
        return new long[]{present, late, absent, excused};
    }

    /** Số máy có mặt của buổi (thanh phiên / danh sách): như countPresent nhưng tính cả sửa tay. */
    long presentCount(Integer sessionId) {
        List<AttendanceOverride> ovs = overrides.findBySessionId(sessionId);
        if (ovs.isEmpty()) return records.countPresent(sessionId);
        Map<String, String> st = new HashMap<>();
        for (AttendanceOverride o : ovs) st.put(o.getComputerId() + ":" + o.getWindowsUser(), o.getStatus());
        List<AttendanceRecord> recs = records.findBySessionIdOrderByComputerIdAscFirstSeenAsc(sessionId);
        Set<String> recKeys = new HashSet<>();
        Set<Integer> present = new HashSet<>();
        for (AttendanceRecord r : recs) {
            String k = r.getComputerId() + ":" + r.getWindowsUser();
            recKeys.add(k);
            String f = st.getOrDefault(k, "PRESENT");
            if ("PRESENT".equals(f) || "LATE".equals(f)) present.add(r.getComputerId());
        }
        for (AttendanceOverride o : ovs) {
            String k = o.getComputerId() + ":" + o.getWindowsUser();
            if (!recKeys.contains(k) && ("PRESENT".equals(o.getStatus()) || "LATE".equals(o.getStatus()))) present.add(o.getComputerId());
        }
        return present.size();
    }

    // ------------------------------------------------------------------ helpers

    /** "B3" = hàng thứ 2 (B), cột thứ 3. Chưa xếp chỗ → null. */
    static String seat(Computer c) {
        if (c == null || c.getSeatRow() == null || c.getSeatCol() == null) return null;
        return rowLabel(c.getSeatRow()) + (c.getSeatCol() + 1);
    }

    static String rowLabel(int row) {
        return row < 26 ? String.valueOf((char) ('A' + row)) : "R" + (row + 1);
    }

    private static String name(Map<Integer, Computer> byId, Integer id) {
        Computer c = byId.get(id);
        return c == null ? "#" + id : c.getComputerName();
    }

    private String defaultTitle(ComputerRoom room) {
        return "Thực hành " + room.getRoomName() + " – " + LocalDateTime.now(clock).format(DAY);
    }

    SessionDto toDto(ClassSession s) {
        String roomName = rooms.findById(s.getRoomId()).map(ComputerRoom::getRoomName).orElse(null);
        LocalDateTime end = s.getEndedAt() != null ? s.getEndedAt() : now();
        long minutes = Math.max(0, Duration.between(s.getStartedAt(), end).toMinutes());
        long[] pc = participants == null ? new long[]{0, 0} : participants.counts(s.getId());
        return new SessionDto(s.getId(), s.getRoomId(), roomName, s.getTitle(), s.getStartedAt(), s.getEndedAt(),
                username(s.getStartedBy()), username(s.getEndedBy()), minutes,
                presentCount(s.getId()), s.isActive() ? records.countOnline(s.getId()) : 0,
                computers.countByRoomId(s.getRoomId()), s.getClassId(),
                participants == null ? null : participants.className(s.getClassId()),
                s.isActive() ? RosterCodes.display(s.getRoomCode()) : null, pc[0], pc[1],
                participants == null ? 0 : participants.rosterCount(s.getClassId()));
    }

    private String username(Integer id) {
        return id == null ? null : users.findById(id).map(User::getUsername).orElse(null);
    }

    private void publishTouched(Set<Integer> sessionIds) {
        for (Integer id : sessionIds) {
            sessions.findById(id).filter(ClassSession::isActive).ifPresent(s -> publish(s.getRoomId(), s, toDto(s)));
        }
    }

    /** /topic/rooms/{id}/session: {active, roomId, session, presentCount, onlineCount, totalComputers}. */
    private void publish(Integer roomId, ClassSession activeSession, SessionDto dto) {
        Map<String, Object> ev = new LinkedHashMap<>();
        ev.put("active", activeSession != null);
        ev.put("roomId", roomId);
        ev.put("session", dto);
        ev.put("presentCount", dto.presentCount());
        ev.put("onlineCount", dto.onlineCount());
        ev.put("totalComputers", dto.totalComputers());
        publisher.send("/topic/rooms/" + roomId + "/session", roomId, ev);
    }
}
