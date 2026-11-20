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
    private Clock clock = Clock.systemDefaultZone();

    public ClassSessionService(ClassSessionRepository sessions, AttendanceRecordRepository records, ComputerRepository computers,
                               ComputerRoomRepository rooms, UserRepository users, SessionRegistry registry,
                               RoomLocks roomLocks, ComputerStatusPublisher publisher, AuditService audit,
                               ResourceAlertRepository alerts, ExamViolationRepository violations, ExamRepository exams,
                               AppBlockEventRepository appBlocks, AuditLogRepository auditLogs) {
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
                s = sessions.saveAndFlush(new ClassSession(roomId, finalTitle, actorId, now()));
            } catch (DataIntegrityViolationException e) {
                throw ApiException.conflict("INVALID_STATE", "Phòng đang có " + vn.edu.vku.labmaster.service.Terms.current().session() + " khác");
            }
            LocalDateTime now = s.getStartedAt();
            for (ClientSession cs : registry.inRoom(roomId)) {
                Computer c = computers.findById(cs.computerId()).orElse(null);
                if (c != null) openInterval(s.getId(), c, now);
            }
            return s;
        });
        audit.log(actorId, null, "SESSION_START", "roomId=" + roomId + ", sessionId=" + created.getId() + ", title=" + finalTitle
                + (auditSuffix == null ? "" : ", " + auditSuffix));
        log.info("Bắt đầu buổi học #{} '{}' phòng {}", created.getId(), finalTitle, roomId);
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
            List<AttendanceRecord> open = records.findOpenBySession(s.getId());
            for (AttendanceRecord r : open) r.close(at);
            if (!open.isEmpty()) records.saveAll(open);
            return require(s.getId());
        });
        if (ended == null) return toDto(require(s.getId()));
        audit.log(actorId, null, "SESSION_END", "roomId=" + roomId + ", sessionId=" + s.getId()
                + (actorId == null && auditSuffix == null ? ", AUTO" : "") + (auditSuffix == null ? "" : ", " + auditSuffix));
        log.info("Kết thúc buổi học #{} phòng {}", s.getId(), roomId);
        SessionDto dto = toDto(ended);
        publish(roomId, null, dto);
        return dto;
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
            rows.add(new AttendanceRow(r.getComputerId(), c == null ? "#" + r.getComputerId() : c.getComputerName(),
                    c == null ? null : c.getIpAddress(), seat(c), r.getWindowsUser(), late ? "LATE" : "PRESENT",
                    r.getFirstSeen(), r.getLastSeen(), Math.round(r.onlineSecondsAt(to) / 60.0),
                    r.isOnline() && s.isActive()));
        }
        long absent = 0;
        for (Computer c : roomComputers) {
            if (earliest.containsKey(c.getId())) continue;
            absent++;
            rows.add(new AttendanceRow(c.getId(), c.getComputerName(), c.getIpAddress(), seat(c), null, "ABSENT",
                    null, null, 0, false));
        }
        rows.sort(Comparator.comparing(AttendanceRow::computerName, String.CASE_INSENSITIVE_ORDER)
                .thenComparing(AttendanceRow::firstSeen, Comparator.nullsLast(Comparator.naturalOrder())));
        if (rows.size() > REPORT_LIMIT) rows = rows.subList(0, REPORT_LIMIT);
        long late = earliest.values().stream().filter(t -> t.isAfter(lateAfter)).count();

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

        Summary summary = new Summary(roomComputers.size(), earliest.size(), absent, late, alertRows.size(),
                violationRows.size(), blockRows.size(), commandRows.size());
        return new Report(dto, summary, rows, alertRows, violationRows, blockRows, commandRows);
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
        return new SessionDto(s.getId(), s.getRoomId(), roomName, s.getTitle(), s.getStartedAt(), s.getEndedAt(),
                username(s.getStartedBy()), username(s.getEndedBy()), minutes,
                records.countPresent(s.getId()), s.isActive() ? records.countOnline(s.getId()) : 0,
                computers.countByRoomId(s.getRoomId()));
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
