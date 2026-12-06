package vn.edu.vku.labmaster.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import vn.edu.vku.labmaster.dto.ApiException;
import vn.edu.vku.labmaster.dto.ComputerDtos.CommandRequest;
import vn.edu.vku.labmaster.dto.ComputerDtos.CommandResult;
import vn.edu.vku.labmaster.dto.ExamDtos.StartResult;
import vn.edu.vku.labmaster.dto.ScheduleDtos.ScheduleDto;
import vn.edu.vku.labmaster.dto.ScheduleDtos.ScheduleRequest;
import vn.edu.vku.labmaster.dto.SessionDtos.SessionDto;
import vn.edu.vku.labmaster.entity.*;
import vn.edu.vku.labmaster.repository.*;
import vn.edu.vku.labmaster.security.AuthUser;
import vn.edu.vku.labmaster.security.RoomAccessService;
import vn.edu.vku.labmaster.tcp.ClientSession;
import vn.edu.vku.labmaster.tcp.Json;
import vn.edu.vku.labmaster.tcp.SessionRegistry;
import vn.edu.vku.labmaster.websocket.ComputerStatusPublisher;

import java.time.*;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Hẹn giờ tự động (v1.6 – F3). {@link #tick()} chạy mỗi 20 s: lịch đến hạn trong vòng 5 phút → chạy bằng service sẵn có
 * NHÂN DANH người tạo (kiểm lại quyền tại lúc chạy); quá 5 phút (Server tắt / vừa bật) → ghi "Bỏ lỡ", không chạy bù.
 * Mọi mốc thời gian (run_time, created_at, last_run_at) là giờ địa phương theo {@code labmaster.timezone}.
 */
@Service
public class ScheduleService {

    private static final Logger log = LoggerFactory.getLogger(ScheduleService.class);
    private static final DateTimeFormatter HM = DateTimeFormatter.ofPattern("HH:mm");

    private final ScheduleRepository schedules;
    private final ComputerRepository computers;
    private final ExamRepository exams;
    private final UserRepository users;
    private final SessionRegistry registry;
    private final RoomAccessService access;
    private final CommandService commands;
    private final ExamService examService;
    private final ClassSessionService classSessions;
    private final AppPolicyService appPolicies;
    private final AuditService audit;
    private final ComputerStatusPublisher publisher;
    private Clock clock;

    /** Mốc sửa lịch gần nhất (bộ nhớ): due trước mốc này không chạy bù. created_at là mốc bền cho lịch mới. */
    private final ConcurrentHashMap<Integer, LocalDateTime> editedAt = new ConcurrentHashMap<>();
    /** Runner và "Chạy ngay" không chạy song song (lệnh tới cùng phòng không đan xen). */
    private final Object execLock = new Object();

    public ScheduleService(ScheduleRepository schedules, ComputerRepository computers, ExamRepository exams, UserRepository users,
                           SessionRegistry registry, RoomAccessService access, CommandService commands, ExamService examService,
                           ClassSessionService classSessions, AppPolicyService appPolicies, AuditService audit,
                           ComputerStatusPublisher publisher,
                           @Value("${labmaster.timezone:Asia/Ho_Chi_Minh}") String timezone) {
        this.schedules = schedules;
        this.computers = computers;
        this.exams = exams;
        this.users = users;
        this.registry = registry;
        this.access = access;
        this.commands = commands;
        this.examService = examService;
        this.classSessions = classSessions;
        this.appPolicies = appPolicies;
        this.audit = audit;
        this.publisher = publisher;
        this.clock = Clock.system(ZoneId.of(timezone));
    }

    void setClock(Clock clock) {
        this.clock = clock;
    }

    LocalDateTime now() {
        return LocalDateTime.now(clock).truncatedTo(ChronoUnit.SECONDS);
    }

    // ------------------------------------------------------------------ CRUD

    /** @param allowedRooms null = mọi phòng (ADMIN). */
    public List<ScheduleDto> list(Integer roomId, Set<Integer> allowedRooms) {
        List<Schedule> list;
        if (roomId != null) list = schedules.findByRoomIdOrderByIdAsc(roomId);
        else if (allowedRooms == null) list = schedules.findAllByOrderByIdAsc();
        else if (allowedRooms.isEmpty()) list = List.of();
        else list = schedules.findByRoomIdInOrderByIdAsc(allowedRooms);
        return list.stream().map(this::toDto).toList();
    }

    public Schedule require(Integer id) {
        return schedules.findById(id).orElseThrow(() -> ApiException.notFound("Không tìm thấy lịch hẹn giờ #" + id));
    }

    public ScheduleDto create(ScheduleRequest req, AuthUser user) {
        Schedule s = new Schedule();
        apply(s, req, user, true);
        s.setCreatedBy(user.id());
        s.setCreatedAt(now());
        s = schedules.save(s);
        audit.log(user.id(), null, "CREATE_SCHEDULE", "roomId=" + s.getRoomId() + ", schedule=#" + s.getId() + ", " + s.getAction()
                + ", " + s.getName());
        ScheduleDto dto = toDto(s);
        publishChange(s, dto);
        return dto;
    }

    public ScheduleDto update(Integer id, ScheduleRequest req, AuthUser user) {
        Schedule s = require(id);
        if (s.getAction() == ScheduleAction.SHUTDOWN && !user.isAdmin()) throw shutdownForbidden();
        if (s.getAction().isTeaching()) RoomAccessService.requireTeaching(user); // v1.14: gồm cả bật/tắt nhanh
        apply(s, req, user, false);
        editedAt.put(s.getId(), now());
        s = schedules.save(s);
        audit.log(user.id(), null, "UPDATE_SCHEDULE", "roomId=" + s.getRoomId() + ", schedule=#" + s.getId() + ", " + s.getAction()
                + (s.isEnabled() ? "" : ", tắt"));
        ScheduleDto dto = toDto(s);
        publishChange(s, dto);
        return dto;
    }

    /** v1.14: ADMIN được xóa cả lịch giảng dạy (dọn dẹp lịch không còn chạy được) – chỉ chặn tạo / sửa / chạy. */
    public void delete(Integer id, AuthUser user) {
        Schedule s = require(id);
        if (s.getAction() == ScheduleAction.SHUTDOWN && !user.isAdmin()) throw shutdownForbidden();
        schedules.delete(s);
        editedAt.remove(id);
        audit.log(user.id(), null, "DELETE_SCHEDULE", "roomId=" + s.getRoomId() + ", schedule=#" + id + ", " + s.getName());
        Map<String, Object> ev = new LinkedHashMap<>();
        ev.put("scheduleId", id);
        ev.put("roomId", s.getRoomId());
        ev.put("deleted", true);
        publisher.send("/topic/schedules", s.getRoomId(), ev);
    }

    /** "Chạy ngay": chạy nhân danh NGƯỜI BẤM, ghi last_result, không đổi lịch (last_run_at = now). */
    public ScheduleDto runNow(Integer id, AuthUser user) {
        Schedule s = require(id);
        if (s.getAction() == ScheduleAction.SHUTDOWN && !user.isAdmin()) throw shutdownForbidden();
        if (s.getAction().isTeaching()) RoomAccessService.requireTeaching(user);
        synchronized (execLock) {
            String result = execute(s, user.id(), "run-now");
            return finish(s.getId(), now(), result, false);
        }
    }

    // ------------------------------------------------------------------ runner

    @Scheduled(fixedDelay = 20_000, initialDelay = 15_000)
    public void tick() {
        List<Schedule> enabled;
        try {
            enabled = schedules.findByEnabledTrue();
        } catch (Exception e) {
            log.error("Hẹn giờ: không đọc được danh sách lịch: {}", e.toString());
            return;
        }
        for (Schedule s : enabled) {
            try {
                runIfDue(s);
            } catch (Exception e) {
                log.error("Hẹn giờ: lỗi khi xử lý lịch #{}: {}", s.getId(), e.toString());
            }
        }
    }

    /** @return quyết định đã áp dụng (cho test). */
    ScheduleCalc.Decision runIfDue(Schedule s) {
        LocalDateTime now = now();
        ScheduleCalc.Due d = ScheduleCalc.decide(mask(s), s.getRunDate(), s.getRunTime(), s.getLastRunAt(), baseline(s), now);
        switch (d.decision()) {
            case MISSED -> {
                String msg = "Bỏ lỡ lúc " + d.due().format(HM) + " (máy chủ không chạy)";
                log.warn("Hẹn giờ #{} '{}': {}", s.getId(), s.getName(), msg);
                finish(s.getId(), d.due(), msg, true);
            }
            case RUN -> {
                synchronized (execLock) {
                    log.info("Hẹn giờ #{} '{}' ({}) đến hạn {} → chạy", s.getId(), s.getName(), s.getAction(), d.due().format(HM));
                    String result = execute(s, s.getCreatedBy(), null);
                    finish(s.getId(), now(), result, true);
                }
            }
            default -> { }
        }
        return d.decision();
    }

    /** Ghi kết quả (đọc lại lịch – có thể vừa bị sửa/xóa), lịch một lần → tắt, publish /topic/schedules. */
    private ScheduleDto finish(Integer id, LocalDateTime runAt, String result, boolean fromRunner) {
        Schedule s = schedules.findById(id).orElse(null);
        if (s == null) return null;
        s.setLastRunAt(runAt);
        s.setLastResult(truncate(result, 255));
        if (fromRunner && s.getRunDate() != null) s.setEnabled(false);
        s = schedules.save(s);
        ScheduleDto dto = toDto(s);
        Map<String, Object> ev = new LinkedHashMap<>();
        ev.put("scheduleId", s.getId());
        ev.put("roomId", s.getRoomId());
        ev.put("lastRunAt", s.getLastRunAt());
        ev.put("lastResult", s.getLastResult());
        ev.put("enabled", s.isEnabled());
        ev.put("nextRunAt", dto.nextRunAt());
        publisher.send("/topic/schedules", s.getRoomId(), ev);
        return dto;
    }

    /**
     * Thực thi 1 lịch nhân danh {@code actorId} (kiểm lại quyền NGAY LÚC CHẠY). Không ném lỗi – trả câu kết quả.
     * Mục tiêu = mọi máy của phòng: Wake-on-LAN → máy offline; SHUTDOWN → máy online (bỏ qua máy đang thi);
     * LOCK/UNLOCK → mọi máy (máy offline được lưu ý định khóa/mở như lệnh tay).
     */
    String execute(Schedule s, Integer actorId, String via) {
        String tag = "schedule=#" + s.getId() + (via == null ? "" : " (" + via + ")");
        String result;
        try {
            result = doExecute(s, actorId, tag);
        } catch (ApiException e) {
            result = "Không chạy: " + e.getMessage();
        } catch (Exception e) {
            log.error("Hẹn giờ #{}: lỗi khi chạy {}", s.getId(), s.getAction(), e);
            result = "Lỗi: " + e.getMessage();
        }
        audit.log(actorId != null && users.existsById(actorId) ? actorId : null, null, "SCHEDULE_RUN",
                truncate("roomId=" + s.getRoomId() + ", " + tag + ", action=" + s.getAction() + ", result=" + result, 1000));
        return result;
    }

    private String doExecute(Schedule s, Integer actorId, String tag) {
        User u = actorId == null ? null : users.findById(actorId).orElse(null);
        if (u == null) return "Không chạy: người tạo lịch không còn tồn tại";
        if (!access.canAccessRoom(u.getId(), s.getRoomId())) return "Không chạy: " + u.getUsername() + " không còn được phân công phòng này";
        if (s.getAction() == ScheduleAction.SHUTDOWN && u.getRole() != Role.ROLE_ADMIN) {
            return "Không chạy: chỉ quản trị viên được tắt máy (" + u.getUsername() + " không còn là quản trị viên)";
        }
        if (s.getAction().isTeaching() && u.getRole() == Role.ROLE_ADMIN) {
            // v1.14 (ADR-018): lịch giảng dạy của người (nay) là quản trị viên → không chạy
            return "Không chạy: " + RoomAccessService.TEACHING_FORBIDDEN_MESSAGE + " (" + u.getUsername() + " là quản trị viên)";
        }
        AuthUser actor = new AuthUser(u.getId(), u.getUsername(), u.getRole().name());
        Integer roomId = s.getRoomId();
        JsonNode p = s.getParams();
        switch (s.getAction()) {
            case WAKE_ON_LAN -> {
                List<Integer> off = computers.findByRoomIdOrderByComputerNameAsc(roomId).stream().map(Computer::getId)
                        .filter(id -> !registry.isOnline(id)).toList();
                if (off.isEmpty()) return "Không có máy nào đang tắt";
                CommandResult r = commands.dispatch(new CommandRequest(off, "WAKE_ON_LAN", null), actor, tag);
                return "Đã gửi Wake-on-LAN " + r.dispatched().size() + " máy"
                        + (r.skippedOnline().isEmpty() ? "" : ", " + r.skippedOnline().size() + " máy đã bật")
                        + (r.skippedOffline().isEmpty() ? "" : ", lỗi " + r.skippedOffline().size() + " máy");
            }
            case SHUTDOWN -> {
                List<Integer> on = registry.inRoom(roomId).stream().map(ClientSession::computerId).sorted().toList();
                if (on.isEmpty()) return "Không có máy nào đang bật";
                return summary(commands.dispatch(new CommandRequest(on, "SHUTDOWN", null), actor, tag), false);
            }
            case LOCK_SCREEN, UNLOCK_SCREEN -> {
                List<Integer> all = computers.findByRoomIdOrderByComputerNameAsc(roomId).stream().map(Computer::getId).toList();
                if (all.isEmpty()) return "Phòng không có máy nào";
                String msg = s.getAction() == ScheduleAction.LOCK_SCREEN && p != null && p.hasNonNull("message")
                        ? p.get("message").asText() : null;
                return summary(commands.dispatch(new CommandRequest(all, s.getAction().name(), msg), actor, tag), true);
            }
            case START_EXAM -> {
                StartResult r = examService.start(s.getExamId(), actor, tag);
                return "Đã bắt đầu " + vn.edu.vku.labmaster.service.Terms.current().exam() + ": gửi đề " + r.dispatched() + " máy"
                        + (r.skippedOffline().isEmpty() ? "" : ", " + r.skippedOffline().size() + " máy offline");
            }
            case END_EXAM -> {
                examService.end(s.getExamId(), actor, tag);
                return "Đã kết thúc " + vn.edu.vku.labmaster.service.Terms.current().exam();
            }
            case START_SESSION -> {
                String title = p != null && p.hasNonNull("title") ? p.get("title").asText() : null;
                SessionDto d = classSessions.start(roomId, title, actor.id(), tag);
                return "Đã bắt đầu " + vn.edu.vku.labmaster.service.Terms.current().session() + " \"" + d.title() + "\" (" + d.presentCount() + " máy có mặt)";
            }
            case END_SESSION -> {
                SessionDto d = classSessions.endActive(roomId, actor.id(), tag);
                return "Đã kết thúc " + vn.edu.vku.labmaster.service.Terms.current().session() + " \"" + d.title() + "\"";
            }
            case FOCUS_ON -> {
                AppPolicyService.Normalized n = AppPolicyService.normalizeFocusParams(p);
                appPolicies.apply(roomId, n, actor.id(), tag);
                return "Đã bật chế độ tập trung (" + (n.mode() == AppPolicyMode.BLACKLIST ? "chặn " : "chỉ cho phép ")
                        + n.processes().size() + " ứng dụng) cho " + appPolicies.onlineCount(roomId) + " máy online";
            }
            case FOCUS_OFF -> {
                appPolicies.turnOff(roomId, actor.id(), tag);
                return "Đã tắt chế độ tập trung (" + appPolicies.onlineCount(roomId) + " máy online)";
            }
        }
        return "Hành động không hỗ trợ";
    }

    private static String summary(CommandResult r, boolean offlineApplied) {
        StringBuilder b = new StringBuilder("Đã gửi " + r.dispatched().size() + " máy");
        if (!r.skippedInExam().isEmpty()) b.append(", bỏ qua ").append(r.skippedInExam().size()).append(" máy đang thi");
        if (!r.skippedOffline().isEmpty()) {
            b.append(", ").append(r.skippedOffline().size()).append(" máy offline");
            if (offlineApplied) b.append(" (áp dụng khi kết nối lại)");
        }
        return b.toString();
    }

    // ------------------------------------------------------------------ validate

    private void apply(Schedule s, ScheduleRequest req, AuthUser user, boolean creating) {
        if (req == null) throw ApiException.badRequest("Thiếu body");
        if (req.roomId() == null) throw ApiException.badRequest("Thiếu roomId");
        // Phòng mới (và phòng cũ khi sửa) phải được phân công – 404/403 ROOM_FORBIDDEN
        access.requireRoom(user, req.roomId());
        if (!creating && !req.roomId().equals(s.getRoomId())) access.requireRoom(user, s.getRoomId());
        String name = req.name() == null ? "" : req.name().trim();
        if (name.isEmpty() || name.length() > 100) throw ApiException.badRequest("Tên lịch 1–100 ký tự");
        ScheduleAction action;
        try {
            action = ScheduleAction.valueOf(req.action() == null ? "" : req.action().trim().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException e) {
            throw ApiException.badRequest("action không hợp lệ: " + req.action());
        }
        if (action == ScheduleAction.SHUTDOWN && !user.isAdmin()) throw shutdownForbidden();
        if (action.isTeaching()) RoomAccessService.requireTeaching(user); // v1.14 (ADR-018)

        LocalTime time = parseTime(req.runTime());
        boolean weekly = req.daysOfWeek() != null && !req.daysOfWeek().isEmpty();
        if (weekly == (req.runDate() != null)) {
            throw ApiException.badRequest("Chọn đúng một kiểu lặp: daysOfWeek (hằng tuần) hoặc runDate (một lần)");
        }
        Short mask = null;
        if (weekly) {
            for (Integer d : req.daysOfWeek()) {
                if (d == null || d < 1 || d > 7) throw ApiException.badRequest("daysOfWeek chỉ gồm 1..7 (1 = T2 … 7 = CN)");
            }
            mask = (short) ScheduleCalc.toMask(req.daysOfWeek());
        } else {
            LocalDateTime at = req.runDate().atTime(time);
            if (!at.isAfter(now())) throw ApiException.badRequest("Thời điểm hẹn (một lần) đã qua");
        }

        Integer examId = null;
        if (action == ScheduleAction.START_EXAM || action == ScheduleAction.END_EXAM) {
            if (req.examId() == null) throw ApiException.badRequest("Hành động " + action + " cần examId");
            Exam e = exams.findById(req.examId()).orElseThrow(() -> ApiException.badRequest(vn.edu.vku.labmaster.service.Terms.current().Exam() + " #" + req.examId() + " không tồn tại"));
            if (!req.roomId().equals(e.getRoomId())) throw ApiException.badRequest(vn.edu.vku.labmaster.service.Terms.current().Exam() + " không thuộc phòng của lịch");
            examId = e.getId();
        }

        s.setRoomId(req.roomId());
        s.setName(name);
        s.setAction(action);
        s.setDaysOfWeek(mask);
        s.setRunDate(weekly ? null : req.runDate());
        s.setRunTime(time);
        s.setExamId(examId);
        s.setParams(normalizeParams(action, req.params()));
        if (req.enabled() != null) s.setEnabled(req.enabled());
        else if (creating) s.setEnabled(true);
    }

    /** Chỉ giữ tham số của đúng hành động (đã chuẩn hóa); hành động khác → null. */
    static JsonNode normalizeParams(ScheduleAction action, JsonNode params) {
        switch (action) {
            case LOCK_SCREEN -> {
                String m = params != null && params.hasNonNull("message") ? params.get("message").asText().trim() : "";
                if (m.length() > 200) throw ApiException.badRequest("Lời nhắn khóa tối đa 200 ký tự");
                if (m.isEmpty()) return null;
                ObjectNode o = Json.MAPPER.createObjectNode();
                o.put("message", m);
                return o;
            }
            case START_SESSION -> {
                String t = params != null && params.hasNonNull("title") ? params.get("title").asText().trim() : "";
                if (t.length() > 150) throw ApiException.badRequest("Tiêu đề " + vn.edu.vku.labmaster.service.Terms.current().session() + " tối đa 150 ký tự");
                if (t.isEmpty()) return null;
                ObjectNode o = Json.MAPPER.createObjectNode();
                o.put("title", t);
                return o;
            }
            case FOCUS_ON -> {
                AppPolicyService.Normalized n = AppPolicyService.normalizeFocusParams(params);
                ObjectNode o = Json.MAPPER.createObjectNode();
                o.put("mode", n.mode().name());
                ArrayNode arr = o.putArray("processes");
                n.processes().forEach(arr::add);
                if (n.message() == null) o.putNull("message");
                else o.put("message", n.message());
                return o;
            }
            default -> {
                return null;
            }
        }
    }

    static LocalTime parseTime(String t) {
        if (t == null || t.isBlank()) throw ApiException.badRequest("Thiếu runTime (HH:mm)");
        try {
            return LocalTime.parse(t.trim()).truncatedTo(ChronoUnit.MINUTES);
        } catch (DateTimeParseException e) {
            throw ApiException.badRequest("runTime phải dạng HH:mm");
        }
    }

    // ------------------------------------------------------------------ DTO

    private LocalDateTime baseline(Schedule s) {
        LocalDateTime b = s.getCreatedAt();
        LocalDateTime e = editedAt.get(s.getId());
        if (e != null && (b == null || e.isAfter(b))) b = e;
        return b;
    }

    private static Integer mask(Schedule s) {
        return s.getDaysOfWeek() == null ? null : s.getDaysOfWeek().intValue();
    }

    ScheduleDto toDto(Schedule s) {
        LocalDateTime next = ScheduleCalc.nextRunAt(s.isEnabled(), mask(s), s.getRunDate(), s.getRunTime(), s.getLastRunAt(),
                baseline(s), now());
        String by = s.getCreatedBy() == null ? null : users.findById(s.getCreatedBy()).map(User::getUsername).orElse(null);
        String examTitle = s.getExamId() == null ? null : exams.findById(s.getExamId()).map(Exam::getTitle).orElse(null);
        return new ScheduleDto(s.getId(), s.getRoomId(), s.getName(), s.getAction().name(), ScheduleCalc.fromMask(mask(s)),
                s.getRunDate(), s.getRunTime().format(HM), s.getExamId(), examTitle, s.getParams(), s.isEnabled(), next,
                s.getLastRunAt(), s.getLastResult(), by, s.getCreatedAt());
    }

    private void publishChange(Schedule s, ScheduleDto dto) {
        Map<String, Object> ev = new LinkedHashMap<>();
        ev.put("scheduleId", s.getId());
        ev.put("roomId", s.getRoomId());
        ev.put("lastRunAt", s.getLastRunAt());
        ev.put("lastResult", s.getLastResult());
        ev.put("enabled", s.isEnabled());
        ev.put("nextRunAt", dto.nextRunAt());
        publisher.send("/topic/schedules", s.getRoomId(), ev);
    }

    private static ApiException shutdownForbidden() {
        return ApiException.forbidden("Chỉ quản trị viên được hẹn giờ tắt máy");
    }

    private static String truncate(String s, int n) {
        return s == null || s.length() <= n ? s : s.substring(0, n);
    }
}
