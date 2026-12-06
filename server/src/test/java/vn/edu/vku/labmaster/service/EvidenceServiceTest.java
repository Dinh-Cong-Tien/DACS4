package vn.edu.vku.labmaster.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.test.util.ReflectionTestUtils;
import vn.edu.vku.labmaster.dto.ApiException;
import vn.edu.vku.labmaster.dto.IntegrityDtos.CaptureRequest;
import vn.edu.vku.labmaster.dto.IntegrityDtos.CaptureResult;
import vn.edu.vku.labmaster.entity.*;
import vn.edu.vku.labmaster.repository.ComputerRepository;
import vn.edu.vku.labmaster.repository.ExamEvidenceRepository;
import vn.edu.vku.labmaster.repository.ExamRepository;
import vn.edu.vku.labmaster.repository.ExamViolationRepository;
import vn.edu.vku.labmaster.security.AuthUser;
import vn.edu.vku.labmaster.tcp.EvidenceCodec;
import vn.edu.vku.labmaster.tcp.Opcode;
import vn.edu.vku.labmaster.tcp.RecordingSession;
import vn.edu.vku.labmaster.tcp.SessionRegistry;
import vn.edu.vku.labmaster.websocket.ComputerStatusPublisher;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.*;
import java.util.concurrent.atomic.AtomicLong;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/** v1.15 – nhận ảnh bằng chứng (0x0025) + yêu cầu chụp (0x0026) – không cần DB. */
class EvidenceServiceTest {

    @TempDir
    Path dir;

    ExamRepository exams = mock(ExamRepository.class);
    ExamViolationRepository violations = mock(ExamViolationRepository.class);
    ExamEvidenceRepository evidence = mock(ExamEvidenceRepository.class);
    ComputerRepository computers = mock(ComputerRepository.class);
    ComputerStatusPublisher publisher = mock(ComputerStatusPublisher.class);
    AuditService audit = mock(AuditService.class);
    SessionRegistry registry = new SessionRegistry();
    AtomicLong now = new AtomicLong(Instant.parse("2026-12-05T02:00:00Z").toEpochMilli());
    EvidenceService service;
    RecordingSession pc5;
    long nextId = 100;

    static final byte[] JPEG = {(byte) 0xFF, (byte) 0xD8, 1, 2, 3, (byte) 0xFF, (byte) 0xD9};

    @BeforeEach
    void setUp() {
        service = new EvidenceService(exams, violations, evidence, computers, registry, publisher, audit, dir, now::get);
        pc5 = new RecordingSession(5, "00:00:00:00:00:05", 1, "LAB01-PC05");
        registry.register(pc5);
        when(evidence.save(any(ExamEvidence.class))).thenAnswer(inv -> {
            ExamEvidence e = inv.getArgument(0);
            if (e.getId() == null) e.setId(nextId++);
            return e;
        });
        when(violations.findFirstByExamIdAndComputerIdAndEventIdOrderByIdDesc(anyInt(), anyInt(), anyString()))
                .thenReturn(Optional.empty());
    }

    LocalDateTime nowLocal() {
        return LocalDateTime.ofInstant(Instant.ofEpochMilli(now.get()), ZoneId.systemDefault());
    }

    Exam exam(int id, int roomId, ExamStatus status, LocalDateTime endedAt) {
        Exam e = new Exam();
        ReflectionTestUtils.setField(e, "id", id);
        e.setRoomId(roomId);
        e.setTitle("Ca " + id);
        e.setDurationMinutes(15);
        e.setStatus(status);
        e.setStartedAt(nowLocal().minusMinutes(10));
        ReflectionTestUtils.setField(e, "endedAt", endedAt);
        when(exams.findById(id)).thenReturn(Optional.of(e));
        return e;
    }

    static byte[] payload(String json, byte[] jpeg) {
        return EvidenceCodec.encode(json.getBytes(StandardCharsets.UTF_8), jpeg);
    }

    static String meta(int examId, String kind, String eventId) {
        return "{\"examId\":" + examId + ",\"eventId\":" + (eventId == null ? "null" : "\"" + eventId + "\"")
                + ",\"kind\":\"" + kind + "\",\"violationType\":\"FOCUS_LOST\",\"capturedAt\":\"2026-12-05T09:31:02\","
                + "\"foregroundProcess\":\"chrome.exe\",\"foregroundTitle\":\"Google – Chrome\",\"screens\":1}";
    }

    @Test
    void valid_violation_savedToDisk_linkedByEventId_andPublished() throws Exception {
        exam(7, 1, ExamStatus.ACTIVE, null);
        ExamViolation v = new ExamViolation(7, 5, ViolationType.FOCUS_LOST, "x", "e-3f9a1c2b", ViolationSeverity.WARN);
        v.setId(101L);
        when(violations.findFirstByExamIdAndComputerIdAndEventIdOrderByIdDesc(7, 5, "e-3f9a1c2b")).thenReturn(Optional.of(v));

        ExamEvidence saved = service.onEvidence(pc5, payload(meta(7, "VIOLATION", "e-3f9a1c2b"), JPEG));

        assertThat(saved).isNotNull();
        assertThat(saved.getViolationId()).isEqualTo(101L);
        assertThat(saved.getViolationType()).isEqualTo("FOCUS_LOST");
        assertThat(saved.getFileName()).isEqualTo("7/100.jpg");
        assertThat(saved.getSizeBytes()).isEqualTo(JPEG.length);
        assertThat(saved.getForegroundProcess()).isEqualTo("chrome.exe");
        assertThat(saved.getScreens()).isEqualTo(1);
        assertThat(saved.getCapturedAt()).isEqualTo(LocalDateTime.of(2026, 12, 5, 9, 31, 2));
        assertThat(Files.readAllBytes(dir.resolve("7").resolve("100.jpg"))).isEqualTo(JPEG);
        when(evidence.findByIdAndExamId(100L, 7)).thenReturn(Optional.of(saved));
        assertThat(service.imagePath(7, 100L)).isEqualTo(dir.resolve("7").resolve("100.jpg").toAbsolutePath().normalize());
        verify(publisher).send(eq("/topic/exams/7/evidence"), eq(1), argThat(m -> m instanceof Map<?, ?> map
                && Long.valueOf(100).equals(map.get("evidenceId")) && Long.valueOf(101).equals(map.get("violationId"))
                && "VIOLATION".equals(map.get("kind")) && Integer.valueOf(5).equals(map.get("computerId"))));
    }

    @Test
    void unknownEventId_stillSaved_withNullViolation() {
        exam(7, 1, ExamStatus.ENDING, null);
        ExamEvidence saved = service.onEvidence(pc5, payload(meta(7, "VIOLATION", "e-00000000"), JPEG));
        assertThat(saved).isNotNull();
        assertThat(saved.getViolationId()).isNull();
        assertThat(saved.getViolationType()).isEqualTo("FOCUS_LOST");
    }

    @Test
    void badFormat_ignoredSilently_noSave_connectionKept() {
        exam(7, 1, ExamStatus.ACTIVE, null);
        // JPEG magic sai
        assertThat(service.onEvidence(pc5, payload(meta(7, "VIOLATION", "e-1"), new byte[]{(byte) 0x89, 0x50, 0x4E, 0x47}))).isNull();
        // ảnh > 2 MB
        byte[] big = new byte[EvidenceCodec.MAX_JPEG + 1];
        big[0] = (byte) 0xFF;
        big[1] = (byte) 0xD8;
        assertThat(service.onEvidence(pc5, payload(meta(7, "VIOLATION", "e-1"), big))).isNull();
        // JSON hỏng / kind lạ / eventId sai định dạng
        assertThat(service.onEvidence(pc5, payload("{oops", JPEG))).isNull();
        assertThat(service.onEvidence(pc5, payload(meta(7, "OTHER", "e-1"), JPEG))).isNull();
        assertThat(service.onEvidence(pc5, payload(meta(7, "VIOLATION", "e 1/../x"), JPEG))).isNull();
        // payload cụt
        assertThat(service.onEvidence(pc5, new byte[]{0, 0})).isNull();
        verify(evidence, never()).save(any());
        verifyNoInteractions(publisher);
        assertThat(pc5.isClosed()).isFalse();
    }

    @Test
    void wrongRoom_orNotRunning_orUnknownExam_ignored() {
        exam(7, 2, ExamStatus.ACTIVE, null);   // phòng khác
        exam(8, 1, ExamStatus.DRAFT, null);
        assertThat(service.onEvidence(pc5, payload(meta(7, "VIOLATION", "e-1"), JPEG))).isNull();
        assertThat(service.onEvidence(pc5, payload(meta(8, "VIOLATION", "e-1"), JPEG))).isNull();
        assertThat(service.onEvidence(pc5, payload(meta(99, "VIOLATION", "e-1"), JPEG))).isNull();
        verify(evidence, never()).save(any());
    }

    @Test
    void finished_within120s_accepted_after120s_ignored() {
        exam(7, 1, ExamStatus.FINISHED, nowLocal().minusSeconds(119));
        assertThat(service.onEvidence(pc5, payload(meta(7, "VIOLATION", "e-1"), JPEG))).isNotNull();
        exam(8, 1, ExamStatus.FINISHED, nowLocal().minusSeconds(121));
        assertThat(service.onEvidence(pc5, payload(meta(8, "VIOLATION", "e-1"), JPEG))).isNull();
        exam(9, 1, ExamStatus.FINISHED, null);
        assertThat(service.onEvidence(pc5, payload(meta(9, "VIOLATION", "e-1"), JPEG))).isNull();
    }

    @Test
    void cap60PerComputerPerExam() {
        exam(7, 1, ExamStatus.ACTIVE, null);
        when(evidence.countByExamIdAndComputerId(7, 5)).thenReturn(59L);
        assertThat(service.onEvidence(pc5, payload(meta(7, "VIOLATION", "e-1"), JPEG))).isNotNull();
        when(evidence.countByExamIdAndComputerId(7, 5)).thenReturn(60L);
        assertThat(service.onEvidence(pc5, payload(meta(7, "VIOLATION", "e-2"), JPEG))).isNull();
        assertThat(service.onEvidence(pc5, payload(meta(7, "VIOLATION", "e-3"), JPEG))).isNull();
        verify(evidence, times(2)).save(any()); // chỉ ảnh đầu (save + cập nhật file_name)
    }

    @Test
    void imagePath_missingRowOrFile_404() throws Exception {
        when(evidence.findByIdAndExamId(1L, 7)).thenReturn(Optional.empty());
        assertThatThrownBy(() -> service.imagePath(7, 1L)).isInstanceOfSatisfying(ApiException.class,
                e -> assertThat(e.status().value()).isEqualTo(404));
        ExamEvidence row = new ExamEvidence();
        row.setFileName("7/2.jpg");
        when(evidence.findByIdAndExamId(2L, 7)).thenReturn(Optional.of(row));
        assertThatThrownBy(() -> service.imagePath(7, 2L)).isInstanceOf(ApiException.class);
        row.setFileName("../../etc/passwd");
        assertThatThrownBy(() -> service.imagePath(7, 2L)).isInstanceOf(ApiException.class);
    }

    // ------------------------------------------------------------------ 19.6 capture

    Computer computer(int id, int roomId, ComputerStatus status) {
        Computer c = new Computer();
        ReflectionTestUtils.setField(c, "id", id);
        c.setRoomId(roomId);
        c.setComputerName("LAB01-PC0" + id);
        c.setStatus(status);
        return c;
    }

    @Test
    void capture_dispatchesOnline_skipsOffline_rateLimits10s_andRecordsRequester() {
        Exam e = exam(7, 1, ExamStatus.ACTIVE, null);
        when(computers.findByRoomIdOrderByComputerNameAsc(1)).thenReturn(List.of(
                computer(5, 1, ComputerStatus.IN_EXAM), computer(6, 1, ComputerStatus.IN_EXAM), computer(4, 1, ComputerStatus.ONLINE)));
        AuthUser teacher = new AuthUser(2, "teacher", "ROLE_TEACHER");

        CaptureResult r = service.capture(e, new CaptureRequest(null), teacher); // {} = mọi máy IN_EXAM
        assertThat(r.dispatched()).containsExactly(5);
        assertThat(r.skippedOffline()).containsExactly(6);
        assertThat(r.skippedRateLimited()).isEmpty();
        String requestId = pc5.last(Opcode.CAPTURE_EVIDENCE).json().path("requestId").asText();
        assertThat(requestId).matches("r-[0-9a-f]{8}");
        assertThat(pc5.last(Opcode.CAPTURE_EVIDENCE).json().path("examId").asInt()).isEqualTo(7);
        verify(audit).log(eq(2), eq(5), eq("CAPTURE_EVIDENCE"), contains("exam=#7"));

        now.addAndGet(9_000);
        assertThat(service.capture(e, new CaptureRequest(List.of(5)), teacher).skippedRateLimited()).containsExactly(5);
        now.addAndGet(1_000);

        // ảnh MANUAL về với eventId = requestId → requested_by = teacher
        ExamEvidence saved = service.onEvidence(pc5, payload(
                "{\"examId\":7,\"eventId\":\"" + requestId + "\",\"kind\":\"MANUAL\",\"violationType\":null,\"screens\":2}", JPEG));
        assertThat(saved.getRequestedBy()).isEqualTo(2);
        assertThat(saved.getKind()).isEqualTo(EvidenceKind.MANUAL);
        assertThat(saved.getViolationId()).isNull();

        assertThat(service.capture(e, new CaptureRequest(List.of(5)), teacher).dispatched()).containsExactly(5);
    }

    @Test
    void capture_requestIdExpiresAfter2Minutes() {
        Exam e = exam(7, 1, ExamStatus.ACTIVE, null);
        when(computers.findByRoomIdOrderByComputerNameAsc(1)).thenReturn(List.of(computer(5, 1, ComputerStatus.IN_EXAM)));
        service.capture(e, new CaptureRequest(List.of(5)), new AuthUser(2, "teacher", "ROLE_TEACHER"));
        String requestId = pc5.last(Opcode.CAPTURE_EVIDENCE).json().path("requestId").asText();
        now.addAndGet(121_000);
        ExamEvidence saved = service.onEvidence(pc5, payload(
                "{\"examId\":7,\"eventId\":\"" + requestId + "\",\"kind\":\"MANUAL\"}", JPEG));
        assertThat(saved).isNotNull();
        assertThat(saved.getRequestedBy()).isNull();
    }

    @Test
    void capture_notRunning_409_foreignComputer_400() {
        Exam done = exam(7, 1, ExamStatus.FINISHED, nowLocal());
        assertThatThrownBy(() -> service.capture(done, new CaptureRequest(null), null))
                .isInstanceOfSatisfying(ApiException.class, x -> {
                    assertThat(x.status().value()).isEqualTo(409);
                    assertThat(x.error()).isEqualTo("INVALID_STATE");
                });
        Exam e = exam(8, 1, ExamStatus.ACTIVE, null);
        when(computers.findByRoomIdOrderByComputerNameAsc(1)).thenReturn(List.of(computer(5, 1, ComputerStatus.IN_EXAM)));
        assertThatThrownBy(() -> service.capture(e, new CaptureRequest(List.of(99)), null))
                .isInstanceOfSatisfying(ApiException.class, x -> assertThat(x.status().value()).isEqualTo(400));
    }
}
