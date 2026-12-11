package vn.edu.vku.labmaster.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.scheduling.concurrent.ThreadPoolTaskScheduler;
import org.springframework.test.util.ReflectionTestUtils;
import vn.edu.vku.labmaster.entity.Computer;
import vn.edu.vku.labmaster.entity.Exam;
import vn.edu.vku.labmaster.entity.ExamStatus;
import vn.edu.vku.labmaster.entity.ExamViolation;
import vn.edu.vku.labmaster.entity.ViolationType;
import vn.edu.vku.labmaster.repository.*;
import vn.edu.vku.labmaster.scheduler.ExamTimerService;
import vn.edu.vku.labmaster.tcp.SessionRegistry;
import vn.edu.vku.labmaster.websocket.ComputerStatusPublisher;

import java.time.Instant;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/** v1.19: sửa thuật toán – mốc mất kết nối trong giờ thi, hẹn giờ bài thi. */
class V119AlgorithmFixesTest {

    ExamRepository exams = mock(ExamRepository.class);
    ExamSubmissionRepository submissions = mock(ExamSubmissionRepository.class);
    ExamViolationRepository violations = mock(ExamViolationRepository.class);
    ComputerRepository computers = mock(ComputerRepository.class);
    ComputerRoomRepository rooms = mock(ComputerRoomRepository.class);
    ExamService service;
    Exam exam;
    Computer pc;

    @BeforeEach
    void setUp() {
        service = new ExamService(exams, submissions, violations, computers, rooms, new SessionRegistry(), new RoomLocks(),
                mock(ComputerStatusPublisher.class), mock(AuditService.class), mock(ExamTimerService.class),
                new vn.edu.vku.labmaster.config.LabmasterProperties(null, "x", 1, null, null,
                        new vn.edu.vku.labmaster.config.LabmasterProperties.ExamOptions(false), null, null, null));
        exam = new Exam();
        ReflectionTestUtils.setField(exam, "id", 7);
        exam.setRoomId(1);
        exam.setStatus(ExamStatus.ACTIVE);
        when(exams.findFirstByRoomIdAndStatusIn(eq(1), any())).thenReturn(Optional.of(exam));
        pc = new Computer();
        ReflectionTestUtils.setField(pc, "id", 3);
        pc.setRoomId(1);
        pc.setComputerName("PC03");
        when(violations.save(any(ExamViolation.class))).thenAnswer(inv -> inv.getArgument(0));
        when(violations.findByExamIdAndComputerIdOrderByDetectedAtAscIdAsc(anyInt(), anyInt())).thenReturn(List.of());
    }

    @Test
    void disconnect_usesLastPacketTime_reconnectMeasuresFullGap() {
        LocalDateTime lastPacket = LocalDateTime.now().minusSeconds(24); // rút dây 24 s trước; Server phát hiện sau ~11 s
        service.recordDisconnect(pc, lastPacket);
        ArgumentCaptor<ExamViolation> cap = ArgumentCaptor.forClass(ExamViolation.class);
        verify(violations).save(cap.capture());
        ExamViolation lost = cap.getValue();
        assertThat(lost.getDetectedAt()).isEqualTo(lastPacket);
        when(violations.findFirstByExamIdAndComputerIdAndViolationTypeOrderByDetectedAtDesc(7, 3, ViolationType.AGENT_DISCONNECTED))
                .thenReturn(Optional.of(lost));
        Long seconds = service.recordReconnect(exam, pc);
        assertThat(seconds).isBetween(24L, 25L); // ≥ 15 → "RỜI bài thi" (trước đây ~13 s → "chưa rời Kiosk")
        verify(violations, times(2)).save(cap.capture());
        assertThat(cap.getValue().getDetails()).contains("RỜI bài thi");
    }

    @Test
    void disconnect_futureOrNullTime_fallsBackToNow() {
        service.recordDisconnect(pc, LocalDateTime.now().plusMinutes(5));
        service.recordDisconnect(pc, null);
        ArgumentCaptor<ExamViolation> cap = ArgumentCaptor.forClass(ExamViolation.class);
        verify(violations, times(2)).save(cap.capture());
        for (ExamViolation v : cap.getAllValues()) assertThat(v.getDetectedAt()).isNull(); // @PrePersist đặt = now
    }

    @Test
    void examTimer_pastDeadline_runsOnce_andIsNotLeftScheduled() throws Exception {
        ThreadPoolTaskScheduler ts = new ThreadPoolTaskScheduler();
        ts.initialize();
        try {
            ExamTimerService timers = new ExamTimerService(ts);
            CountDownLatch ran = new CountDownLatch(1);
            timers.schedule(9, Instant.now().minusSeconds(1), ran::countDown); // mốc đã qua → chạy ngay
            assertThat(ran.await(2, TimeUnit.SECONDS)).isTrue();
            long until = System.currentTimeMillis() + 1000;
            while (timers.isScheduled(9) && System.currentTimeMillis() < until) Thread.onSpinWait();
            assertThat(timers.isScheduled(9)).isFalse();

            // hẹn giờ cũ chạy xong không được gỡ hẹn giờ MỚI hơn của cùng bài thi
            CountDownLatch first = new CountDownLatch(1);
            timers.schedule(10, Instant.now(), first::countDown);
            assertThat(first.await(2, TimeUnit.SECONDS)).isTrue();
            timers.schedule(10, Instant.now().plusSeconds(60), () -> { });
            Thread.sleep(50);
            assertThat(timers.isScheduled(10)).isTrue();
            timers.cancel(10);
        } finally {
            ts.shutdown();
        }
    }
}
