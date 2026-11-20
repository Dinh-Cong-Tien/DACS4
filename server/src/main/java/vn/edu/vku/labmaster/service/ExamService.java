package vn.edu.vku.labmaster.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.NestedExceptionUtils;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import vn.edu.vku.labmaster.config.LabmasterProperties;
import vn.edu.vku.labmaster.dto.ApiException;
import vn.edu.vku.labmaster.dto.ExamDtos.*;
import vn.edu.vku.labmaster.entity.*;
import vn.edu.vku.labmaster.repository.*;
import vn.edu.vku.labmaster.scheduler.ExamTimerService;
import vn.edu.vku.labmaster.security.AuthUser;
import vn.edu.vku.labmaster.tcp.ClientSession;
import vn.edu.vku.labmaster.tcp.Json;
import vn.edu.vku.labmaster.tcp.Opcode;
import vn.edu.vku.labmaster.tcp.SessionRegistry;
import vn.edu.vku.labmaster.websocket.ComputerStatusPublisher;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.*;
import java.util.function.Function;
import java.util.stream.Collectors;

/** Ca thi Zero-Knowledge: tạo, bắt đầu, kết thúc 2 pha, nhận bài, chấm điểm, vi phạm (docs/03 Mục 4, docs/05 Mục 5). */
@Service
public class ExamService {

    private static final Logger log = LoggerFactory.getLogger(ExamService.class);

    static final List<ExamStatus> RUNNING = List.of(ExamStatus.ACTIVE, ExamStatus.ENDING);
    static final Duration GRACE = Duration.ofSeconds(30);
    static final Duration ENDING_WINDOW = Duration.ofSeconds(10);
    private static final Set<ViolationType> AGENT_VIOLATIONS =
            EnumSet.of(ViolationType.VM_DETECTED, ViolationType.MULTI_MONITOR, ViolationType.FOCUS_LOST);

    private final ExamRepository exams;
    private final ExamSubmissionRepository submissions;
    private final ExamViolationRepository violations;
    private final ComputerRepository computers;
    private final ComputerRoomRepository rooms;
    private final SessionRegistry registry;
    private final RoomLocks roomLocks;
    private final ComputerStatusPublisher publisher;
    private final AuditService audit;
    private final ExamTimerService timers;
    private final boolean shuffle;

    public ExamService(ExamRepository exams, ExamSubmissionRepository submissions, ExamViolationRepository violations,
                       ComputerRepository computers, ComputerRoomRepository rooms, SessionRegistry registry,
                       RoomLocks roomLocks, ComputerStatusPublisher publisher, AuditService audit,
                       ExamTimerService timers, LabmasterProperties props) {
        this.exams = exams;
        this.submissions = submissions;
        this.violations = violations;
        this.computers = computers;
        this.rooms = rooms;
        this.registry = registry;
        this.roomLocks = roomLocks;
        this.publisher = publisher;
        this.audit = audit;
        this.timers = timers;
        this.shuffle = props.examShuffle();
    }

    // ------------------------------------------------------------------ REST

    public CreatedExam create(CreateExamRequest req, AuthUser user) {
        if (req == null) throw ApiException.badRequest("Thiếu body");
        ExamValidator.validateHeader(req.title(), req.durationMinutes());
        if (req.roomId() == null || !rooms.existsById(req.roomId())) {
            throw ApiException.badRequest("Phòng máy " + req.roomId() + " không tồn tại");
        }
        ObjectNode clean = ExamValidator.validateExamData(req.examData());

        Exam e = new Exam();
        e.setCreatedBy(user.id());
        e.setRoomId(req.roomId());
        e.setTitle(req.title().trim());
        e.setDurationMinutes(req.durationMinutes());
        e.setExamData(clean);
        e = exams.save(e);
        audit.log(user.id(), null, "CREATE_EXAM", "examId=" + e.getId() + ", " + e.getTitle());
        return new CreatedExam(e.getId(), e.getStatus());
    }

    /** allowedRooms = null → mọi phòng (ADMIN); ngược lại chỉ trả ca thi thuộc các phòng này (v1.5). */
    public List<ExamSummary> list(Integer roomId, String statusCsv, Set<Integer> allowedRooms) {
        List<ExamStatus> statuses = parseStatuses(statusCsv);
        if (allowedRooms != null && roomId != null && !allowedRooms.contains(roomId)) return List.of();
        List<Exam> list;
        if (roomId != null) {
            list = statuses.isEmpty() ? exams.findByRoomIdOrderByCreatedAtDesc(roomId)
                    : exams.findByRoomIdAndStatusInOrderByCreatedAtDesc(roomId, statuses);
        } else {
            list = statuses.isEmpty() ? exams.findAllByOrderByCreatedAtDesc()
                    : exams.findByStatusInOrderByCreatedAtDesc(statuses);
        }
        return list.stream().filter(e -> allowedRooms == null || allowedRooms.contains(e.getRoomId()))
                .map(this::summary).toList();
    }

    public ExamDetail detail(Integer id) {
        Exam e = find(id);
        return new ExamDetail(e.getId(), e.getRoomId(), e.getTitle(), e.getDurationMinutes(), e.getStatus(),
                e.getCreatedAt(), e.getStartedAt(), e.getEndedAt(), submissions.countByExamId(e.getId()), e.getExamData());
    }

    public StartResult start(Integer id, AuthUser user) {
        return start(id, user, null);
    }

    /** @param auditTag v1.6: thêm vào details audit (vd. {@code schedule=#3}). */
    public StartResult start(Integer id, AuthUser user, String auditTag) {
        Exam exam = find(id);
        return roomLocks.call(exam.getRoomId(), () -> {
            Exam current = find(id);
            if (current.getStatus() != ExamStatus.DRAFT) {
                throw ApiException.conflict("INVALID_STATE", vn.edu.vku.labmaster.service.Terms.current().Exam() + " đang ở trạng thái " + current.getStatus() + ", chỉ bắt đầu được khi ở DRAFT");
            }
            if (exams.findFirstByRoomIdAndStatusIn(current.getRoomId(), RUNNING).isPresent()) {
                throw ApiException.conflict("EXAM_ALREADY_ACTIVE", "Phòng máy đang có " + vn.edu.vku.labmaster.service.Terms.current().exam() + " khác diễn ra");
            }
            int rows;
            try {
                rows = exams.activate(id);
            } catch (DataIntegrityViolationException e) {
                if (isConstraint(e, "uq_exams_one_active_per_room")) {
                    throw ApiException.conflict("EXAM_ALREADY_ACTIVE", "Phòng máy đang có " + vn.edu.vku.labmaster.service.Terms.current().exam() + " khác diễn ra");
                }
                throw e;
            }
            if (rows == 0) {
                throw ApiException.conflict("INVALID_STATE", vn.edu.vku.labmaster.service.Terms.current().Exam() + " không còn ở trạng thái DRAFT");
            }
            // Đã COMMIT – giờ mới gửi TCP (không gửi TCP trong transaction).
            Exam active = find(id);
            int remaining = remainingSeconds(active);
            int dispatched = 0;
            List<Integer> skipped = new ArrayList<>();
            for (Computer c : computers.findByRoomIdOrderByComputerNameAsc(active.getRoomId())) {
                ClientSession s = registry.get(c.getId());
                if (s != null && s.sendJson(Opcode.START_EXAM, ExamPayloads.startExam(active, remaining, c.getId(), shuffle))) {
                    computers.setStatus(c.getId(), ComputerStatus.IN_EXAM);
                    publisher.publishStatus(c, ComputerStatus.IN_EXAM);
                    dispatched++;
                } else {
                    skipped.add(c.getId());
                }
            }
            publishExamStatus(active, ExamStatus.ACTIVE);
            timers.schedule(id, deadline(active), () -> safeAutoEnd(id));
            audit.log(user.id(), null, "START_EXAM", "examId=" + id + ", roomId=" + active.getRoomId() + ", dispatched=" + dispatched
                    + (auditTag == null ? "" : ", " + auditTag));
            log.info("Bắt đầu ca thi #{} '{}' phòng {}: gửi đề {} máy, {} máy offline", id, active.getTitle(),
                    active.getRoomId(), dispatched, skipped.size());
            return new StartResult(dispatched, skipped);
        });
    }

    /**
     * Kết thúc pha 1 (ACTIVE → ENDING). Idempotent: user = null (hẹn giờ) thì im lặng nếu ca không còn ACTIVE.
     */
    public void end(Integer id, AuthUser user) {
        end(id, user, null);
    }

    /** @param auditTag v1.6: thêm vào details audit (vd. {@code schedule=#3}). */
    public void end(Integer id, AuthUser user, String auditTag) {
        Exam exam = find(id);
        roomLocks.run(exam.getRoomId(), () -> {
            int rows = exams.markEnding(id);
            if (rows == 0) {
                if (user != null) throw ApiException.conflict("INVALID_STATE", vn.edu.vku.labmaster.service.Terms.current().Exam() + " không ở trạng thái đang diễn ra");
                return;
            }
            timers.cancel(id);
            byte[] payload = Json.bytes(ExamPayloads.examIdOnly(id));
            int sent = 0;
            for (ClientSession s : registry.inRoom(exam.getRoomId())) {
                if (s.send(Opcode.END_EXAM, payload)) sent++;
            }
            publishExamStatus(exam, ExamStatus.ENDING);
            audit.log(user == null ? null : user.id(), null, "END_EXAM", user == null ? "AUTO" : "examId=" + id
                    + ", roomId=" + exam.getRoomId() + (auditTag == null ? "" : ", " + auditTag));
            log.info("Kết thúc ca thi #{} ({}): gửi END_EXAM {} máy, chờ {}s nhận bài", id,
                    user == null ? "tự động" : user.username(), sent, ENDING_WINDOW.toSeconds());
            timers.schedule(id, Instant.now().plus(ENDING_WINDOW), () -> finish(id));
        });
    }

    /** Pha 2: ENDING → FINISHED; trả máy còn IN_EXAM (đang có session) về ONLINE hoặc khóa lại. */
    public void finish(Integer id) {
        try {
            Exam exam = find(id);
            roomLocks.run(exam.getRoomId(), () -> {
                if (exams.markFinished(id) == 0) return;
                for (Computer c : computers.findByRoomIdOrderByComputerNameAsc(exam.getRoomId())) {
                    if (c.getStatus() != ComputerStatus.IN_EXAM) continue;
                    ClientSession s = registry.get(c.getId());
                    if (s != null) {
                        returnToNormal(c, s);
                    } else {
                        computers.setStatus(c.getId(), ComputerStatus.OFFLINE);
                        publisher.publishStatus(c, ComputerStatus.OFFLINE);
                    }
                }
                publishExamStatus(exam, ExamStatus.FINISHED);
                log.info("Ca thi #{} đã FINISHED", id);
            });
        } catch (Exception e) {
            log.error("Lỗi khi kết thúc ca thi #{}", id, e);
        }
    }

    public ExamResults results(Integer id) {
        Exam e = find(id);
        Map<Integer, Computer> comps = computers.findByRoomIdOrderByComputerNameAsc(e.getRoomId()).stream()
                .collect(Collectors.toMap(Computer::getId, Function.identity(), (a, b) -> a, LinkedHashMap::new));
        List<ExamSubmission> subs = submissions.findByExamIdOrderBySubmittedAtAsc(id);
        List<ExamViolation> vios = violations.findByExamIdOrderByDetectedAtDesc(id);
        // Máy có thể đã chuyển phòng sau ca thi → bổ sung tên máy còn thiếu
        Set<Integer> missing = new HashSet<>();
        subs.forEach(s -> { if (!comps.containsKey(s.getComputerId())) missing.add(s.getComputerId()); });
        vios.forEach(v -> { if (!comps.containsKey(v.getComputerId())) missing.add(v.getComputerId()); });
        Map<Integer, Computer> extra = new HashMap<>();
        if (!missing.isEmpty()) computers.findAllById(missing).forEach(c -> extra.put(c.getId(), c));
        Function<Integer, String> name = cid -> {
            Computer c = comps.containsKey(cid) ? comps.get(cid) : extra.get(cid);
            return c == null ? "#" + cid : c.getComputerName();
        };

        List<SubmissionDto> subDtos = subs.stream().map(s -> toDto(s, name.apply(s.getComputerId()))).toList();
        List<ViolationDto> vioDtos = vios.stream().map(v -> new ViolationDto(v.getComputerId(), name.apply(v.getComputerId()),
                v.getViolationType(), v.getDetails(), v.getDetectedAt())).toList();
        Set<Integer> submitted = subs.stream().map(ExamSubmission::getComputerId).collect(Collectors.toSet());
        List<NotSubmitted> notSubmitted = e.getStatus() == ExamStatus.DRAFT ? List.of()
                : comps.values().stream().filter(c -> !submitted.contains(c.getId()))
                .map(c -> new NotSubmitted(c.getId(), c.getComputerName())).toList();
        return new ExamResults(e.getId(), e.getTitle(), e.getStatus(), subDtos, vioDtos, notSubmitted);
    }

    // ------------------------------------------------------------------ TCP (ExamHandler)

    public void onSubmit(ClientSession session, JsonNode body) {
        int examId = body.path("examId").asInt(-1);
        Integer roomId = session.roomId();
        roomLocks.run(roomId, () -> {
            Exam exam = exams.findById(examId).orElse(null);
            String status;
            ExamSubmission saved = null;
            if (!acceptsFrom(exam, session)) {
                status = "EXAM_NOT_ACTIVE";
            } else if (submissions.existsByExamIdAndComputerId(examId, session.computerId())) {
                status = "DUPLICATE";
            } else {
                ExamSubmission sub = buildSubmission(exam, session, body);
                try {
                    saved = submissions.saveAndFlush(sub); // transaction riêng của repository; bắt lỗi ở NGOÀI
                    status = "ACCEPTED";
                } catch (DataIntegrityViolationException e) {
                    if (isConstraint(e, "uq_submission_exam_computer")) {
                        status = "DUPLICATE";
                    } else {
                        log.error("Lưu bài nộp ca #{} máy {} thất bại", examId, session.describe(), e);
                        status = "EXAM_NOT_ACTIVE"; // vẫn trả kết quả để Agent không kẹt trong Kiosk
                    }
                } catch (Exception e) {
                    log.error("Lưu bài nộp ca #{} máy {} thất bại", examId, session.describe(), e);
                    status = "EXAM_NOT_ACTIVE";
                }
            }

            Map<String, Object> result = new LinkedHashMap<>();
            result.put("examId", examId);
            result.put("status", status);
            if (saved != null) result.put("score", saved.getScore());
            session.sendJson(Opcode.EXAM_RESULT, result);
            log.info("Bài nộp ca #{} từ {} → {}{}", examId, session.describe(), status,
                    saved != null ? " (" + saved.getScore() + " điểm)" : "");

            if (saved != null) {
                SubmissionDto dto = toDto(saved, session.computerName());
                Map<String, Object> ev = new LinkedHashMap<>();
                ev.put("examId", examId);
                ev.putAll(Json.MAPPER.convertValue(dto, Map.class));
                publisher.send("/topic/exams/" + examId + "/submissions", exam.getRoomId(), ev);
            }
            if ("ACCEPTED".equals(status) || "DUPLICATE".equals(status)) {
                // Agent đóng Kiosk → máy trở về bình thường (hoặc khóa lại nếu giáo viên đã yêu cầu)
                Computer c = computers.findById(session.computerId()).orElse(null);
                if (c != null && c.getStatus() == ComputerStatus.IN_EXAM && registry.get(c.getId()) == session) {
                    returnToNormal(c, session);
                }
            }
        });
    }

    public void onViolation(ClientSession session, JsonNode body) {
        int examId = body.path("examId").asInt(-1);
        ViolationType type;
        try {
            type = ViolationType.valueOf(body.path("violationType").asText(""));
        } catch (IllegalArgumentException e) {
            type = null;
        }
        if (type == null || !AGENT_VIOLATIONS.contains(type)) {
            log.warn("violationType không hợp lệ '{}' từ {} – bỏ qua", body.path("violationType").asText(), session.describe());
            return;
        }
        Exam exam = exams.findById(examId).orElse(null);
        if (!acceptsFrom(exam, session)) {
            log.warn("Vi phạm cho ca #{} không đang diễn ra ở phòng của {} – bỏ qua", examId, session.describe());
            return;
        }
        String details = body.hasNonNull("details") ? truncate(body.get("details").asText(), 1000) : null;
        saveViolation(exam.getId(), exam.getRoomId(), session.computerId(), session.computerName(), type, details);
    }

    /** Gọi trong lock của phòng khi máy đang IN_EXAM bị mất kết nối. */
    public void recordDisconnect(Computer c) {
        exams.findFirstByRoomIdAndStatusIn(c.getRoomId(), RUNNING).ifPresent(exam -> {
            if (!submissions.existsByExamIdAndComputerId(exam.getId(), c.getId())) {
                saveViolation(exam.getId(), exam.getRoomId(), c.getId(), c.getComputerName(), ViolationType.AGENT_DISCONNECTED,
                        "Mất kết nối với máy chủ");
            }
        });
    }

    // ------------------------------------------------------------------ dùng bởi StateRestorer / khởi động

    public Optional<Exam> runningExam(Integer roomId) {
        return exams.findFirstByRoomIdAndStatusIn(roomId, RUNNING);
    }

    /** Đề (đã xáo theo máy nếu bật) với remainingSeconds tính lại – dùng bởi StateRestorer. */
    public Map<String, Object> startPayload(Exam e, int computerId) {
        return ExamPayloads.startExam(e, remainingSeconds(e), computerId, shuffle);
    }

    public boolean hasSubmitted(Integer examId, Integer computerId) {
        return submissions.existsByExamIdAndComputerId(examId, computerId);
    }

    public int remainingSeconds(Exam e) {
        if (e.getStartedAt() == null) return e.getDurationMinutes() * 60;
        long elapsed = Duration.between(e.getStartedAt(), LocalDateTime.now()).getSeconds();
        long remaining = e.getDurationMinutes() * 60L - elapsed;
        return (int) Math.max(0, remaining);
    }

    /** Khởi động Server: hẹn giờ trong bộ nhớ đã mất → tính lại từ started_at (docs/05 Mục 5). */
    public void rescheduleActiveExams() {
        for (Exam e : exams.findByStatusIn(RUNNING)) {
            if (e.getStatus() == ExamStatus.ENDING) {
                timers.schedule(e.getId(), Instant.now().plus(ENDING_WINDOW), () -> finish(e.getId()));
                log.info("Ca thi #{} đang ENDING → hẹn FINISHED sau {}s", e.getId(), ENDING_WINDOW.toSeconds());
                continue;
            }
            Instant deadline = deadline(e);
            if (!deadline.isAfter(Instant.now())) {
                log.info("Ca thi #{} đã quá hạn khi Server tắt → kết thúc ngay", e.getId());
                end(e.getId(), null);
            } else {
                timers.schedule(e.getId(), deadline, () -> safeAutoEnd(e.getId()));
                log.info("Ca thi #{} tiếp tục, tự kết thúc lúc {}", e.getId(), deadline);
            }
        }
    }

    // ------------------------------------------------------------------ nội bộ

    private void safeAutoEnd(Integer id) {
        try {
            end(id, null);
        } catch (Exception e) {
            log.error("Tự kết thúc ca thi #{} lỗi", id, e);
        }
    }

    /** Máy hết thi: khóa lại nếu lock_requested, ngược lại ONLINE. Gửi lỗi → không đổi status. */
    void returnToNormal(Computer c, ClientSession s) {
        ComputerStatus target;
        boolean ok;
        if (c.isLockRequested()) {
            ok = c.getLockMessage() == null ? s.send(Opcode.LOCK_MACHINE)
                    : s.sendJson(Opcode.LOCK_MACHINE, Map.of("message", c.getLockMessage()));
            target = ComputerStatus.LOCKED;
        } else {
            ok = !s.isClosed();
            target = ComputerStatus.ONLINE;
        }
        if (ok) {
            computers.setStatus(c.getId(), target);
            publisher.publishStatus(c, target);
        }
    }

    private boolean acceptsFrom(Exam exam, ClientSession s) {
        return exam != null && RUNNING.contains(exam.getStatus()) && Objects.equals(exam.getRoomId(), s.roomId());
    }

    private ExamSubmission buildSubmission(Exam exam, ClientSession session, JsonNode body) {
        JsonNode answers = body.path("answers");
        ArrayNode clean = JsonNodeFactory.instance.arrayNode();
        if (answers.isArray()) {
            int limit = 0;
            for (JsonNode a : answers) {
                if (++limit > 500) break;
                if (!a.has("questionId") || !a.get("questionId").canConvertToLong()) continue;
                ObjectNode o = clean.addObject();
                long qid = a.get("questionId").asLong();
                o.put("questionId", qid);
                JsonNode sel = a.get("selected");
                if (sel == null || sel.isNull()) {
                    o.putNull("selected");
                } else {
                    String shown = truncate(sel.asText(), 1);
                    // Chữ cái theo thứ tự HIỂN THỊ trên máy → chữ cái gốc của đề (lưu & chấm theo đề gốc)
                    o.put("selected", shuffle ? ExamShuffler.toOriginalLetter(exam.getExamData(), exam.getId(),
                            session.computerId(), qid, shown) : shown);
                }
            }
        }
        ExamScoring.Result r = ExamScoring.score(exam.getExamData(), clean);

        String code = truncate(body.path("studentCode").asText("").trim(), 20);
        String name = truncate(body.path("studentName").asText("").trim(), 100);
        if (code.isEmpty()) code = "UNKNOWN";
        if (name.isEmpty()) name = session.computerName() == null ? "?" : session.computerName();

        ExamSubmission sub = new ExamSubmission();
        sub.setExamId(exam.getId());
        sub.setComputerId(session.computerId());
        sub.setStudentCode(code);
        sub.setStudentName(name);
        sub.setAnswersPayload(clean);
        sub.setCorrectCount(r.correctCount());
        sub.setTotalQuestions(r.totalQuestions());
        sub.setScore(r.score());
        sub.setAutoSubmitted(body.path("autoSubmitted").asBoolean(false));
        return sub;
    }

    private void saveViolation(Integer examId, Integer roomId, Integer computerId, String computerName, ViolationType type, String details) {
        ExamViolation v = violations.save(new ExamViolation(examId, computerId, type, details));
        Map<String, Object> ev = new LinkedHashMap<>();
        ev.put("examId", examId);
        ev.put("computerId", computerId);
        ev.put("computerName", computerName);
        ev.put("violationType", type.name());
        ev.put("details", details);
        ev.put("detectedAt", v.getDetectedAt());
        publisher.send("/topic/exams/" + examId + "/alerts", roomId, ev);
        log.warn("VI PHẠM ca #{}: {} {} ({})", examId, computerName, type, details);
    }

    private void publishExamStatus(Exam e, ExamStatus status) {
        Map<String, Object> ev = new LinkedHashMap<>();
        ev.put("examId", e.getId());
        ev.put("roomId", e.getRoomId());
        ev.put("status", status.name());
        ev.put("timestamp", LocalDateTime.now());
        publisher.send("/topic/exams/" + e.getId() + "/status", e.getRoomId(), ev);
    }

    private ExamSummary summary(Exam e) {
        return new ExamSummary(e.getId(), e.getRoomId(), e.getTitle(), e.getDurationMinutes(), e.getStatus(),
                e.getCreatedAt(), e.getStartedAt(), e.getEndedAt(), submissions.countByExamId(e.getId()));
    }

    private static SubmissionDto toDto(ExamSubmission s, String computerName) {
        return new SubmissionDto(s.getComputerId(), computerName, s.getStudentCode(), s.getStudentName(),
                s.getCorrectCount(), s.getTotalQuestions(), s.getScore(), s.isAutoSubmitted(), s.getSubmittedAt());
    }

    private Exam find(Integer id) {
        return exams.findById(id).orElseThrow(() -> ApiException.notFound("Không tìm thấy " + vn.edu.vku.labmaster.service.Terms.current().exam() + " #" + id));
    }

    static Instant deadline(Exam e) {
        LocalDateTime started = e.getStartedAt() == null ? LocalDateTime.now() : e.getStartedAt();
        return started.atZone(ZoneId.systemDefault()).toInstant()
                .plus(Duration.ofMinutes(e.getDurationMinutes())).plus(GRACE);
    }

    private static List<ExamStatus> parseStatuses(String csv) {
        if (csv == null || csv.isBlank()) return List.of();
        List<ExamStatus> out = new ArrayList<>();
        for (String p : csv.split(",")) {
            String t = p.trim().toUpperCase(Locale.ROOT);
            if (t.isEmpty()) continue;
            try {
                out.add(ExamStatus.valueOf(t));
            } catch (IllegalArgumentException e) {
                throw new ApiException(HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "status không hợp lệ: " + t);
            }
        }
        return out;
    }

    static boolean isConstraint(DataIntegrityViolationException e, String name) {
        Throwable t = e;
        while (t != null) {
            if (t instanceof org.hibernate.exception.ConstraintViolationException cve
                    && name.equalsIgnoreCase(cve.getConstraintName())) {
                return true;
            }
            t = t.getCause();
        }
        Throwable root = NestedExceptionUtils.getMostSpecificCause(e);
        return root.getMessage() != null && root.getMessage().contains(name);
    }

    private static String truncate(String s, int max) {
        if (s == null) return null;
        return s.length() <= max ? s : s.substring(0, max);
    }
}
