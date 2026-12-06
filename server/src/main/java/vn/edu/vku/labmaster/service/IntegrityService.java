package vn.edu.vku.labmaster.service;

import org.springframework.stereotype.Service;
import vn.edu.vku.labmaster.dto.ApiException;
import vn.edu.vku.labmaster.dto.IntegrityDtos.*;
import vn.edu.vku.labmaster.entity.*;
import vn.edu.vku.labmaster.repository.*;
import vn.edu.vku.labmaster.security.AuthUser;
import vn.edu.vku.labmaster.websocket.ComputerStatusPublisher;

import java.time.Duration;
import java.time.LocalDateTime;
import java.util.*;

/**
 * v1.15 – tổng hợp điểm rủi ro, dòng thời gian vi phạm + ảnh bằng chứng, xem xét vi phạm và kết luận gian lận
 * (docs/03 Mục 19, docs/05 Mục 14). Điểm rủi ro KHÔNG lưu – tính lại mỗi lần đọc bằng {@link IntegrityScorer}.
 */
@Service
public class IntegrityService {

    public static final int MAX_NOTE = 500;

    private final ExamSubmissionRepository submissions;
    private final ExamViolationRepository violations;
    private final ExamEvidenceRepository evidence;
    private final ExamIntegrityReviewRepository reviews;
    private final ComputerRepository computers;
    private final UserRepository users;
    private final ComputerStatusPublisher publisher;
    private final AuditService audit;

    public IntegrityService(ExamSubmissionRepository submissions, ExamViolationRepository violations,
                            ExamEvidenceRepository evidence, ExamIntegrityReviewRepository reviews,
                            ComputerRepository computers, UserRepository users, ComputerStatusPublisher publisher,
                            AuditService audit) {
        this.submissions = submissions;
        this.violations = violations;
        this.evidence = evidence;
        this.reviews = reviews;
        this.computers = computers;
        this.users = users;
        this.publisher = publisher;
        this.audit = audit;
    }

    // ------------------------------------------------------------------ dữ liệu của 1 ca

    /** Ảnh chụp toàn bộ dữ liệu chống gian lận của 1 ca (đọc 1 lần, nhóm theo máy). */
    private final class Data {
        final Exam exam;
        final Map<Integer, ExamSubmission> subs = new HashMap<>();
        final Map<Integer, List<ExamViolation>> vios = new HashMap<>();
        final Map<Integer, List<ExamEvidence>> evs = new HashMap<>();
        final Map<Integer, ExamIntegrityReview> verdicts = new HashMap<>();
        final Map<Integer, String> names = new HashMap<>();
        final Map<Integer, String> usernames = new HashMap<>();

        Data(Exam exam) {
            this.exam = exam;
            Integer id = exam.getId();
            for (ExamSubmission s : submissions.findByExamIdOrderBySubmittedAtAsc(id)) subs.put(s.getComputerId(), s);
            List<ExamViolation> all = new ArrayList<>(violations.findByExamIdOrderByDetectedAtDesc(id));
            all.sort(Comparator.comparing(ExamViolation::getDetectedAt, Comparator.nullsFirst(Comparator.naturalOrder()))
                    .thenComparing(ExamViolation::getId, Comparator.nullsFirst(Comparator.naturalOrder())));
            for (ExamViolation v : all) vios.computeIfAbsent(v.getComputerId(), k -> new ArrayList<>()).add(v);
            for (ExamEvidence e : evidence.findByExamIdOrderByIdAsc(id)) {
                evs.computeIfAbsent(e.getComputerId(), k -> new ArrayList<>()).add(e);
            }
            for (ExamIntegrityReview r : reviews.findByExamId(id)) verdicts.put(r.getComputerId(), r);
            Set<Integer> cids = computerIds();
            if (!cids.isEmpty()) computers.findAllById(cids).forEach(c -> names.put(c.getId(), c.getComputerName()));
            Set<Integer> uids = new HashSet<>();
            all.forEach(v -> { if (v.getReviewedBy() != null) uids.add(v.getReviewedBy()); });
            evs.values().forEach(l -> l.forEach(e -> { if (e.getRequestedBy() != null) uids.add(e.getRequestedBy()); }));
            verdicts.values().forEach(r -> { if (r.getReviewedBy() != null) uids.add(r.getReviewedBy()); });
            if (!uids.isEmpty()) users.findAllById(uids).forEach(u -> usernames.put(u.getId(), u.getUsername()));
        }

        Set<Integer> computerIds() {
            Set<Integer> s = new LinkedHashSet<>(subs.keySet());
            s.addAll(vios.keySet());
            s.addAll(evs.keySet());
            s.addAll(verdicts.keySet());
            return s;
        }

        String user(Integer id) {
            return id == null ? null : usernames.get(id);
        }

        String name(Integer cid) {
            return names.getOrDefault(cid, "#" + cid);
        }

        IntegrityStudent student(Integer cid) {
            ExamSubmission sub = subs.get(cid);
            List<ExamViolation> vs = vios.getOrDefault(cid, List.of());
            IntegrityScorer.Result risk = IntegrityScorer.score(vs);
            int pending = (int) vs.stream().filter(v -> IntegrityScorer.counts(v) && v.getReviewStatus() == ReviewStatus.PENDING).count();
            LocalDateTime last = vs.stream().map(ExamViolation::getDetectedAt).filter(Objects::nonNull)
                    .max(Comparator.naturalOrder()).orElse(null);
            ExamIntegrityReview r = verdicts.get(cid);
            IntegrityVerdict verdict = r == null ? null : r.getVerdict();
            boolean voidScore = r != null && r.isVoidScore();
            return new IntegrityStudent(cid, name(cid), sub == null ? null : sub.getStudentCode(),
                    sub == null ? null : sub.getStudentName(), sub != null, sub == null ? null : sub.getScore(),
                    IntegrityScorer.finalScore(sub == null ? null : sub.getScore(), verdict, voidScore),
                    risk.score(), risk.level().name(), risk.counts(), pending,
                    evs.getOrDefault(cid, List.of()).size(), last, verdict == null ? null : verdict.name(), voidScore,
                    r == null ? null : r.getNote(), r == null ? null : user(r.getReviewedBy()),
                    r == null ? null : r.getReviewedAt());
        }

        EvidenceDto evidenceDto(ExamEvidence e) {
            return new EvidenceDto(e.getId(), e.getKind().name(), e.getViolationType(), e.getCapturedAt(), e.getReceivedAt(),
                    e.getForegroundProcess(), e.getForegroundTitle(), e.getScreens(), e.getSizeBytes(),
                    user(e.getRequestedBy()));
        }
    }

    // ------------------------------------------------------------------ 19.1 / 19.2

    public IntegrityOverview overview(Exam exam) {
        Data d = new Data(exam);
        List<IntegrityStudent> students = d.computerIds().stream().map(d::student)
                .sorted(Comparator.comparingInt(IntegrityStudent::riskScore).reversed()
                        .thenComparing(IntegrityStudent::computerName, Comparator.nullsLast(String.CASE_INSENSITIVE_ORDER)))
                .toList();
        int high = 0, medium = 0, low = 0, none = 0, pending = 0, evCount = 0, cheating = 0;
        for (IntegrityStudent s : students) {
            switch (IntegrityScorer.Level.valueOf(s.riskLevel())) {
                case HIGH -> high++;
                case MEDIUM -> medium++;
                case LOW -> low++;
                default -> none++;
            }
            pending += s.pendingCount();
            evCount += s.evidenceCount();
            if (IntegrityVerdict.CHEATING.name().equals(s.verdict())) cheating++;
        }
        return new IntegrityOverview(exam.getId(), exam.getStatus(), exam.getStartedAt(), IntegrityScorer.WEIGHTS,
                new IntegritySummary(high, medium, low, none, pending, evCount, cheating), students);
    }

    public IntegrityDetail detail(Exam exam, Integer computerId) {
        Data d = new Data(exam);
        requireBelongs(d, computerId);
        IntegrityStudent st = d.student(computerId);
        List<ExamViolation> vs = d.vios.getOrDefault(computerId, List.of());
        List<ExamEvidence> evs = d.evs.getOrDefault(computerId, List.of());
        Map<Long, List<EvidenceDto>> byViolation = new HashMap<>();
        Map<String, List<EvidenceDto>> byEvent = new HashMap<>();
        List<EvidenceDto> manual = new ArrayList<>();
        for (ExamEvidence e : evs) {
            EvidenceDto dto = d.evidenceDto(e);
            if (e.getKind() == EvidenceKind.MANUAL) manual.add(dto);
            else if (e.getViolationId() != null) byViolation.computeIfAbsent(e.getViolationId(), k -> new ArrayList<>()).add(dto);
            else if (e.getEventId() != null) byEvent.computeIfAbsent(e.getEventId(), k -> new ArrayList<>()).add(dto);
        }
        LocalDateTime started = exam.getStartedAt();
        List<IntegrityEvent> events = new ArrayList<>();
        for (ExamViolation v : vs) {
            List<EvidenceDto> list = new ArrayList<>(byViolation.getOrDefault(v.getId(), List.of()));
            // ảnh về TRƯỚC khi nối được (violation_id null) – nối theo eventId lúc đọc
            if (v.getEventId() != null) list.addAll(byEvent.getOrDefault(v.getEventId(), List.of()));
            Long offset = started == null || v.getDetectedAt() == null ? null
                    : Math.max(0, Duration.between(started, v.getDetectedAt()).getSeconds());
            events.add(new IntegrityEvent(v.getId(), v.getViolationType().name(),
                    (v.getSeverity() == null ? ViolationSeverity.WARN : v.getSeverity()).name(), v.getDetails(),
                    v.getDetectedAt(), offset, v.getReviewStatus().name(), d.user(v.getReviewedBy()), v.getReviewedAt(), list));
        }
        List<BreakdownItem> breakdown = IntegrityScorer.score(vs).breakdown().stream()
                .map(p -> new BreakdownItem(p.type(), p.count(), p.points())).toList();
        return new IntegrityDetail(st, breakdown, events, manual);
    }

    // ------------------------------------------------------------------ 19.4

    public IntegrityStudent review(Exam exam, Long violationId, ReviewRequest req, AuthUser user) {
        ReviewStatus status = parseReviewStatus(req);
        ExamViolation v = violationId == null ? null : violations.findById(violationId).orElse(null);
        if (v == null || !Objects.equals(v.getExamId(), exam.getId())) {
            throw ApiException.notFound("Không tìm thấy vi phạm #" + violationId + " trong " + Terms.current().exam() + " #" + exam.getId());
        }
        ReviewStatus before = v.getReviewStatus();
        v.setReviewStatus(status);
        if (status == ReviewStatus.PENDING) {
            v.setReviewedBy(null);
            v.setReviewedAt(null);
        } else {
            v.setReviewedBy(user == null ? null : user.id());
            v.setReviewedAt(LocalDateTime.now());
        }
        violations.save(v);
        audit.log(user == null ? null : user.id(), v.getComputerId(), "REVIEW_VIOLATION",
                "exam=#" + exam.getId() + ", violation=#" + v.getId() + " " + v.getViolationType() + ": " + before + " -> " + status);
        publishChanged(exam, v.getComputerId());
        return new Data(exam).student(v.getComputerId());
    }

    static ReviewStatus parseReviewStatus(ReviewRequest req) {
        String s = req == null || req.status() == null ? "" : req.status().trim().toUpperCase(Locale.ROOT);
        try {
            return ReviewStatus.valueOf(s);
        } catch (IllegalArgumentException e) {
            throw ApiException.badRequest("status phải là CONFIRMED, DISMISSED hoặc PENDING");
        }
    }

    // ------------------------------------------------------------------ 19.5

    /** Kết luận đã kiểm: verdict null = xóa. */
    record ValidVerdict(IntegrityVerdict verdict, boolean voidScore, String note) {}

    static ValidVerdict validateVerdict(VerdictRequest req) {
        if (req == null) throw ApiException.badRequest("Thiếu body");
        IntegrityVerdict verdict = null;
        if (req.verdict() != null && !req.verdict().isBlank()) {
            try {
                verdict = IntegrityVerdict.valueOf(req.verdict().trim().toUpperCase(Locale.ROOT));
            } catch (IllegalArgumentException e) {
                throw ApiException.badRequest("verdict phải là CLEAN, WARNING, CHEATING hoặc null");
            }
        }
        boolean voidScore = Boolean.TRUE.equals(req.voidScore());
        if (voidScore && verdict != IntegrityVerdict.CHEATING) {
            throw ApiException.badRequest("Chỉ hủy điểm (voidScore) khi kết luận là Gian lận (CHEATING)");
        }
        String note = req.note() == null ? null : req.note().trim();
        if (note != null && note.isEmpty()) note = null;
        if (note != null && note.length() > MAX_NOTE) throw ApiException.badRequest("Ghi chú tối đa " + MAX_NOTE + " ký tự");
        return new ValidVerdict(verdict, voidScore, note);
    }

    public IntegrityStudent verdict(Exam exam, Integer computerId, VerdictRequest req, AuthUser user) {
        ValidVerdict vv = validateVerdict(req);
        Data d = new Data(exam);
        Computer c = requireBelongs(d, computerId);
        Optional<ExamIntegrityReview> existing = reviews.findByExamIdAndComputerId(exam.getId(), computerId);
        String name = c != null ? c.getComputerName() : d.name(computerId);
        if (vv.verdict() == null) {
            existing.ifPresent(reviews::delete);
            audit.log(user == null ? null : user.id(), computerId, "EXAM_VERDICT",
                    "exam=#" + exam.getId() + ", computer=" + name + ", CLEARED");
        } else {
            ExamIntegrityReview r = existing.orElseGet(() -> new ExamIntegrityReview(exam.getId(), computerId));
            r.setVerdict(vv.verdict());
            r.setVoidScore(vv.voidScore());
            r.setNote(vv.note());
            r.setReviewedBy(user == null ? null : user.id());
            r.setReviewedAt(LocalDateTime.now());
            reviews.save(r);
            audit.log(user == null ? null : user.id(), computerId, "EXAM_VERDICT",
                    "exam=#" + exam.getId() + ", computer=" + name + ", " + vv.verdict() + ", voidScore=" + vv.voidScore());
        }
        publishChanged(exam, computerId);
        return new Data(exam).student(computerId);
    }

    // ------------------------------------------------------------------ nội bộ

    /**
     * Máy "thuộc ca" = có bài nộp / vi phạm / bằng chứng / kết luận trong ca, hoặc đang ở phòng của ca thi.
     * Không thuộc → 404. @return máy (null nếu máy đã bị xóa nhưng vẫn còn dữ liệu trong ca).
     */
    private Computer requireBelongs(Data d, Integer computerId) {
        Computer c = computerId == null ? null : computers.findById(computerId).orElse(null);
        boolean inData = computerId != null && d.computerIds().contains(computerId);
        boolean inRoom = c != null && Objects.equals(c.getRoomId(), d.exam.getRoomId());
        if (!inData && !inRoom) {
            throw ApiException.notFound("Máy #" + computerId + " không thuộc " + Terms.current().exam() + " #" + d.exam.getId());
        }
        if (c != null) d.names.put(c.getId(), c.getComputerName());
        return c;
    }

    private void publishChanged(Exam exam, Integer computerId) {
        Map<String, Object> ev = new LinkedHashMap<>();
        ev.put("examId", exam.getId());
        ev.put("computerId", computerId);
        publisher.send("/topic/exams/" + exam.getId() + "/integrity", exam.getRoomId(), ev);
    }
}
