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
            EnumSet.of(ViolationType.VM_DETECTED, ViolationType.MULTI_MONITOR, ViolationType.FOCUS_LOST,
                    ViolationType.TOOL_BLOCKED, // v1.8.9
                    ViolationType.USB_DEVICE);  // v1.12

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
    private HandService hands;

    /** v1.11 (setter – giữ test cũ): máy vào thi → hạ tay (SELF). */
    @org.springframework.beans.factory.annotation.Autowired
    public void setV111(HandService hands) {
        this.hands = hands;
    }


    private ActivityLog activity;

    /** v1.12 (setter – giữ test cũ): EXAM_START / EXAM_SUBMIT / VIOLATION vào dòng thời gian của máy. */
    @org.springframework.beans.factory.annotation.Autowired
    public void setV112(ActivityLog activity) {
        this.activity = activity;
    }

    private ExamIntegrityReviewRepository reviews;

    /** v1.15 (setter – giữ test cũ): kết luận gian lận cho bảng kết quả (riskScore / verdict / finalScore). */
    @org.springframework.beans.factory.annotation.Autowired
    public void setV115(ExamIntegrityReviewRepository reviews) {
        this.reviews = reviews;
    }

    private ExamVariantService variants;
    private QuestionBankStats bankStats;
    private org.springframework.transaction.support.TransactionTemplate tx;

    /**
     * v1.17 (setter – giữ test cũ): mã đề theo chỗ ngồi + seedKey, thống kê ngân hàng câu hỏi khi FINISHED, transaction
     * chung cho DRAFT→ACTIVE + gán mã đề. Thiếu (test cũ) → hành vi v1.16.
     */
    @org.springframework.beans.factory.annotation.Autowired
    public void setV117(ExamVariantService variants, QuestionBankStats bankStats,
                        org.springframework.transaction.support.TransactionTemplate tx) {
        this.variants = variants;
        this.bankStats = bankStats;
        this.tx = tx;
    }

    private vn.edu.vku.labmaster.repository.UserRepository users;

    /** v1.18 (setter – giữ test cũ): tên đăng nhập người tạo cho danh sách / chi tiết ca thi. Thiếu → null. */
    @org.springframework.beans.factory.annotation.Autowired
    public void setV118(vn.edu.vku.labmaster.repository.UserRepository users) {
        this.users = users;
    }

    /** v1.18 – id người tạo → tên đăng nhập (tài khoản đã xóa / không có → không có khóa). */
    private Map<Integer, String> usernames(java.util.Collection<Integer> ids) {
        Map<Integer, String> m = new HashMap<>();
        if (users == null) return m;
        Set<Integer> want = ids.stream().filter(Objects::nonNull).collect(java.util.stream.Collectors.toSet());
        if (want.isEmpty()) return m;
        users.findAllById(want).forEach(u -> m.put(u.getId(), u.getUsername()));
        return m;
    }

    /** v1.15 – eventId của Agent: ≤ 40 ký tự [A-Za-z0-9_-] (docs/01 0x0021). */
    public static final java.util.regex.Pattern EVENT_ID = java.util.regex.Pattern.compile("^[A-Za-z0-9_-]{1,40}$");

    /** v1.15 – tiền tố details của lần quét lúc phát đề (Agent cũ không gửi severity → suy ra INFO). */
    static final String SWEEP_PREFIX = "Khi phát đề";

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
        return save(req.roomId(), req.title(), req.durationMinutes(), clean, user, null);
    }

    /**
     * v1.17 – đường tạo chung (4.1 và 21.8 tạo từ ngân hàng): kiểm tiêu đề / thời gian / phòng + validator chung rồi lưu
     * ca DRAFT. {@code auditExtra} thêm vào details của {@code CREATE_EXAM} (vd. {@code source=BANK, mode=VARIANTS…}).
     */
    public CreatedExam createValidated(Integer roomId, String title, Integer durationMinutes, JsonNode examData,
                                       AuthUser user, String auditExtra) {
        ExamValidator.validateHeader(title, durationMinutes);
        if (roomId == null || !rooms.existsById(roomId)) {
            throw ApiException.badRequest("Phòng máy " + roomId + " không tồn tại");
        }
        ObjectNode clean = ExamValidator.validateExamData(examData);
        return save(roomId, title, durationMinutes, clean, user, auditExtra);
    }

    private CreatedExam save(Integer roomId, String title, Integer durationMinutes, ObjectNode clean, AuthUser user,
                             String auditExtra) {
        Exam e = new Exam();
        e.setCreatedBy(user.id());
        e.setRoomId(roomId);
        e.setTitle(title.trim());
        e.setDurationMinutes(durationMinutes);
        e.setExamData(clean);
        e = exams.save(e);
        audit.log(user.id(), null, "CREATE_EXAM", "examId=" + e.getId() + ", " + e.getTitle()
                + (auditExtra == null ? "" : ", " + auditExtra));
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
        List<Exam> visible = list.stream().filter(e -> allowedRooms == null || allowedRooms.contains(e.getRoomId())).toList();
        Map<Integer, String> names = usernames(visible.stream().map(Exam::getCreatedBy).toList());
        return visible.stream().map(e -> summary(e, names.get(e.getCreatedBy()))).toList();
    }

    public ExamDetail detail(Integer id) {
        Exam e = find(id);
        return new ExamDetail(e.getId(), e.getRoomId(), e.getTitle(), e.getDurationMinutes(), e.getStatus(),
                e.getCreatedAt(), e.getStartedAt(), e.getEndedAt(), submissions.countByExamId(e.getId()), e.getExamData(),
                usernames(java.util.Collections.singleton(e.getCreatedBy())).get(e.getCreatedBy()));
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
            Map<Integer, Integer> assigned = Map.of();
            try {
                if (variants != null && SeatVariants.isVariants(current.getExamData())) {
                    // v1.17: DRAFT→ACTIVE + gán mã đề cho mọi máy của phòng trong CÙNG transaction
                    Object[] out = new Object[2];
                    Runnable work = () -> {
                        out[0] = exams.activate(id);
                        out[1] = (Integer) out[0] > 0 ? variants.assignAll(current) : Map.<Integer, Integer>of();
                    };
                    if (tx != null) tx.executeWithoutResult(st -> work.run()); else work.run();
                    rows = (Integer) out[0];
                    @SuppressWarnings("unchecked") Map<Integer, Integer> m = (Map<Integer, Integer>) out[1];
                    assigned = m;
                } else {
                    rows = exams.activate(id);
                }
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
                if (s == null) {
                    skipped.add(c.getId());
                    continue;
                }
                Integer variant = assigned.get(c.getId());
                if (variant == null && variants != null) variant = variants.ensureVariant(active, c.getId());
                if (s.sendJson(Opcode.START_EXAM, ExamPayloads.startExam(active, remaining, c.getId(), shuffle, variant))) {
                    computers.setStatus(c.getId(), ComputerStatus.IN_EXAM);
                    publisher.publishStatus(c, ComputerStatus.IN_EXAM);
                    if (hands != null) hands.onExamStarted(c.getId()); // v1.11: Kiosk không có giơ tay
                    if (activity != null) activity.record(c, vn.edu.vku.labmaster.entity.ActivityType.EXAM_START,
                            vn.edu.vku.labmaster.entity.ActivitySeverity.INFO, "#" + id + " " + active.getTitle());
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
        boolean[] won = {false};
        Exam exam;
        try {
            exam = find(id);
            roomLocks.run(exam.getRoomId(), () -> {
                if (exams.markFinished(id) == 0) return;
                won[0] = true;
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
            return;
        }
        // v1.17: thống kê ngân hàng câu hỏi – đúng 1 lần (chỉ lời gọi thắng cổng ENDING→FINISHED), transaction riêng
        if (won[0] && bankStats != null) {
            try {
                bankStats.onExamFinished(exam);
            } catch (Exception e) {
                log.error("Cập nhật thống kê ngân hàng câu hỏi cho ca #{} lỗi", id, e);
            }
        }
    }

    /** v1.9 – phân tích sau thi (docs/03 Mục 4.7). */
    public ExamAnalytics analytics(Integer id) {
        Exam e = find(id);
        List<ExamSubmission> subs = submissions.findByExamIdOrderBySubmittedAtAsc(id);
        Map<Integer, String> names = new HashMap<>();
        Set<Integer> ids = subs.stream().map(ExamSubmission::getComputerId).collect(Collectors.toSet());
        if (!ids.isEmpty()) computers.findAllById(ids).forEach(c -> names.put(c.getId(), c.getComputerName()));
        Map<Integer, Integer> variantOf = variants == null ? Map.of() : variants.variantsOf(e);
        return ExamAnalyticsCalculator.compute(e, subs, cid -> names.getOrDefault(cid, "#" + cid), variantOf::get);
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

        // v1.15: điểm rủi ro + kết luận theo máy
        Map<Integer, List<ExamViolation>> byComputer = vios.stream().collect(Collectors.groupingBy(ExamViolation::getComputerId));
        Map<Integer, ExamIntegrityReview> verdicts = new HashMap<>();
        if (reviews != null) reviews.findByExamId(id).forEach(r -> verdicts.put(r.getComputerId(), r));
        Map<Integer, Integer> variantOf = variants == null ? Map.of() : variants.variantsOf(e);
        List<SubmissionDto> subDtos = subs.stream().map(s -> toDto(s, name.apply(s.getComputerId()),
                byComputer.getOrDefault(s.getComputerId(), List.of()), verdicts.get(s.getComputerId()),
                variantOf.get(s.getComputerId()))).toList();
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
            if (saved != null && activity != null) {
                activity.record(session, vn.edu.vku.labmaster.entity.ActivityType.EXAM_SUBMIT,
                        vn.edu.vku.labmaster.entity.ActivitySeverity.INFO, "#" + examId + (saved.isAutoSubmitted() ? " (tự nộp)" : ""));
            }

            if (saved != null) {
                SubmissionDto dto = toDto(saved, session.computerName(),
                        violations.findByExamIdAndComputerIdOrderByDetectedAtAscIdAsc(examId, session.computerId()),
                        reviews == null ? null : reviews.findByExamIdAndComputerId(examId, session.computerId()).orElse(null),
                        variants == null ? null : variants.variantOf(exam, session.computerId()));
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
        String eventId = parseEventId(body);
        ViolationSeverity severity = parseSeverity(body, type, details);
        saveViolation(exam.getId(), exam.getRoomId(), session.computerId(), session.computerName(), type, details, eventId, severity);
        if (activity != null) activity.record(session, vn.edu.vku.labmaster.entity.ActivityType.VIOLATION,
                severity == ViolationSeverity.INFO ? vn.edu.vku.labmaster.entity.ActivitySeverity.INFO
                        : vn.edu.vku.labmaster.entity.ActivitySeverity.CRIT,
                type.name() + (details == null ? "" : " · " + details));
    }

    /** v1.15: eventId hợp lệ hoặc null (thiếu / sai định dạng). */
    static String parseEventId(JsonNode body) {
        JsonNode n = body.get("eventId");
        if (n == null || n.isNull() || !n.isTextual()) return null;
        String v = n.asText();
        return EVENT_ID.matcher(v).matches() ? v : null;
    }

    /**
     * v1.15: severity tường minh (WARN | INFO; giá trị lạ → WARN). Agent cũ không gửi → INFO nếu TOOL_BLOCKED và details
     * bắt đầu "Khi phát đề" (lần quét lúc phát đề), còn lại WARN.
     */
    static ViolationSeverity parseSeverity(JsonNode body, ViolationType type, String details) {
        JsonNode n = body.get("severity");
        if (n != null && !n.isNull()) {
            return "INFO".equalsIgnoreCase(n.asText().trim()) ? ViolationSeverity.INFO : ViolationSeverity.WARN;
        }
        return inferLegacySeverity(type, details);
    }

    static ViolationSeverity inferLegacySeverity(ViolationType type, String details) {
        return type == ViolationType.TOOL_BLOCKED && details != null && details.startsWith(SWEEP_PREFIX)
                ? ViolationSeverity.INFO : ViolationSeverity.WARN;
    }

    /** Gọi trong lock của phòng khi máy đang IN_EXAM bị mất kết nối. */
    public void recordDisconnect(Computer c) {
        recordDisconnect(c, null);
    }

    /**
     * v1.19: {@code lostAt} = lúc nhận gói CUỐI từ máy (ClientSession.lastSeen) – mốc thật của sự cố. Máy rớt im lặng
     * (rút dây / mất Wi-Fi) chỉ bị phát hiện sau 10–12 s (OfflineScanner); trước đây lấy "lúc phát hiện" làm mốc nên
     * {@link #recordReconnect} tính thiếu tới ~12 s → rời Kiosk thật (Agent mở sau 15 s kể từ gói cuối) vẫn ghi
     * "chưa rời Kiosk". null → lúc này.
     */
    public void recordDisconnect(Computer c, LocalDateTime lostAt) {
        exams.findFirstByRoomIdAndStatusIn(c.getRoomId(), RUNNING).ifPresent(exam -> {
            if (!submissions.existsByExamIdAndComputerId(exam.getId(), c.getId())) {
                saveViolation(exam.getId(), exam.getRoomId(), c.getId(), c.getComputerName(), ViolationType.AGENT_DISCONNECTED,
                        "Mất kết nối với máy chủ", null, ViolationSeverity.WARN, lostAt);
            }
        });
    }

    /** v1.8.9: máy mất kết nối ≥ ngưỡng Fail-safe → Agent đã thoát Kiosk (luật Fail-safe 15 s), coi như đã rời bài. */
    public static final long LEFT_EXAM_SECONDS = 15;

    /**
     * v1.8.9 – máy đang thi kết nối lại (StateRestorer): tính thời gian mất kết nối từ vi phạm AGENT_DISCONNECTED chưa
     * được "đóng"; ≥ {@link #LEFT_EXAM_SECONDS} → ghi thêm vi phạm (còi đỏ cho giảng viên) "Rời bài thi N giây". Rút dây
     * mạng để thoát Kiosk tra cứu rồi cắm lại → giảng viên thấy ngay, có bằng chứng trong bảng vi phạm / báo cáo.
     * @return số giây mất kết nối (null nếu không có lần mất kết nối nào chưa đóng)
     */
    public Long recordReconnect(Exam exam, Computer c) {
        ExamViolation last = violations.findFirstByExamIdAndComputerIdAndViolationTypeOrderByDetectedAtDesc(
                exam.getId(), c.getId(), ViolationType.AGENT_DISCONNECTED).orElse(null);
        if (last == null || last.getDetails() == null || !last.getDetails().startsWith("Mất kết nối")) return null;
        long seconds = java.time.Duration.between(last.getDetectedAt(), LocalDateTime.now()).toSeconds();
        if (seconds >= LEFT_EXAM_SECONDS) {
            saveViolation(exam.getId(), exam.getRoomId(), c.getId(), c.getComputerName(), ViolationType.AGENT_DISCONNECTED,
                    "Kết nối lại sau " + seconds + " giây – máy đã RỜI bài thi (Kiosk tự mở sau 15 s mất kết nối), có thể đã tra cứu",
                    null, ViolationSeverity.WARN);
        } else {
            saveViolation(exam.getId(), exam.getRoomId(), c.getId(), c.getComputerName(), ViolationType.AGENT_DISCONNECTED,
                    "Kết nối lại sau " + seconds + " giây (chưa rời Kiosk)", null, ViolationSeverity.WARN);
        }
        return seconds;
    }

    // ------------------------------------------------------------------ dùng bởi StateRestorer / khởi động

    public Optional<Exam> runningExam(Integer roomId) {
        return exams.findFirstByRoomIdAndStatusIn(roomId, RUNNING);
    }

    /** Đề (đã xáo theo máy nếu bật) với remainingSeconds tính lại – dùng bởi StateRestorer. */
    public Map<String, Object> startPayload(Exam e, int computerId) {
        Integer variant = variants == null ? null : variants.ensureVariant(e, computerId); // v1.17: máy vào sau
        return ExamPayloads.startExam(e, remainingSeconds(e), computerId, shuffle, variant);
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

    private LockTimers lockTimers;

    /** v1.19 (setter – giữ test cũ): khóa có thời hạn đặt trong lúc thi → hết thi khóa lại kèm số giây còn lại. */
    @org.springframework.beans.factory.annotation.Autowired
    public void setV119(LockTimers lockTimers) {
        this.lockTimers = lockTimers;
    }

    /**
     * Máy hết thi: khóa lại nếu lock_requested, ngược lại ONLINE. Gửi lỗi → không đổi status.
     * v1.19: khóa có thời hạn (durationMinutes) đặt khi máy đang thi → LOCK_MACHINE kèm {@code autoUnlockSeconds} còn
     * lại và status kèm {@code autoUnlockAt} như StateRestorer – trước đây màn hình khóa / thẻ Dashboard không có đếm ngược.
     */
    void returnToNormal(Computer c, ClientSession s) {
        ComputerStatus target;
        boolean ok;
        LocalDateTime unlockAt = null;
        if (c.isLockRequested()) {
            Integer remaining = lockTimers == null ? null : lockTimers.remainingSeconds(c.getId());
            Map<String, Object> lp = CommandService.lockPayload(c.getLockMessage(), null, remaining);
            ok = lp.isEmpty() ? s.send(Opcode.LOCK_MACHINE) : s.sendJson(Opcode.LOCK_MACHINE, lp);
            target = ComputerStatus.LOCKED;
            if (remaining != null) unlockAt = lockTimers.unlockAtLocal(c.getId());
        } else {
            ok = !s.isClosed();
            target = ComputerStatus.ONLINE;
        }
        if (ok) {
            computers.setStatus(c.getId(), target);
            if (unlockAt == null) publisher.publishStatus(c, target);
            else publisher.publishStatus(c, target, c.getRoomId(), Map.of("autoUnlockAt", unlockAt));
        }
    }

    private boolean acceptsFrom(Exam exam, ClientSession s) {
        return exam != null && RUNNING.contains(exam.getStatus()) && Objects.equals(exam.getRoomId(), s.roomId());
    }

    private ExamSubmission buildSubmission(Exam exam, ClientSession session, JsonNode body) {
        JsonNode answers = body.path("answers");
        ArrayNode clean = JsonNodeFactory.instance.arrayNode();
        // v1.9: chỉ các câu máy này nhận (ngân hàng câu hỏi) – questionId ngoài tập bị bỏ qua
        // v1.17: seedKey = computerId, hoặc -mã đề ở chế độ MÃ ĐỀ (cùng hàm với lúc phát đề)
        Integer variant = variants == null ? null : variants.ensureVariant(exam, session.computerId());
        int seedKey = ExamShuffler.seedKey(exam.getExamData(), session.computerId(), variant);
        List<JsonNode> mine = ExamShuffler.questionsFor(exam.getExamData(), exam.getId(), seedKey, shuffle);
        Map<Long, JsonNode> byId = new HashMap<>();
        mine.forEach(q -> byId.put(q.path("id").asLong(), q));
        if (answers.isArray()) {
            int limit = 0;
            for (JsonNode a : answers) {
                if (++limit > 500) break;
                if (!a.has("questionId") || !a.get("questionId").canConvertToLong()) continue;
                long qid = a.get("questionId").asLong();
                JsonNode q = byId.get(qid);
                if (q == null) continue;
                ObjectNode o = clean.addObject();
                o.put("questionId", qid);
                if ("SHORT".equals(ExamValidator.typeOf(q))) {
                    o.putNull("selected");
                    JsonNode t = a.get("text");
                    String text = t == null || t.isNull() ? "" : truncate(t.asText().trim(), ExamValidator.MAX_TEXT);
                    if (text.isEmpty()) o.putNull("text"); else o.put("text", text);
                    continue;
                }
                JsonNode sel = a.get("selected");
                // Chữ cái theo thứ tự HIỂN THỊ trên máy → chữ cái gốc của đề, sắp xếp (lưu & chấm theo đề gốc)
                String orig = sel == null || sel.isNull() ? null : ExamShuffler.toOriginalSelection(q, exam.getId(),
                        seedKey, truncate(sel.asText(), 6), shuffle);
                if (orig == null) o.putNull("selected"); else o.put("selected", orig);
            }
        }
        ExamScoring.Result r = ExamScoring.score(mine, clean);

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

    private void saveViolation(Integer examId, Integer roomId, Integer computerId, String computerName, ViolationType type,
                               String details, String eventId, ViolationSeverity severity) {
        saveViolation(examId, roomId, computerId, computerName, type, details, eventId, severity, null);
    }

    private void saveViolation(Integer examId, Integer roomId, Integer computerId, String computerName, ViolationType type,
                               String details, String eventId, ViolationSeverity severity, LocalDateTime detectedAt) {
        ExamViolation nv = new ExamViolation(examId, computerId, type, details, eventId, severity);
        if (detectedAt != null && !detectedAt.isAfter(LocalDateTime.now())) nv.setDetectedAt(detectedAt);
        ExamViolation v = violations.save(nv);
        // v1.15: điểm rủi ro MỚI của máy (gồm vi phạm vừa lưu)
        List<ExamViolation> mine = new ArrayList<>(violations.findByExamIdAndComputerIdOrderByDetectedAtAscIdAsc(examId, computerId));
        if (v != null && mine.stream().noneMatch(x -> x == v || (x.getId() != null && x.getId().equals(v.getId())))) mine.add(v);
        IntegrityScorer.Result risk = IntegrityScorer.score(mine);
        Map<String, Object> ev = new LinkedHashMap<>();
        ev.put("examId", examId);
        ev.put("computerId", computerId);
        ev.put("computerName", computerName);
        ev.put("violationType", type.name());
        ev.put("details", details);
        ev.put("detectedAt", v == null ? null : v.getDetectedAt());
        ev.put("violationId", v == null ? null : v.getId());
        ev.put("eventId", eventId);
        ev.put("severity", (severity == null ? ViolationSeverity.WARN : severity).name());
        ev.put("riskScore", risk.score());
        ev.put("riskLevel", risk.level().name());
        publisher.send("/topic/exams/" + examId + "/alerts", roomId, ev);
        log.warn("VI PHẠM ca #{}: {} {} [{}] ({})", examId, computerName, type, severity, details);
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
        return summary(e, usernames(java.util.Collections.singleton(e.getCreatedBy())).get(e.getCreatedBy()));
    }

    private ExamSummary summary(Exam e, String createdByUsername) {
        int k = SeatVariants.variantCount(e.getExamData());
        return new ExamSummary(e.getId(), e.getRoomId(), e.getTitle(), e.getDurationMinutes(), e.getStatus(),
                e.getCreatedAt(), e.getStartedAt(), e.getEndedAt(), submissions.countByExamId(e.getId()),
                SeatVariants.mode(e.getExamData()), k == 0 ? null : k, createdByUsername);
    }

    private static SubmissionDto toDto(ExamSubmission s, String computerName, List<ExamViolation> vios, ExamIntegrityReview review,
                                       Integer variantCode) {
        IntegrityScorer.Result risk = IntegrityScorer.score(vios);
        IntegrityVerdict verdict = review == null ? null : review.getVerdict();
        boolean voidScore = review != null && review.isVoidScore();
        return new SubmissionDto(s.getComputerId(), computerName, s.getStudentCode(), s.getStudentName(),
                s.getCorrectCount(), s.getTotalQuestions(), s.getScore(), s.isAutoSubmitted(), s.getSubmittedAt(),
                risk.score(), risk.level().name(), verdict == null ? null : verdict.name(), voidScore,
                IntegrityScorer.finalScore(s.getScore(), verdict, voidScore), variantCode);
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
