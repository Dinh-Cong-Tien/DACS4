package vn.edu.vku.labmaster.service;

import com.fasterxml.jackson.databind.JsonNode;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import vn.edu.vku.labmaster.config.LabmasterProperties;
import vn.edu.vku.labmaster.dto.ApiException;
import vn.edu.vku.labmaster.dto.IntegrityDtos.CaptureRequest;
import vn.edu.vku.labmaster.dto.IntegrityDtos.CaptureResult;
import vn.edu.vku.labmaster.entity.*;
import vn.edu.vku.labmaster.repository.ComputerRepository;
import vn.edu.vku.labmaster.repository.ExamEvidenceRepository;
import vn.edu.vku.labmaster.repository.ExamRepository;
import vn.edu.vku.labmaster.repository.ExamViolationRepository;
import vn.edu.vku.labmaster.security.AuthUser;
import vn.edu.vku.labmaster.tcp.ClientSession;
import vn.edu.vku.labmaster.tcp.EvidenceCodec;
import vn.edu.vku.labmaster.tcp.Json;
import vn.edu.vku.labmaster.tcp.Opcode;
import vn.edu.vku.labmaster.tcp.SessionRegistry;
import vn.edu.vku.labmaster.websocket.ComputerStatusPublisher;

import java.io.IOException;
import java.nio.file.*;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.LocalDateTime;
import java.time.format.DateTimeParseException;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.LongSupplier;

/**
 * v1.15 – ảnh bằng chứng gian lận (docs/01 0x0025 / 0x0026, docs/03 Mục 19, docs/05 Mục 14).
 *
 * <ul>
 *   <li>Nhận {@code VIOLATION_EVIDENCE}: kiểm định dạng / ca thi / hạn mức → lưu file
 *       {@code <labmaster.evidence.dir>/<examId>/<id>.jpg} + dòng {@code exam_evidence} → đẩy
 *       {@code /topic/exams/{id}/evidence}. Sai → WARN và bỏ qua, KHÔNG đóng kết nối.</li>
 *   <li>Giảng viên bấm "Chụp màn hình ngay" → gửi {@code CAPTURE_EVIDENCE} (1 yêu cầu / 10 s / máy), nhớ
 *       requestId → userId 2 phút để ghi {@code requested_by} khi ảnh MANUAL về.</li>
 * </ul>
 */
@Service
public class EvidenceService {

    private static final Logger log = LoggerFactory.getLogger(EvidenceService.class);

    public static final int MAX_PER_COMPUTER = 60;
    public static final Duration FINISHED_GRACE = Duration.ofSeconds(120);
    public static final long CAPTURE_INTERVAL_MS = 10_000;
    public static final long REQUEST_TTL_MS = 120_000;
    static final int MAX_CAPTURE_TARGETS = 200;

    private record PendingRequest(Integer userId, Integer examId, Integer computerId, long expiresAtMs) {}

    private final ExamRepository exams;
    private final ExamViolationRepository violations;
    private final ExamEvidenceRepository evidence;
    private final ComputerRepository computers;
    private final SessionRegistry registry;
    private final ComputerStatusPublisher publisher;
    private final AuditService audit;
    private final Path baseDir;
    private final LongSupplier clock;
    private final PerKeyRateLimiter captureLimiter;
    private final Map<String, PendingRequest> pending = new ConcurrentHashMap<>();
    /** (examId:computerId) đã WARN vượt 60 ảnh – chỉ WARN 1 lần. */
    private final Set<String> capWarned = ConcurrentHashMap.newKeySet();
    private final SecureRandom random = new SecureRandom();

    @Autowired
    public EvidenceService(ExamRepository exams, ExamViolationRepository violations, ExamEvidenceRepository evidence,
                           ComputerRepository computers, SessionRegistry registry, ComputerStatusPublisher publisher,
                           AuditService audit, LabmasterProperties props) {
        this(exams, violations, evidence, computers, registry, publisher, audit,
                Paths.get(props.evidenceDir()), System::currentTimeMillis);
    }

    /** Cho unit test: thư mục + đồng hồ giả. */
    EvidenceService(ExamRepository exams, ExamViolationRepository violations, ExamEvidenceRepository evidence,
                    ComputerRepository computers, SessionRegistry registry, ComputerStatusPublisher publisher,
                    AuditService audit, Path baseDir, LongSupplier clock) {
        this.exams = exams;
        this.violations = violations;
        this.evidence = evidence;
        this.computers = computers;
        this.registry = registry;
        this.publisher = publisher;
        this.audit = audit;
        this.baseDir = baseDir.toAbsolutePath().normalize();
        this.clock = clock;
        this.captureLimiter = new PerKeyRateLimiter(1, CAPTURE_INTERVAL_MS, clock);
    }

    // ------------------------------------------------------------------ TCP 0x0025

    /** @return evidence đã lưu, null nếu bị bỏ qua (luôn kèm log WARN khi sai). */
    public ExamEvidence onEvidence(ClientSession session, byte[] payload) {
        EvidenceCodec.Decoded d;
        JsonNode meta;
        try {
            d = EvidenceCodec.decode(payload);
            meta = Json.MAPPER.readTree(d.json());
        } catch (IllegalArgumentException | IOException e) {
            log.warn("VIOLATION_EVIDENCE sai định dạng từ {}: {} – bỏ qua", session.describe(), e.getMessage());
            return null;
        }
        if (meta == null || !meta.isObject()) {
            log.warn("VIOLATION_EVIDENCE: JSON không phải object từ {} – bỏ qua", session.describe());
            return null;
        }
        int examId = meta.path("examId").asInt(-1);
        EvidenceKind kind;
        try {
            kind = EvidenceKind.valueOf(meta.path("kind").asText(""));
        } catch (IllegalArgumentException e) {
            log.warn("VIOLATION_EVIDENCE: kind '{}' không hợp lệ từ {} – bỏ qua", meta.path("kind").asText(), session.describe());
            return null;
        }
        String eventId = null;
        JsonNode ev = meta.get("eventId");
        if (ev != null && !ev.isNull()) {
            eventId = ev.asText();
            if (!ExamService.EVENT_ID.matcher(eventId).matches()) {
                log.warn("VIOLATION_EVIDENCE: eventId sai định dạng từ {} – bỏ qua", session.describe());
                return null;
            }
        }
        Integer computerId = session.computerId();
        Exam exam = exams.findById(examId).orElse(null);
        if (!accepts(exam, session)) {
            log.warn("VIOLATION_EVIDENCE cho ca #{} không nhận từ {} (không thuộc phòng / không đang thi) – bỏ qua",
                    examId, session.describe());
            return null;
        }
        String capKey = examId + ":" + computerId;
        if (evidence.countByExamIdAndComputerId(examId, computerId) >= MAX_PER_COMPUTER) {
            if (capWarned.add(capKey)) {
                log.warn("Máy {} đã đủ {} ảnh bằng chứng ở ca #{} – bỏ qua các ảnh tiếp theo", session.describe(),
                        MAX_PER_COMPUTER, examId);
            }
            return null;
        }

        ExamEvidence e = new ExamEvidence();
        e.setExamId(examId);
        e.setComputerId(computerId);
        e.setKind(kind);
        e.setEventId(eventId);
        e.setSizeBytes(d.jpeg().length);
        e.setForegroundProcess(text(meta, "foregroundProcess", 120));
        e.setForegroundTitle(text(meta, "foregroundTitle", 200));
        JsonNode sc = meta.get("screens");
        if (sc != null && sc.canConvertToInt()) e.setScreens(Math.max(0, Math.min(64, sc.asInt())));
        e.setCapturedAt(parseTime(meta.path("capturedAt").asText(null)));
        if (kind == EvidenceKind.VIOLATION) {
            String vt = text(meta, "violationType", 50);
            ExamViolation v = eventId == null ? null
                    : violations.findFirstByExamIdAndComputerIdAndEventIdOrderByIdDesc(examId, computerId, eventId).orElse(null);
            if (v != null) {
                e.setViolationId(v.getId());
                vt = v.getViolationType().name();
            } else if (vt != null) {
                try {
                    vt = ViolationType.valueOf(vt).name();
                } catch (IllegalArgumentException ex) {
                    vt = null;
                }
            }
            e.setViolationType(vt);
        } else {
            PendingRequest p = eventId == null ? null : takePending(eventId);
            if (p != null && Objects.equals(p.examId(), examId) && Objects.equals(p.computerId(), computerId)) {
                e.setRequestedBy(p.userId());
            }
        }
        e.setFileName(""); // đặt lại sau khi có id
        ExamEvidence saved;
        try {
            saved = evidence.save(e);
            String rel = examId + "/" + saved.getId() + ".jpg";
            Path dst = resolve(rel);
            Files.createDirectories(dst.getParent());
            Path tmp = Files.createTempFile(dst.getParent(), "." + saved.getId() + "-", ".tmp");
            try {
                Files.write(tmp, d.jpeg());
                try {
                    Files.move(tmp, dst, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
                } catch (AtomicMoveNotSupportedException ex) {
                    Files.move(tmp, dst, StandardCopyOption.REPLACE_EXISTING);
                }
            } finally {
                Files.deleteIfExists(tmp);
            }
            saved.setFileName(rel);
            saved = evidence.save(saved);
        } catch (Exception ex) {
            log.warn("Lưu ảnh bằng chứng ca #{} từ {} thất bại: {}", examId, session.describe(), ex.toString());
            if (e.getId() != null) {
                try {
                    evidence.deleteById(e.getId());
                } catch (Exception ignore) {
                    // dòng mồ côi không có file → 19.3 trả 404
                }
            }
            return null;
        }

        Map<String, Object> msg = new LinkedHashMap<>();
        msg.put("examId", examId);
        msg.put("computerId", computerId);
        msg.put("evidenceId", saved.getId());
        msg.put("violationId", saved.getViolationId());
        msg.put("kind", kind.name());
        msg.put("capturedAt", saved.getCapturedAt());
        publisher.send("/topic/exams/" + examId + "/evidence", exam.getRoomId(), msg);
        log.info("Ảnh bằng chứng #{} ({}, {} byte) ca #{} từ {}", saved.getId(), kind, d.jpeg().length, examId,
                session.describe());
        return saved;
    }

    /** Ca ACTIVE/ENDING của đúng phòng máy gửi, hoặc FINISHED trong vòng 120 s. */
    boolean accepts(Exam exam, ClientSession s) {
        if (exam == null || !Objects.equals(exam.getRoomId(), s.roomId())) return false;
        if (exam.getStatus() == ExamStatus.ACTIVE || exam.getStatus() == ExamStatus.ENDING) return true;
        if (exam.getStatus() != ExamStatus.FINISHED || exam.getEndedAt() == null) return false;
        LocalDateTime now = nowLocal();
        return !exam.getEndedAt().plus(FINISHED_GRACE).isBefore(now);
    }

    // ------------------------------------------------------------------ REST 19.3

    /** File ảnh của evidence thuộc ca thi; không có / file mất → 404. */
    public Path imagePath(Integer examId, Long evidenceId) {
        ExamEvidence e = evidenceId == null ? null : evidence.findByIdAndExamId(evidenceId, examId).orElse(null);
        if (e == null || e.getFileName() == null || e.getFileName().isBlank()) {
            throw ApiException.notFound("Không tìm thấy ảnh bằng chứng #" + evidenceId);
        }
        Path p;
        try {
            p = resolve(e.getFileName());
        } catch (IllegalArgumentException ex) {
            throw ApiException.notFound("Không tìm thấy ảnh bằng chứng #" + evidenceId);
        }
        if (!Files.isRegularFile(p)) throw ApiException.notFound("File ảnh bằng chứng #" + evidenceId + " không còn trên Server");
        return p;
    }

    /** v1.15: xóa thư mục ảnh của 1 ca thi (dùng khi xóa ca thi). Lỗi → WARN. */
    public void deleteExamFiles(Integer examId) {
        Path dir = baseDir.resolve(String.valueOf(examId)).normalize();
        if (!dir.startsWith(baseDir) || !Files.isDirectory(dir)) return;
        try (var walk = Files.walk(dir)) {
            walk.sorted(Comparator.reverseOrder()).forEach(p -> {
                try {
                    Files.deleteIfExists(p);
                } catch (IOException ex) {
                    log.warn("Không xóa được {}: {}", p, ex.toString());
                }
            });
        } catch (IOException ex) {
            log.warn("Không xóa được thư mục ảnh bằng chứng ca #{}: {}", examId, ex.toString());
        }
    }

    // ------------------------------------------------------------------ REST 19.6

    public CaptureResult capture(Exam exam, CaptureRequest req, AuthUser user) {
        if (exam.getStatus() != ExamStatus.ACTIVE && exam.getStatus() != ExamStatus.ENDING) {
            throw ApiException.conflict("INVALID_STATE", "Chỉ chụp màn hình được khi " + Terms.current().exam() + " đang diễn ra");
        }
        List<Integer> targets = new ArrayList<>();
        Map<Integer, Computer> inRoom = new LinkedHashMap<>();
        computers.findByRoomIdOrderByComputerNameAsc(exam.getRoomId()).forEach(c -> inRoom.put(c.getId(), c));
        if (req == null || req.computerIds() == null || req.computerIds().isEmpty()) {
            inRoom.values().stream().filter(c -> c.getStatus() == ComputerStatus.IN_EXAM).forEach(c -> targets.add(c.getId()));
        } else {
            if (req.computerIds().size() > MAX_CAPTURE_TARGETS) {
                throw ApiException.badRequest("Tối đa " + MAX_CAPTURE_TARGETS + " máy / lần");
            }
            for (Integer id : new LinkedHashSet<>(req.computerIds())) {
                if (id == null || !inRoom.containsKey(id)) {
                    throw ApiException.badRequest("Máy #" + id + " không thuộc phòng của " + Terms.current().exam());
                }
                targets.add(id);
            }
        }
        purgeExpired();
        List<Integer> dispatched = new ArrayList<>();
        List<Integer> offline = new ArrayList<>();
        List<Integer> limited = new ArrayList<>();
        for (Integer cid : targets) {
            ClientSession s = registry.get(cid);
            if (s == null || s.isClosed() || !Objects.equals(s.roomId(), exam.getRoomId())) {
                offline.add(cid);
                continue;
            }
            if (!captureLimiter.tryAcquire(cid)) {
                limited.add(cid);
                continue;
            }
            String requestId = newRequestId();
            pending.put(requestId, new PendingRequest(user == null ? null : user.id(), exam.getId(), cid,
                    clock.getAsLong() + REQUEST_TTL_MS));
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("examId", exam.getId());
            body.put("requestId", requestId);
            if (s.sendJson(Opcode.CAPTURE_EVIDENCE, body)) {
                dispatched.add(cid);
            } else {
                pending.remove(requestId);
                offline.add(cid);
            }
        }
        audit.log(user == null ? null : user.id(), dispatched.size() == 1 ? dispatched.get(0) : null, "CAPTURE_EVIDENCE",
                "exam=#" + exam.getId() + ", roomId=" + exam.getRoomId() + ", dispatched=" + dispatched
                        + ", offline=" + offline.size() + ", rateLimited=" + limited.size());
        return new CaptureResult(dispatched, offline, limited);
    }

    // ------------------------------------------------------------------ nội bộ

    private PendingRequest takePending(String requestId) {
        PendingRequest p = pending.remove(requestId);
        if (p == null || p.expiresAtMs() < clock.getAsLong()) return null;
        return p;
    }

    private void purgeExpired() {
        long now = clock.getAsLong();
        pending.values().removeIf(p -> p.expiresAtMs() < now);
    }

    /** Số yêu cầu chụp đang chờ (cho test). */
    int pendingRequests() {
        return pending.size();
    }

    private String newRequestId() {
        return String.format("r-%08x", random.nextInt());
    }

    Path resolve(String rel) {
        Path p = baseDir.resolve(rel).normalize();
        if (!p.startsWith(baseDir)) throw new IllegalArgumentException("đường dẫn ngoài thư mục bằng chứng");
        return p;
    }

    private LocalDateTime nowLocal() {
        return LocalDateTime.ofInstant(java.time.Instant.ofEpochMilli(clock.getAsLong()), java.time.ZoneId.systemDefault());
    }

    private static String text(JsonNode meta, String field, int max) {
        JsonNode n = meta.get(field);
        if (n == null || n.isNull()) return null;
        String s = n.asText().trim();
        if (s.isEmpty()) return null;
        return s.length() <= max ? s : s.substring(0, max);
    }

    private static LocalDateTime parseTime(String s) {
        if (s == null || s.isBlank()) return null;
        try {
            return LocalDateTime.parse(s.length() > 40 ? s.substring(0, 40) : s);
        } catch (DateTimeParseException e) {
            try {
                return java.time.OffsetDateTime.parse(s).atZoneSameInstant(java.time.ZoneId.systemDefault()).toLocalDateTime();
            } catch (DateTimeParseException e2) {
                return null;
            }
        }
    }
}
