package vn.edu.vku.labmaster.service;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.test.util.ReflectionTestUtils;
import vn.edu.vku.labmaster.dto.ApiException;
import vn.edu.vku.labmaster.entity.Exam;
import vn.edu.vku.labmaster.entity.ExamStatus;
import vn.edu.vku.labmaster.entity.ExamSubmission;
import vn.edu.vku.labmaster.repository.*;
import vn.edu.vku.labmaster.scheduler.ExamTimerService;
import vn.edu.vku.labmaster.security.AuthUser;
import vn.edu.vku.labmaster.tcp.Json;
import vn.edu.vku.labmaster.tcp.Opcode;
import vn.edu.vku.labmaster.tcp.RecordingSession;
import vn.edu.vku.labmaster.tcp.SessionRegistry;
import vn.edu.vku.labmaster.websocket.ComputerStatusPublisher;

import java.time.Instant;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/** Nộp bài / kết thúc ca / khởi động lại (docs/05 Mục 5) – không cần DB. */
class ExamServiceFlowTest {

    ExamRepository exams = mock(ExamRepository.class);
    ExamSubmissionRepository submissions = mock(ExamSubmissionRepository.class);
    ExamViolationRepository violations = mock(ExamViolationRepository.class);
    ComputerRepository computers = mock(ComputerRepository.class);
    ComputerRoomRepository rooms = mock(ComputerRoomRepository.class);
    ComputerStatusPublisher publisher = mock(ComputerStatusPublisher.class);
    AuditService audit = mock(AuditService.class);
    ExamTimerService timers = mock(ExamTimerService.class);
    SessionRegistry registry = new SessionRegistry();
    ExamService service;
    RecordingSession pc1;

    @BeforeEach
    void setUp() {
        service = new ExamService(exams, submissions, violations, computers, rooms, registry, new RoomLocks(),
                publisher, audit, timers, new vn.edu.vku.labmaster.config.LabmasterProperties(null, "x", 1, null, null,
                new vn.edu.vku.labmaster.config.LabmasterProperties.ExamOptions(false), null));
        pc1 = new RecordingSession(1, "00:00:00:00:00:01", 1, "LAB01-PC01");
        registry.register(pc1);
        when(computers.findById(1)).thenReturn(Optional.empty());
        when(submissionsSave()).thenAnswer(inv -> inv.getArgument(0));
    }

    private ExamSubmission submissionsSave() {
        return submissions.saveAndFlush(any(ExamSubmission.class));
    }

    private Exam exam(int id, int roomId, ExamStatus status, LocalDateTime startedAt, int minutes) {
        Exam e = new Exam();
        ReflectionTestUtils.setField(e, "id", id);
        e.setRoomId(roomId);
        e.setTitle("Ca " + id);
        e.setDurationMinutes(minutes);
        e.setStatus(status);
        e.setStartedAt(startedAt);
        e.setExamData(ExamLogicTest.json(ExamLogicTest.EXAM5));
        when(exams.findById(id)).thenReturn(Optional.of(e));
        return e;
    }

    private static String submitJson(int examId) {
        return "{\"examId\":" + examId + ",\"studentCode\":\"22IT123\",\"studentName\":\"Nguyễn Văn A\",\"autoSubmitted\":true,"
                + "\"answers\":[{\"questionId\":1,\"selected\":\"B\"},{\"questionId\":2,\"selected\":\"A\"}]}";
    }

    private String resultStatus() {
        return pc1.last(Opcode.EXAM_RESULT).json().path("status").asText();
    }

    @Test
    void submitDuringEnding_isAccepted() {
        exam(7, 1, ExamStatus.ENDING, LocalDateTime.now().minusMinutes(16), 15);
        service.onSubmit(pc1, ExamLogicTest.json(submitJson(7)));
        assertThat(resultStatus()).isEqualTo("ACCEPTED");
        assertThat(pc1.last(Opcode.EXAM_RESULT).json().path("score").decimalValue()).isEqualByComparingTo("4.00");
        verify(publisher).send(eq("/topic/exams/7/submissions"), any(), any());
    }

    @Test
    void shuffledExam_shownLettersAreMappedBackBeforeScoring() {
        ExamService shuffled = new ExamService(exams, submissions, violations, computers, rooms, registry, new RoomLocks(),
                publisher, audit, timers, new vn.edu.vku.labmaster.config.LabmasterProperties(null, "x", 1, null, null,
                new vn.edu.vku.labmaster.config.LabmasterProperties.ExamOptions(true), null));
        Exam e = exam(7, 1, ExamStatus.ACTIVE, LocalDateTime.now(), 15);
        // Thí sinh chọn đúng nội dung đáp án trên màn hình máy của mình (chữ cái hiển thị đã bị xáo)
        StringBuilder answers = new StringBuilder("[");
        for (var q : ExamShuffler.publicQuestions(e.getExamData(), 7, 1)) {
            JsonNode orig = null;
            for (JsonNode x : e.getExamData().path("questions")) if (x.path("id").asLong() == q.id()) orig = x;
            String correctText = orig.path("options").get(orig.path("correctAnswer").asText().charAt(0) - 'A').asText().substring(3);
            int pos = 0;
            while (!q.options().get(pos).substring(3).equals(correctText)) pos++;
            if (answers.length() > 1) answers.append(',');
            answers.append("{\"questionId\":").append(q.id()).append(",\"selected\":\"").append((char) ('A' + pos)).append("\"}");
        }
        answers.append(']');
        shuffled.onSubmit(pc1, ExamLogicTest.json("{\"examId\":7,\"studentCode\":\"X\",\"studentName\":\"Y\",\"answers\":" + answers + "}"));
        assertThat(pc1.last(Opcode.EXAM_RESULT).json().path("score").decimalValue()).isEqualByComparingTo("10.00");
    }

    @Test
    void secondSubmit_isDuplicate() {
        exam(7, 1, ExamStatus.ACTIVE, LocalDateTime.now(), 15);
        when(submissions.existsByExamIdAndComputerId(7, 1)).thenReturn(true);
        service.onSubmit(pc1, ExamLogicTest.json(submitJson(7)));
        assertThat(resultStatus()).isEqualTo("DUPLICATE");
    }

    @Test
    void concurrentUniqueViolation_mapsToDuplicate_withoutThrowing() {
        exam(7, 1, ExamStatus.ACTIVE, LocalDateTime.now(), 15);
        when(submissions.saveAndFlush(any(ExamSubmission.class))).thenThrow(new DataIntegrityViolationException(
                "duplicate key value violates unique constraint \"uq_submission_exam_computer\""));
        service.onSubmit(pc1, ExamLogicTest.json(submitJson(7)));
        assertThat(resultStatus()).isEqualTo("DUPLICATE");
    }

    @Test
    void otherDataError_stillRepliesExamNotActive() {
        exam(7, 1, ExamStatus.ACTIVE, LocalDateTime.now(), 15);
        when(submissions.saveAndFlush(any(ExamSubmission.class))).thenThrow(new DataIntegrityViolationException("value too long"));
        service.onSubmit(pc1, ExamLogicTest.json(submitJson(7)));
        assertThat(resultStatus()).isEqualTo("EXAM_NOT_ACTIVE");
    }

    @Test
    void examOfAnotherRoom_isNotActive() {
        exam(8, 2, ExamStatus.ACTIVE, LocalDateTime.now(), 15);
        service.onSubmit(pc1, ExamLogicTest.json(submitJson(8)));
        assertThat(resultStatus()).isEqualTo("EXAM_NOT_ACTIVE");
        verify(submissions, never()).saveAndFlush(any());
    }

    @Test
    void finishedExam_isNotActive() {
        exam(7, 1, ExamStatus.FINISHED, LocalDateTime.now().minusHours(1), 15);
        service.onSubmit(pc1, ExamLogicTest.json(submitJson(7)));
        assertThat(resultStatus()).isEqualTo("EXAM_NOT_ACTIVE");
    }

    @Test
    void endTwice_processedOnce() {
        exam(7, 1, ExamStatus.ACTIVE, LocalDateTime.now(), 15);
        when(exams.markEnding(7)).thenReturn(1).thenReturn(0);
        service.end(7, null);      // hẹn giờ
        service.end(7, null);      // lần 2 im lặng
        assertThatThrownBy(() -> service.end(7, new AuthUser(2, "teacher", "ROLE_TEACHER")))
                .isInstanceOf(ApiException.class); // bấm tay khi không còn ACTIVE → 409
        assertThat(pc1.sent.stream().filter(s -> s.opcode() == Opcode.END_EXAM)).hasSize(1);
        verify(timers, times(1)).schedule(eq(7), any(Instant.class), any());
        verify(audit, times(1)).log(isNull(), isNull(), eq("END_EXAM"), eq("AUTO"));
    }

    @Test
    void reschedule_overdueEndsNow_futureIsRescheduled_endingFinishesLater() {
        Exam overdue = exam(1, 1, ExamStatus.ACTIVE, LocalDateTime.now().minusMinutes(20), 15);
        Exam future = exam(2, 2, ExamStatus.ACTIVE, LocalDateTime.now().minusMinutes(1), 15);
        Exam ending = exam(3, 3, ExamStatus.ENDING, LocalDateTime.now().minusMinutes(16), 15);
        when(exams.findByStatusIn(any())).thenReturn(List.of(overdue, future, ending));
        when(exams.markEnding(1)).thenReturn(1);

        service.rescheduleActiveExams();

        verify(exams).markEnding(1);
        verify(exams, never()).markEnding(2);
        verify(timers).schedule(eq(2), argThat(t -> t.isAfter(Instant.now().plusSeconds(14 * 60))), any());
        verify(timers).schedule(eq(3), argThat(t -> t.isBefore(Instant.now().plusSeconds(11))), any());
    }

    @Test
    void remainingSeconds_clampedAtZero() {
        Exam e = exam(9, 1, ExamStatus.ACTIVE, LocalDateTime.now().minusMinutes(30), 15);
        assertThat(service.remainingSeconds(e)).isZero();
        Exam f = exam(10, 1, ExamStatus.ACTIVE, LocalDateTime.now().minusSeconds(60), 15);
        assertThat(service.remainingSeconds(f)).isBetween(838, 840);
    }

    @Test
    void violation_unknownType_ignored_validType_savedAndAlerted() {
        exam(7, 1, ExamStatus.ACTIVE, LocalDateTime.now(), 15);
        service.onViolation(pc1, ExamLogicTest.json("{\"examId\":7,\"violationType\":\"AGENT_DISCONNECTED\"}"));
        verify(violations, never()).save(any());
        when(violations.save(any())).thenAnswer(inv -> inv.getArgument(0));
        service.onViolation(pc1, ExamLogicTest.json("{\"examId\":7,\"violationType\":\"MULTI_MONITOR\",\"details\":\"Screens=2\"}"));
        verify(violations).save(any());
        verify(publisher).send(eq("/topic/exams/7/alerts"), any(), any());
        assertThat(Json.MAPPER).isNotNull();
    }
}
