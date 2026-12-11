package vn.edu.vku.labmaster.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.test.util.ReflectionTestUtils;
import vn.edu.vku.labmaster.config.LabmasterProperties;
import vn.edu.vku.labmaster.dto.ApiException;
import vn.edu.vku.labmaster.dto.GradingDtos.*;
import vn.edu.vku.labmaster.entity.*;
import vn.edu.vku.labmaster.repository.*;
import vn.edu.vku.labmaster.security.AuthUser;
import vn.edu.vku.labmaster.service.grading.*;
import vn.edu.vku.labmaster.websocket.ComputerStatusPublisher;

import java.io.OutputStream;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDateTime;
import java.util.*;
import java.util.concurrent.AbstractExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/** v1.16 – GradingService với repository giả trong bộ nhớ, máy chấm giả và hàng đợi chạy ngay. */
class GradingServiceTest {

    @TempDir
    Path dir;

    WorkspaceRepository workspaces = mock(WorkspaceRepository.class);
    WorkspaceSubmissionRepository submissions = mock(WorkspaceSubmissionRepository.class);
    WorkspaceGradeRepository grades = mock(WorkspaceGradeRepository.class);
    ComputerRepository computers = mock(ComputerRepository.class);
    UserRepository users = mock(UserRepository.class);
    ComputerStatusPublisher publisher = mock(ComputerStatusPublisher.class);
    AuditService audit = mock(AuditService.class);
    JavaGrader grader = mock(JavaGrader.class);
    ProcessRunner runner = mock(ProcessRunner.class);
    AuthUser teacher = new AuthUser(7, "teacher", "ROLE_TEACHER");
    Map<String, WorkspaceGrade> table = new HashMap<>();
    Workspace ws = new Workspace();
    GradingService service;

    /** Executor chạy việc ngay trên luồng gọi. */
    static final class Direct extends AbstractExecutorService {
        public void execute(Runnable r) { r.run(); }
        public void shutdown() { }
        public List<Runnable> shutdownNow() { return List.of(); }
        public boolean isShutdown() { return false; }
        public boolean isTerminated() { return false; }
        public boolean awaitTermination(long t, TimeUnit u) { return true; }
    }

    @BeforeEach
    void setUp() throws Exception {
        LabmasterProperties props = new LabmasterProperties(null, "s", 1, null, null, null, null,
                new LabmasterProperties.WorkspaceOptions(dir.toString()), null);
        service = new GradingService(workspaces, submissions, grades, computers, users, publisher, audit,
                new GradingQueue(new Direct()), props, grader, runner);
        ReflectionTestUtils.setField(ws, "id", 5);
        ws.setRoomId(1);
        ws.setTitle("Lab");
        when(workspaces.findById(5)).thenReturn(Optional.of(ws));
        when(grades.save(any(WorkspaceGrade.class))).thenAnswer(inv -> {
            WorkspaceGrade g = inv.getArgument(0);
            table.put(g.getWorkspaceId() + ":" + g.getComputerId(), g);
            return g;
        });
        when(grades.findByWorkspaceIdAndComputerId(anyInt(), anyInt())).thenAnswer(inv ->
                Optional.ofNullable(table.get(inv.getArgument(0) + ":" + inv.getArgument(1))));
        when(grades.findByWorkspaceId(anyInt())).thenAnswer(inv -> table.values().stream()
                .filter(g -> g.getWorkspaceId().equals(inv.getArgument(0))).toList());
        WorkspaceSubmission s = new WorkspaceSubmission(5, 12);
        s.setSubmittedAt(LocalDateTime.of(2026, 12, 5, 9, 0));
        s.setStudentCode("22IT1");
        s.setStudentName("Nguyễn Văn A");
        when(submissions.findByWorkspaceId(5)).thenReturn(List.of(s));
        when(submissions.findByWorkspaceIdAndComputerId(5, 12)).thenReturn(Optional.of(s));
        Computer c = new Computer();
        ReflectionTestUtils.setField(c, "id", 12);
        c.setComputerName("LAB01-PC12");
        when(computers.findAllById(any())).thenReturn(List.of(c));
        // file bài nộp
        Path zip = Files.createDirectories(dir.resolve("5").resolve("submissions")).resolve("12.zip");
        try (OutputStream o = Files.newOutputStream(zip); ZipOutputStream z = new ZipOutputStream(o)) {
            z.putNextEntry(new ZipEntry("BaiTap/Main.java"));
            z.write("public class Main {}".getBytes(StandardCharsets.UTF_8));
            z.closeEntry();
            z.putNextEntry(new ZipEntry("BaiTap/out/Old.java"));
            z.write("x".getBytes(StandardCharsets.UTF_8));
            z.closeEntry();
        }
    }

    void configure() throws Exception {
        ws.setGradingConfig(new ObjectMapper().readTree(
                "{\"maxScore\":10,\"tests\":[{\"name\":\"a\",\"expected\":\"1\"},{\"name\":\"b\",\"expected\":\"2\"}]}"));
    }

    @Test
    void submissionWithoutConfig_notQueued() {
        service.onSubmissionSaved(5, 12);
        verifyNoInteractions(grader);
        assertThat(table).isEmpty();
    }

    @Test
    void submissionSaved_queued_graded_published() throws Exception {
        configure();
        when(grader.grade(eq("5-12"), anyList(), any())).thenAnswer(inv -> {
            List<SourceFiles.Source> src = inv.getArgument(1);
            assertThat(src).extracting(SourceFiles.Source::path).containsExactly("BaiTap/Main.java"); // out/ bị bỏ
            return new JavaGrader.Outcome(GradeStatus.DONE, null, "Main", List.of(
                    new JavaGrader.TestOutcome("a", "PASSED", 1, 1, 50, "1", null),
                    new JavaGrader.TestOutcome("b", "WRONG_ANSWER", 1, 0, 40, "3", null)),
                    new BigDecimal("5.00"), BigDecimal.TEN, 1, 2);
        });
        service.onSubmissionSaved(5, 12);
        WorkspaceGrade g = table.get("5:12");
        assertThat(g.getStatus()).isEqualTo(GradeStatus.DONE);
        assertThat(g.getScore()).isEqualByComparingTo("5");
        assertThat(g.getSubmissionHash()).hasSize(64);
        assertThat(g.getResults().get(1).get("status").asText()).isEqualTo("WRONG_ANSWER");
        // QUEUED → RUNNING → DONE, đều lên /topic/workspaces/5/grading của phòng 1
        verify(publisher, times(3)).send(eq("/topic/workspaces/5/grading"), eq(1), any());

        GradeDetail d = service.detail(ws, 12);
        assertThat(d.results()).hasSize(2);
        assertThat(d.results().get(1).expected()).isEqualTo("2"); // từ cấu hình hiện tại
        assertThat(d.computerName()).isEqualTo("LAB01-PC12");
        GradesOverview ov = service.overview(ws);
        assertThat(ov.summary().graded()).isEqualTo(1);
        assertThat(ov.summary().avgScore()).isEqualByComparingTo("5");
        assertThat(ov.rows().get(0).finalScore()).isEqualByComparingTo("5");
    }

    @Test
    void regradeWithoutConfig_conflict() {
        assertThatThrownBy(() -> service.regrade(ws, null, teacher)).isInstanceOfSatisfying(ApiException.class, e -> {
            assertThat(e.error()).isEqualTo("INVALID_STATE");
            assertThat(e.getMessage()).isEqualTo("Bài tập chưa cấu hình chấm tự động");
        });
    }

    @Test
    void override_validation_and_clear() throws Exception {
        configure();
        WorkspaceGrade g = new WorkspaceGrade(5, 12);
        g.setStatus(GradeStatus.DONE);
        g.setScore(new BigDecimal("5.00"));
        g.setMaxScore(BigDecimal.TEN);
        table.put("5:12", g);

        assertThatThrownBy(() -> service.override(ws, 12, new OverrideRequest(new BigDecimal("10.5"), null), teacher))
                .hasMessage("Điểm không được vượt điểm tối đa 10");
        assertThatThrownBy(() -> service.override(ws, 12, new OverrideRequest(new BigDecimal("-1"), null), teacher))
                .hasMessage("Điểm không được âm");
        assertThatThrownBy(() -> service.override(ws, 12, new OverrideRequest(new BigDecimal("8.555"), null), teacher))
                .hasMessage("Điểm tối đa 2 chữ số thập phân");
        assertThatThrownBy(() -> service.override(ws, 12, new OverrideRequest(BigDecimal.ONE, "x".repeat(501)), teacher))
                .hasMessage("Ghi chú tối đa 500 ký tự");
        assertThatThrownBy(() -> service.override(ws, 99, new OverrideRequest(BigDecimal.ONE, null), teacher))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.error()).isEqualTo("NOT_FOUND"));

        GradeRow r = service.override(ws, 12, new OverrideRequest(new BigDecimal("8.5"), "  Cộng điểm trình bày "), teacher);
        assertThat(r.finalScore()).isEqualByComparingTo("8.5");
        assertThat(r.score()).isEqualByComparingTo("5");
        assertThat(r.overrideNote()).isEqualTo("Cộng điểm trình bày");
        assertThat(g.getOverrideBy()).isEqualTo(7);
        verify(audit).log(eq(7), eq(12), eq("WORKSPACE_GRADE_OVERRIDE"), contains("score=8.50"));

        // máy chấm chạy lại KHÔNG xóa điểm sửa tay
        when(grader.grade(anyString(), anyList(), any())).thenReturn(new JavaGrader.Outcome(GradeStatus.DONE, null, "Main",
                List.of(), new BigDecimal("10.00"), BigDecimal.TEN, 2, 2));
        service.regrade(ws, new RegradeRequest(List.of(12)), teacher);
        assertThat(g.getScore()).isEqualByComparingTo("10");
        assertThat(g.getOverrideScore()).isEqualByComparingTo("8.5");

        GradeRow cleared = service.override(ws, 12, new OverrideRequest(null, "bỏ"), teacher);
        assertThat(cleared.overrideScore()).isNull();
        assertThat(cleared.overrideNote()).isNull();
        assertThat(cleared.finalScore()).isEqualByComparingTo("10");
    }

    @Test
    void override_ungraded_conflict() throws Exception {
        configure();
        assertThatThrownBy(() -> service.override(ws, 12, new OverrideRequest(BigDecimal.ONE, null), teacher))
                .isInstanceOfSatisfying(ApiException.class, e -> {
                    assertThat(e.error()).isEqualTo("INVALID_STATE");
                    assertThat(e.getMessage()).isEqualTo("Bài nộp chưa được chấm");
                });
    }

    @Test
    void updateConfig_validatesAndAudits() throws Exception {
        assertThatThrownBy(() -> service.updateConfig(ws, new GradingUpdate(new ObjectMapper().readTree("{\"tests\":[]}"),
                false), teacher)).hasMessage("Cần ít nhất 1 test");
        verify(workspaces, never()).setGradingConfig(anyInt(), any());
        when(runner.run(anyList(), any(), any(), anyLong(), anyInt(), anyInt())).thenReturn(
                new ProcessRunner.Result(0, false, false, new byte[0],
                        "openjdk version \"21.0.12\" 2026-08-18".getBytes(StandardCharsets.UTF_8), 10));
        when(grader.workRoot()).thenReturn(dir.resolve("work"));
        when(grader.tools()).thenReturn(new JavaGrader.Tools("javac", "java"));
        GradingInfo info = service.updateConfig(ws, new GradingUpdate(new ObjectMapper().readTree(
                "{\"tests\":[{\"name\":\"a\"}]}"), false), teacher);
        assertThat(info.config().get("maxScore").asInt()).isEqualTo(10);
        assertThat(info.javaAvailable()).isTrue();
        assertThat(info.javaVersion()).isEqualTo("21.0.12");
        verify(workspaces).setGradingConfig(eq(5), contains("\"tests\""));
        verify(audit).log(eq(7), isNull(), eq("WORKSPACE_GRADING"), contains("tests=1"));
        service.updateConfig(ws, new GradingUpdate(null, false), teacher);
        verify(workspaces).setGradingConfig(5, null);
    }

    @Test
    void solutionSources_rules() {
        assertThat(GradingService.fileNameFor("/* public class Fake */ import x; public final class Bai1 { }")).isEqualTo("Bai1.java");
        assertThat(GradingService.fileNameFor("class Helper {} ")).isEqualTo("Helper.java");
        assertThat(GradingService.fileNameFor("int x;")).isEqualTo("Main.java");
        assertThatThrownBy(() -> GradingService.solutionSources(new RunSolutionRequest(null, " ", null)))
                .hasMessage("Gửi 'files' (1–20 file) hoặc 'code'");
        assertThatThrownBy(() -> GradingService.solutionSources(new RunSolutionRequest(
                List.of(new SolutionFile("../Main.java", "")), null, null))).hasMessageContaining("Đường dẫn file không hợp lệ");
        assertThatThrownBy(() -> GradingService.solutionSources(new RunSolutionRequest(null, "x".repeat(200 * 1024 + 1), null)))
                .hasMessage("Tổng mã nguồn vượt 200 KB");
        assertThat(GradingService.solutionSources(new RunSolutionRequest(
                List.of(new SolutionFile("src\\vn\\Main.java", "class Main{}")), null, null)))
                .extracting(SourceFiles.Source::path).containsExactly("src/vn/Main.java");
    }

    @Test
    void overviewAverage_normalisedToCurrentMaxScore() throws Exception {
        // v1.19: chấm với maxScore 10 (được 10/10), sau đó đổi maxScore = 100 mà chưa chấm lại máy này;
        // máy 13 chấm theo cấu hình mới được 50/100 → trung bình phải là (100 + 50) / 2 = 75, không phải 30
        ws.setGradingConfig(new ObjectMapper().readTree("{\"maxScore\":100,\"tests\":[{\"name\":\"a\",\"expected\":\"1\"}]}"));
        WorkspaceGrade old = new WorkspaceGrade(5, 12);
        old.setStatus(GradeStatus.DONE);
        old.setScore(new BigDecimal("10.00"));
        old.setMaxScore(BigDecimal.TEN);
        table.put("5:12", old);
        WorkspaceGrade fresh = new WorkspaceGrade(5, 13);
        fresh.setStatus(GradeStatus.DONE);
        fresh.setScore(new BigDecimal("50.00"));
        fresh.setMaxScore(new BigDecimal("100"));
        table.put("5:13", fresh);
        WorkspaceSubmission s12 = submissions.findByWorkspaceId(5).get(0);
        WorkspaceSubmission s13 = new WorkspaceSubmission(5, 13);
        s13.setSubmittedAt(LocalDateTime.of(2026, 12, 5, 9, 5));
        when(submissions.findByWorkspaceId(5)).thenReturn(List.of(s12, s13));

        GradesOverview ov = service.overview(ws);
        assertThat(ov.summary().avgScore()).isEqualByComparingTo("75");
        assertThat(ov.summary().fullScore()).isEqualTo(1); // 10/10 vẫn là điểm tối đa của dòng đó
    }
}
