package vn.edu.vku.labmaster.service;

import com.fasterxml.jackson.databind.node.ObjectNode;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.transaction.support.TransactionTemplate;
import vn.edu.vku.labmaster.config.LabmasterProperties;
import vn.edu.vku.labmaster.entity.*;
import vn.edu.vku.labmaster.repository.*;
import vn.edu.vku.labmaster.scheduler.ExamTimerService;
import vn.edu.vku.labmaster.security.AuthUser;
import vn.edu.vku.labmaster.tcp.Opcode;
import vn.edu.vku.labmaster.tcp.RecordingSession;
import vn.edu.vku.labmaster.tcp.SessionRegistry;
import vn.edu.vku.labmaster.websocket.ComputerStatusPublisher;

import java.time.LocalDateTime;
import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/** v1.17 – bắt đầu ca chế độ MÃ ĐỀ: gán theo chỗ ngồi trong transaction, tiêu đề kèm mã đề, máy vào sau, thống kê 1 lần. */
class ExamVariantFlowTest {

    ExamRepository exams = mock(ExamRepository.class);
    ExamSubmissionRepository submissions = mock(ExamSubmissionRepository.class);
    ExamViolationRepository violations = mock(ExamViolationRepository.class);
    ComputerRepository computers = mock(ComputerRepository.class);
    ComputerRoomRepository rooms = mock(ComputerRoomRepository.class);
    ExamVariantAssignmentRepository assignments = mock(ExamVariantAssignmentRepository.class);
    ComputerStatusPublisher publisher = mock(ComputerStatusPublisher.class);
    AuditService audit = mock(AuditService.class);
    ExamTimerService timers = mock(ExamTimerService.class);
    QuestionBankStats stats = mock(QuestionBankStats.class);
    TransactionTemplate tx = mock(TransactionTemplate.class);
    SessionRegistry registry = new SessionRegistry();
    LabmasterProperties props = new LabmasterProperties(null, "x", 1, null, null,
            new LabmasterProperties.ExamOptions(true), null, null, null);
    ExamService service;
    ExamVariantService variants;
    List<ExamVariantAssignment> stored = new ArrayList<>();
    Exam exam;

    static Computer pc(int id, String name, Integer row, Integer col) {
        Computer c = new Computer();
        ReflectionTestUtils.setField(c, "id", id);
        c.setRoomId(1);
        c.setComputerName(name);
        if (row != null) {
            ReflectionTestUtils.setField(c, "seatRow", (short) (int) row);
            ReflectionTestUtils.setField(c, "seatCol", (short) (int) col);
        }
        return c;
    }

    @BeforeEach
    void setUp() {
        variants = new ExamVariantService(assignments, computers, rooms, submissions, props);
        service = new ExamService(exams, submissions, violations, computers, rooms, registry, new RoomLocks(),
                publisher, audit, timers, props);
        service.setV117(variants, stats, tx);
        doAnswer(inv -> {
            inv.<java.util.function.Consumer<Object>>getArgument(0).accept(null);
            return null;
        }).when(tx).executeWithoutResult(any());

        ObjectNode data = ExamV117Test.withSections(ExamV117Test.pool(30));
        data.putObject("variants").put("count", 4);
        exam = ExamV117Test.exam(data, 7);
        exam.setStatus(ExamStatus.DRAFT);
        when(exams.findById(7)).thenReturn(Optional.of(exam));
        when(exams.findFirstByRoomIdAndStatusIn(eq(1), any())).thenReturn(Optional.empty());
        when(exams.activate(7)).thenAnswer(inv -> {
            exam.setStatus(ExamStatus.ACTIVE);
            exam.setStartedAt(LocalDateTime.now());
            return 1;
        });
        List<Computer> room = List.of(pc(1, "PC01", 0, 0), pc(2, "PC02", 0, 1), pc(3, "PC03", 1, 0), pc(4, "PC04", null, null));
        when(computers.findByRoomIdOrderByComputerNameAsc(1)).thenReturn(room);
        room.forEach(c -> when(computers.findById(c.getId())).thenReturn(Optional.of(c)));
        when(assignments.saveAll(anyList())).thenAnswer(inv -> {
            stored.addAll(inv.getArgument(0));
            return inv.getArgument(0);
        });
        when(assignments.saveAndFlush(any())).thenAnswer(inv -> {
            stored.add(inv.getArgument(0));
            return inv.getArgument(0);
        });
        when(assignments.findByExamId(7)).thenAnswer(inv -> new ArrayList<>(stored));
        when(assignments.findByExamIdAndComputerId(eq(7), anyInt())).thenAnswer(inv -> stored.stream()
                .filter(a -> a.getComputerId().equals(inv.getArgument(1))).findFirst());
    }

    @Test
    void start_assignsBySeatInsideTransaction_titleCarriesCode_sameCodeSameQuestions() {
        RecordingSession s1 = new RecordingSession(1, "m1", 1, "PC01");
        RecordingSession s2 = new RecordingSession(2, "m2", 1, "PC02");
        registry.register(s1);
        registry.register(s2);
        service.start(7, new AuthUser(2, "teacher", "ROLE_TEACHER"));

        verify(tx).executeWithoutResult(any());
        Map<Integer, Integer> codes = new HashMap<>();
        stored.forEach(a -> codes.put(a.getComputerId(), a.getVariantCode()));
        assertThat(codes).containsEntry(1, 101).containsEntry(2, 102).containsEntry(3, 103) // (c + 2r) mod 4
                .containsEntry(4, 104); // chưa xếp chỗ → mã ít máy nhất
        assertThat(s1.last(Opcode.START_EXAM).json().path("title").asText()).isEqualTo("Giữa kỳ · Mã đề 101");
        assertThat(s2.last(Opcode.START_EXAM).json().path("title").asText()).isEqualTo("Giữa kỳ · Mã đề 102");
        assertThat(s1.last(Opcode.START_EXAM).json().path("questions").size()).isEqualTo(5);

        // máy vào sau (kết nối lần đầu khi ca đang chạy) → gán lười, KHÔNG đổi máy đã có
        Computer late = pc(9, "PC09", 1, 1);
        when(computers.findById(9)).thenReturn(Optional.of(late));
        String title = (String) service.startPayload(exam, 9).get("title");
        assertThat(title).isEqualTo("Giữa kỳ · Mã đề 104"); // (1 + 2·1) mod 4 = 3
        int before = stored.size();
        service.startPayload(exam, 1); // kết nối lại
        assertThat(stored).hasSize(before);
        assertThat(variants.variantOf(exam, 1)).isEqualTo(101);
    }

    @Test
    void finish_updatesBankStatsExactlyOnce() {
        exam.setStatus(ExamStatus.ENDING);
        when(exams.markFinished(7)).thenReturn(1).thenReturn(0);
        service.finish(7);
        service.finish(7);
        verify(stats, times(1)).onExamFinished(exam);
    }

    @Test
    void variantsView_plannedBeforeStart() {
        when(rooms.findById(1)).thenReturn(Optional.empty());
        var v = variants.view(exam);
        assertThat(v.mode()).isEqualTo("VARIANTS");
        assertThat(v.count()).isEqualTo(4);
        assertThat(v.planned()).isTrue();
        assertThat(v.assignments()).hasSize(4);
        assertThat(v.sections()).extracting(s -> s.poolSize()).containsExactly(10, 10);
        assertThat(stored).isEmpty(); // dự kiến – không ghi CSDL
    }

    @Test
    void preview_variantShowsAnswersInDisplayLetters() {
        var p = variants.preview(exam, 102, null);
        assertThat(p.variantCode()).isEqualTo(102);
        assertThat(p.questions()).hasSize(5);
        for (var q : p.questions()) {
            String shownCorrect = q.options().get(q.correctAnswer().asText().charAt(0) - 'A');
            assertThat(shownCorrect.substring(3)).isEqualTo("a" + q.id()); // đáp án gốc "A. a<id>"
        }
        assertThat(p.questions().get(0).displayIndex()).isEqualTo(1);
        org.assertj.core.api.Assertions.assertThatThrownBy(() -> variants.preview(exam, 105, null))
                .isInstanceOf(vn.edu.vku.labmaster.dto.ApiException.class);
        org.assertj.core.api.Assertions.assertThatThrownBy(() -> variants.preview(exam, null, null))
                .isInstanceOf(vn.edu.vku.labmaster.dto.ApiException.class);
    }
}
