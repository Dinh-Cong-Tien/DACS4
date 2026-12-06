package vn.edu.vku.labmaster.service;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;
import vn.edu.vku.labmaster.dto.ApiException;
import vn.edu.vku.labmaster.dto.IntegrityDtos.*;
import vn.edu.vku.labmaster.entity.*;
import vn.edu.vku.labmaster.repository.*;
import vn.edu.vku.labmaster.security.AuthUser;
import vn.edu.vku.labmaster.tcp.Json;
import vn.edu.vku.labmaster.websocket.ComputerStatusPublisher;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/** v1.15 – IntegrityService (docs/03 Mục 19): tổng hợp, chi tiết, xem xét, kết luận – không cần DB. */
class IntegrityServiceTest {

    ExamSubmissionRepository submissions = mock(ExamSubmissionRepository.class);
    ExamViolationRepository violations = mock(ExamViolationRepository.class);
    ExamEvidenceRepository evidence = mock(ExamEvidenceRepository.class);
    ExamIntegrityReviewRepository reviews = mock(ExamIntegrityReviewRepository.class);
    ComputerRepository computers = mock(ComputerRepository.class);
    UserRepository users = mock(UserRepository.class);
    ComputerStatusPublisher publisher = mock(ComputerStatusPublisher.class);
    AuditService audit = mock(AuditService.class);
    IntegrityService service;
    Exam exam;
    final AuthUser teacher = new AuthUser(2, "teacher", "ROLE_TEACHER");
    final LocalDateTime start = LocalDateTime.of(2026, 12, 5, 9, 0, 0);
    final List<ExamViolation> vios = new ArrayList<>();
    final List<ExamIntegrityReview> verdicts = new ArrayList<>();

    @BeforeEach
    void setUp() {
        service = new IntegrityService(submissions, violations, evidence, reviews, computers, users, publisher, audit);
        exam = new Exam();
        ReflectionTestUtils.setField(exam, "id", 7);
        exam.setRoomId(1);
        exam.setStatus(ExamStatus.ACTIVE);
        exam.setStartedAt(start);
        when(violations.findByExamIdOrderByDetectedAtDesc(7)).thenAnswer(inv -> new ArrayList<>(vios));
        when(reviews.findByExamId(7)).thenAnswer(inv -> new ArrayList<>(verdicts));
        when(reviews.findByExamIdAndComputerId(eq(7), anyInt())).thenAnswer(inv -> verdicts.stream()
                .filter(r -> r.getComputerId().equals(inv.getArgument(1))).findFirst());
        when(reviews.save(any())).thenAnswer(inv -> {
            ExamIntegrityReview r = inv.getArgument(0);
            verdicts.removeIf(x -> x.getComputerId().equals(r.getComputerId()));
            verdicts.add(r);
            return r;
        });
        doAnswer(inv -> verdicts.remove((ExamIntegrityReview) inv.getArgument(0))).when(reviews).delete(any());
        when(computers.findAllById(any())).thenAnswer(inv -> {
            List<Computer> out = new ArrayList<>();
            for (Object o : (Iterable<?>) inv.getArgument(0)) out.add(computer((Integer) o, 1));
            return out;
        });
        when(computers.findById(anyInt())).thenAnswer(inv -> Optional.of(computer(inv.getArgument(0), (Integer) inv.getArgument(0) == 99 ? 2 : 1)));
        User u = new User();
        ReflectionTestUtils.setField(u, "id", 2);
        ReflectionTestUtils.setField(u, "username", "teacher");
        when(users.findAllById(any())).thenReturn(List.of(u));

        // PC05: nộp 8 điểm, 3 FOCUS_LOST + 1 USB (45 = MEDIUM), 1 TOOL_BLOCKED INFO, ảnh của vi phạm 101
        // PC06: VM_DETECTED×2 + MULTI_MONITOR (60+25=85 → HIGH), chưa nộp
        when(submissions.findByExamIdOrderBySubmittedAtAsc(7)).thenReturn(List.of(submission(5, "8.00")));
        vios.add(violation(100, 5, ViolationType.TOOL_BLOCKED, ViolationSeverity.INFO, 0, null));
        vios.add(violation(101, 5, ViolationType.FOCUS_LOST, ViolationSeverity.WARN, 750, "e-aaaaaaaa"));
        vios.add(violation(102, 5, ViolationType.FOCUS_LOST, ViolationSeverity.WARN, 800, null));
        vios.add(violation(103, 5, ViolationType.FOCUS_LOST, ViolationSeverity.WARN, 900, null));
        vios.add(violation(104, 5, ViolationType.USB_DEVICE, ViolationSeverity.WARN, 950, null));
        vios.add(violation(200, 6, ViolationType.VM_DETECTED, ViolationSeverity.WARN, 10, null));
        vios.add(violation(201, 6, ViolationType.VM_DETECTED, ViolationSeverity.WARN, 20, null));
        vios.add(violation(202, 6, ViolationType.MULTI_MONITOR, ViolationSeverity.WARN, 30, null));
        ExamEvidence ev = evidence(33, 5, EvidenceKind.VIOLATION, 101L, "e-aaaaaaaa", null);
        ExamEvidence manual = evidence(40, 5, EvidenceKind.MANUAL, null, "r-12345678", 2);
        when(evidence.findByExamIdOrderByIdAsc(7)).thenReturn(List.of(ev, manual));
        for (ExamViolation v : vios) when(violations.findById(v.getId())).thenReturn(Optional.of(v));
    }

    static Computer computer(int id, int roomId) {
        Computer c = new Computer();
        ReflectionTestUtils.setField(c, "id", id);
        c.setRoomId(roomId);
        c.setComputerName(String.format("LAB01-PC%02d", id));
        return c;
    }

    static ExamSubmission submission(int cid, String score) {
        ExamSubmission s = new ExamSubmission();
        s.setExamId(7);
        s.setComputerId(cid);
        s.setStudentCode("22IT123");
        s.setStudentName("Nguyễn Văn A");
        s.setScore(new BigDecimal(score));
        return s;
    }

    ExamViolation violation(long id, int cid, ViolationType t, ViolationSeverity sev, int offset, String eventId) {
        ExamViolation v = new ExamViolation(7, cid, t, "d" + id, eventId, sev);
        v.setId(id);
        v.setDetectedAt(start.plusSeconds(offset));
        return v;
    }

    static ExamEvidence evidence(long id, int cid, EvidenceKind kind, Long violationId, String eventId, Integer requestedBy) {
        ExamEvidence e = new ExamEvidence();
        e.setId(id);
        e.setExamId(7);
        e.setComputerId(cid);
        e.setKind(kind);
        e.setViolationId(violationId);
        e.setEventId(eventId);
        e.setRequestedBy(requestedBy);
        e.setSizeBytes(183422);
        e.setFileName("7/" + id + ".jpg");
        return e;
    }

    @Test
    void overview_scoresSortsAndSummarises() {
        IntegrityOverview o = service.overview(exam);
        assertThat(o.weights()).containsEntry("VM_DETECTED", 40).hasSize(6);
        assertThat(o.students()).extracting(IntegrityStudent::computerId).containsExactly(6, 5);
        IntegrityStudent pc6 = o.students().get(0);
        assertThat(pc6.riskScore()).isEqualTo(85);
        assertThat(pc6.riskLevel()).isEqualTo("HIGH");
        assertThat(pc6.submitted()).isFalse();
        assertThat(pc6.studentCode()).isNull();
        IntegrityStudent pc5 = o.students().get(1);
        assertThat(pc5.riskScore()).isEqualTo(45);
        assertThat(pc5.riskLevel()).isEqualTo("MEDIUM");
        assertThat(pc5.counts()).containsExactly(Map.entry("USB_DEVICE", 1), Map.entry("FOCUS_LOST", 3));
        assertThat(pc5.pendingCount()).isEqualTo(4); // INFO không tính
        assertThat(pc5.evidenceCount()).isEqualTo(2);
        assertThat(pc5.finalScore()).isEqualByComparingTo("8.00");
        assertThat(o.summary()).isEqualTo(new IntegritySummary(1, 1, 0, 0, 7, 2, 0));
    }

    @Test
    void detail_eventsOldToNew_withOffset_evidence_manual_andBreakdown() throws Exception {
        IntegrityDetail d = service.detail(exam, 5);
        assertThat(d.events()).extracting(IntegrityEvent::id).containsExactly(100L, 101L, 102L, 103L, 104L);
        assertThat(d.events().get(0).severity()).isEqualTo("INFO");
        assertThat(d.events().get(1).offsetSeconds()).isEqualTo(750L);
        assertThat(d.events().get(1).evidence()).extracting(EvidenceDto::id).containsExactly(33L);
        assertThat(d.manualEvidence()).extracting(EvidenceDto::requestedBy).containsExactly("teacher");
        assertThat(d.breakdown()).containsExactly(new BreakdownItem("USB_DEVICE", 1, 25), new BreakdownItem("FOCUS_LOST", 3, 20));
        // JSON: các trường của student trải phẳng (docs/03 19.2)
        JsonNode j = Json.MAPPER.valueToTree(d);
        assertThat(j.path("riskScore").asInt()).isEqualTo(45);
        assertThat(j.path("computerName").asText()).isEqualTo("LAB01-PC05");
        assertThat(j.has("student")).isFalse();
        assertThat(j.path("events").get(1).path("offsetSeconds").asLong()).isEqualTo(750);
        // máy không thuộc ca (phòng khác, không dữ liệu) → 404
        assertThatThrownBy(() -> service.detail(exam, 99)).isInstanceOfSatisfying(ApiException.class,
                e -> assertThat(e.status().value()).isEqualTo(404));
    }

    @Test
    void review_dismiss_dropsScore_auditsAndPublishes_resetClearsReviewer() {
        IntegrityStudent s = service.review(exam, 104L, new ReviewRequest("DISMISSED"), teacher);
        assertThat(s.riskScore()).isEqualTo(20); // USB bị bỏ qua
        assertThat(vios.stream().filter(v -> v.getId() == 104L).findFirst().orElseThrow().getReviewedBy()).isEqualTo(2);
        verify(audit).log(2, 5, "REVIEW_VIOLATION", "exam=#7, violation=#104 USB_DEVICE: PENDING -> DISMISSED");
        verify(publisher).send(eq("/topic/exams/7/integrity"), eq(1), eq(Map.of("examId", 7, "computerId", 5)));

        service.review(exam, 104L, new ReviewRequest("PENDING"), teacher);
        ExamViolation v = vios.stream().filter(x -> x.getId() == 104L).findFirst().orElseThrow();
        assertThat(v.getReviewStatus()).isEqualTo(ReviewStatus.PENDING);
        assertThat(v.getReviewedBy()).isNull();
        assertThat(v.getReviewedAt()).isNull();

        assertThatThrownBy(() -> service.review(exam, 104L, new ReviewRequest("WHATEVER"), teacher))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.status().value()).isEqualTo(400));
        assertThatThrownBy(() -> service.review(exam, 999L, new ReviewRequest("CONFIRMED"), teacher))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.status().value()).isEqualTo(404));
    }

    @Test
    void verdictValidation_voidScoreOnlyWithCheating_noteMax500() {
        assertThatThrownBy(() -> IntegrityService.validateVerdict(new VerdictRequest("WARNING", true, null)))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.status().value()).isEqualTo(400));
        assertThatThrownBy(() -> IntegrityService.validateVerdict(new VerdictRequest(null, true, null)))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.status().value()).isEqualTo(400));
        assertThatThrownBy(() -> IntegrityService.validateVerdict(new VerdictRequest("GUILTY", false, null)))
                .isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> IntegrityService.validateVerdict(new VerdictRequest("CLEAN", false, "x".repeat(501))))
                .isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> IntegrityService.validateVerdict(null)).isInstanceOf(ApiException.class);
        assertThat(IntegrityService.validateVerdict(new VerdictRequest("CHEATING", true, " note ")))
                .isEqualTo(new IntegrityService.ValidVerdict(IntegrityVerdict.CHEATING, true, "note"));
        assertThat(IntegrityService.validateVerdict(new VerdictRequest(null, null, "")))
                .isEqualTo(new IntegrityService.ValidVerdict(null, false, null));
        // voidScore với verdict khác → service 400 trước khi đụng DB
        assertThatThrownBy(() -> service.verdict(exam, 5, new VerdictRequest("CLEAN", true, null), teacher))
                .isInstanceOf(ApiException.class);
        verify(reviews, never()).save(any());
    }

    @Test
    void verdict_cheatingVoid_finalScoreZero_thenClear() {
        IntegrityStudent s = service.verdict(exam, 5, new VerdictRequest("CHEATING", true, "Mở tài liệu"), teacher);
        assertThat(s.verdict()).isEqualTo("CHEATING");
        assertThat(s.voidScore()).isTrue();
        assertThat(s.score()).isEqualByComparingTo("8.00");      // điểm bài giữ nguyên
        assertThat(s.finalScore()).isEqualByComparingTo("0");
        assertThat(s.verdictNote()).isEqualTo("Mở tài liệu");
        assertThat(s.reviewedBy()).isEqualTo("teacher");
        verify(audit).log(2, 5, "EXAM_VERDICT", "exam=#7, computer=LAB01-PC05, CHEATING, voidScore=true");
        assertThat(service.overview(exam).summary().cheating()).isEqualTo(1);

        IntegrityStudent cleared = service.verdict(exam, 5, new VerdictRequest(null, false, null), teacher);
        assertThat(cleared.verdict()).isNull();
        assertThat(cleared.finalScore()).isEqualByComparingTo("8.00");
        assertThat(verdicts).isEmpty();
        verify(publisher, times(2)).send(eq("/topic/exams/7/integrity"), eq(1), any());

        assertThatThrownBy(() -> service.verdict(exam, 99, new VerdictRequest("CLEAN", false, null), teacher))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.status().value()).isEqualTo(404));
    }
}
