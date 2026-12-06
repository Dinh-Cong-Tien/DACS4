package vn.edu.vku.labmaster.service;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.util.ReflectionTestUtils;
import vn.edu.vku.labmaster.config.LabmasterProperties;
import vn.edu.vku.labmaster.dto.ApiException;
import vn.edu.vku.labmaster.dto.WorkspaceDtos.*;
import vn.edu.vku.labmaster.entity.*;
import vn.edu.vku.labmaster.repository.*;
import vn.edu.vku.labmaster.security.AuthUser;
import vn.edu.vku.labmaster.tcp.Json;
import vn.edu.vku.labmaster.tcp.Opcode;
import vn.edu.vku.labmaster.tcp.RecordingSession;
import vn.edu.vku.labmaster.tcp.SessionRegistry;
import vn.edu.vku.labmaster.websocket.ComputerStatusPublisher;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDateTime;
import java.util.*;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/** v1.10 – luồng phát / gia hạn / thu / kết thúc / Agent nộp bài (docs/03 Mục 15) – không cần DB. */
class WorkspaceServiceFlowTest {

    static final String SECRET = "test-secret";
    static final LocalDateTime NOW = LocalDateTime.of(2026, 11, 28, 9, 32, 5);

    @TempDir
    Path dir;

    WorkspaceRepository workspaces = mock(WorkspaceRepository.class);
    WorkspaceSubmissionRepository submissions = mock(WorkspaceSubmissionRepository.class);
    ComputerRepository computers = mock(ComputerRepository.class);
    ComputerRoomRepository rooms = mock(ComputerRoomRepository.class);
    ClassSessionRepository classSessions = mock(ClassSessionRepository.class);
    SessionParticipantRepository participants = mock(SessionParticipantRepository.class);
    ComputerStatusPublisher publisher = mock(ComputerStatusPublisher.class);
    AuditService audit = mock(AuditService.class);
    GradingService grading = mock(GradingService.class);
    SessionRegistry registry = new SessionRegistry();
    AuthUser teacher = new AuthUser(7, "teacher", "ROLE_TEACHER");
    WorkspaceService service;

    /** Bảng workspace_submissions giả trong bộ nhớ. */
    Map<String, WorkspaceSubmission> table = new LinkedHashMap<>();
    int nextSubId = 1;
    List<Computer> room1 = new ArrayList<>();

    @BeforeEach
    void setUp() {
        LabmasterProperties props = new LabmasterProperties(null, SECRET, 1, null, null, null, null,
                new LabmasterProperties.WorkspaceOptions(dir.toString()), null);
        service = new WorkspaceService(workspaces, submissions, computers, rooms, classSessions, participants, registry,
                new RoomLocks(), publisher, audit, grading, props, 8080);
        service.setClock(() -> NOW);
        when(submissions.save(any(WorkspaceSubmission.class))).thenAnswer(inv -> {
            WorkspaceSubmission s = inv.getArgument(0);
            if (s.getId() == null) ReflectionTestUtils.setField(s, "id", nextSubId++);
            table.put(s.getWorkspaceId() + ":" + s.getComputerId(), s);
            return s;
        });
        when(submissions.findByWorkspaceId(anyInt())).thenAnswer(inv -> table.values().stream()
                .filter(s -> s.getWorkspaceId().equals(inv.getArgument(0))).toList());
        when(submissions.findByWorkspaceIdAndComputerId(anyInt(), anyInt())).thenAnswer(inv ->
                Optional.ofNullable(table.get(inv.getArgument(0) + ":" + inv.getArgument(1))));
        when(computers.findByRoomIdOrderByComputerNameAsc(1)).thenReturn(room1);
        when(computers.findById(anyInt())).thenAnswer(inv -> room1.stream()
                .filter(c -> c.getId().equals(inv.getArgument(0))).findFirst());
        when(workspaces.findFirstByRoomIdAndStatusIn(anyInt(), any())).thenReturn(Optional.empty());
        when(classSessions.findFirstByRoomIdAndEndedAtIsNull(anyInt())).thenReturn(Optional.empty());
    }

    Computer pc(int id, int roomId, boolean online) {
        Computer c = new Computer();
        ReflectionTestUtils.setField(c, "id", id);
        c.setRoomId(roomId);
        c.setComputerName(String.format("LAB01-PC%02d", id));
        if (roomId == 1) room1.add(c);
        if (online) registry.register(new RecordingSession(id, String.format("00:00:00:00:00:%02d", id), roomId, c.getComputerName()));
        return c;
    }

    RecordingSession session(int id) {
        return (RecordingSession) registry.get(id);
    }

    Workspace ws(int id, WorkspaceStatus status, LocalDateTime deadline) {
        Workspace w = new Workspace();
        ReflectionTestUtils.setField(w, "id", id);
        w.setRoomId(1);
        w.setTitle("Lab 3 – Danh sách liên kết");
        w.setFolderName("Lab 3 - Danh sach lien ket");
        w.setDurationMinutes(90);
        w.setStatus(status);
        w.setFileName("lab3.zip");
        w.setFileSize(1234L);
        w.setFileCount(3);
        w.setFileSha256("ab".repeat(32));
        w.setCreatedAt(NOW.minusHours(1));
        if (status != WorkspaceStatus.DRAFT) {
            w.setStartedAt(deadline.minusMinutes(90));
            w.setDeadlineAt(deadline);
        }
        when(workspaces.findById(id)).thenReturn(Optional.of(w));
        return w;
    }

    WorkspaceSubmission row(int wsId, int cid, WorkspaceSubmissionState state) {
        WorkspaceSubmission s = new WorkspaceSubmission(wsId, cid);
        ReflectionTestUtils.setField(s, "id", nextSubId++);
        s.setState(state);
        table.put(wsId + ":" + cid, s);
        return s;
    }

    static int status(ApiException e) {
        return e.status().value();
    }

    // ================================================================== start

    @Test
    void start_conflictWhenAnotherActiveInRoom() {
        ws(5, WorkspaceStatus.DRAFT, null);
        Workspace other = ws(4, WorkspaceStatus.RUNNING, NOW.plusMinutes(30));
        when(workspaces.findFirstByRoomIdAndStatusIn(eq(1), any())).thenReturn(Optional.of(other));
        assertThatThrownBy(() -> service.start(5, teacher)).isInstanceOfSatisfying(ApiException.class, e -> {
            assertThat(status(e)).isEqualTo(409);
            assertThat(e.error()).isEqualTo("WORKSPACE_ALREADY_ACTIVE");
        });
        verify(workspaces, never()).markRunning(any(), any(), any());
    }

    @Test
    void start_notDraft_conflict() {
        ws(5, WorkspaceStatus.CLOSED, NOW);
        assertThatThrownBy(() -> service.start(5, teacher)).isInstanceOfSatisfying(ApiException.class,
                e -> assertThat(status(e)).isEqualTo(409));
    }

    @Test
    void start_dispatchesToOnline_skipsOffline_createsSentRows() {
        Workspace w = ws(5, WorkspaceStatus.DRAFT, null);
        pc(1, 1, true);
        pc(2, 1, false);
        when(workspaces.markRunning(eq(5), any(), any())).thenAnswer(inv -> {
            w.setStatus(WorkspaceStatus.RUNNING);
            w.setStartedAt(inv.getArgument(1));
            w.setDeadlineAt(inv.getArgument(2));
            return 1;
        });

        DispatchResult r = service.start(5, teacher);

        assertThat(r.dispatched()).isEqualTo(1);
        assertThat(r.skippedOffline()).containsExactly(2);
        verify(workspaces).markRunning(5, NOW, NOW.plusMinutes(90));
        JsonNode p = session(1).last(Opcode.WORKSPACE_START).json();
        assertThat(p.path("workspaceId").asInt()).isEqualTo(5);
        assertThat(p.path("folderName").asText()).isEqualTo("Lab 3 - Danh sach lien ket");
        assertThat(p.path("collecting").asBoolean()).isFalse();
        assertThat(p.path("deadlineAt").asText()).isEqualTo("2026-11-28T11:02:05");
        assertThat(p.path("serverNow").asText()).isEqualTo("2026-11-28T09:32:05");
        assertThat(p.path("download").path("httpPort").asInt()).isEqualTo(8080);
        assertThat(p.path("download").path("path").asText()).isEqualTo("/api/v1/agent/workspaces/5/starter");
        assertThat(p.path("download").path("token").asText()).isEqualTo(WorkspaceArchives.token(SECRET, 5, 1));
        assertThat(p.path("download").path("sha256").asText()).isEqualTo("ab".repeat(32));
        assertThat(p.path("upload").path("path").asText()).isEqualTo("/api/v1/agent/workspaces/5/submission");
        assertThat(table.get("5:1").getState()).isEqualTo(WorkspaceSubmissionState.SENT);
        assertThat(table).doesNotContainKey("5:2");
        verify(publisher, atLeastOnce()).send(eq("/topic/workspaces/5/progress"), eq(1), any());
        verify(audit).log(eq(7), isNull(), eq("WORKSPACE_START"), contains("workspaceId=5, roomId=1"));
    }

    // ================================================================== extend

    @Test
    void extend_addsMinutes_resendsStart() {
        LocalDateTime deadline = NOW.plusMinutes(5);
        Workspace w = ws(5, WorkspaceStatus.RUNNING, deadline);
        pc(1, 1, true);
        row(5, 1, WorkspaceSubmissionState.READY);
        when(workspaces.extend(eq(5), any(), any())).thenAnswer(inv -> {
            w.setDeadlineAt(inv.getArgument(1));
            w.setDurationMinutes(inv.getArgument(2));
            return 1;
        });

        WorkspaceDetail d = service.extend(5, 10, teacher);

        verify(workspaces).extend(5, deadline.plusMinutes(10), 100);
        assertThat(d.deadlineAt()).isEqualTo(deadline.plusMinutes(10));
        assertThat(d.durationMinutes()).isEqualTo(100);
        assertThat(session(1).last(Opcode.WORKSPACE_START).json().path("deadlineAt").asText()).isEqualTo("2026-11-28T09:47:05");
        assertThat(table.get("5:1").getState()).isEqualTo(WorkspaceSubmissionState.READY); // không hạ trạng thái
        verify(audit).log(eq(7), isNull(), eq("WORKSPACE_EXTEND"), contains("minutes=10"));
    }

    @Test
    void extend_validation() {
        Workspace w = ws(5, WorkspaceStatus.RUNNING, NOW);
        assertThatThrownBy(() -> service.extend(5, 0, teacher)).isInstanceOfSatisfying(ApiException.class, e -> assertThat(status(e)).isEqualTo(400));
        assertThatThrownBy(() -> service.extend(5, 241, teacher)).isInstanceOfSatisfying(ApiException.class, e -> assertThat(status(e)).isEqualTo(400));
        w.setDurationMinutes(590);
        assertThatThrownBy(() -> service.extend(5, 20, teacher)).isInstanceOfSatisfying(ApiException.class, e -> assertThat(status(e)).isEqualTo(400));
        ws(6, WorkspaceStatus.DRAFT, null);
        assertThatThrownBy(() -> service.extend(6, 10, teacher)).isInstanceOfSatisfying(ApiException.class, e -> assertThat(status(e)).isEqualTo(409));
        verify(workspaces, never()).extend(any(), any(), any());
    }

    // ================================================================== collect

    @Test
    void collect_onlyUnsubmitted_andStartCollectingForMachinesWithoutRow() {
        Workspace w = ws(5, WorkspaceStatus.RUNNING, NOW.minusMinutes(1));
        pc(1, 1, true);
        pc(2, 1, true);
        pc(3, 1, true);
        pc(4, 1, false);
        row(5, 1, WorkspaceSubmissionState.SUBMITTED);
        row(5, 2, WorkspaceSubmissionState.READY);
        row(5, 4, WorkspaceSubmissionState.READY);
        when(workspaces.markCollecting(5, NOW)).thenAnswer(inv -> {
            w.setStatus(WorkspaceStatus.COLLECTING);
            w.setCollectRequestedAt(NOW);
            return 1;
        });

        DispatchResult r = service.collect(5, null, teacher);

        assertThat(r.dispatched()).isEqualTo(2);
        assertThat(r.skippedOffline()).containsExactly(4);
        assertThat(session(1).sent).isEmpty();
        assertThat(session(2).last(Opcode.WORKSPACE_COLLECT).json().path("workspaceId").asInt()).isEqualTo(5);
        JsonNode start3 = session(3).last(Opcode.WORKSPACE_START).json();
        assertThat(start3.path("collecting").asBoolean()).isTrue();
        assertThat(table.get("5:3").getState()).isEqualTo(WorkspaceSubmissionState.SENT);
        verify(audit).log(eq(7), isNull(), eq("WORKSPACE_COLLECT"), contains("dispatched=2"));
    }

    @Test
    void collect_specificIds_includingSubmitted() {
        Workspace w = ws(5, WorkspaceStatus.COLLECTING, NOW);
        pc(1, 1, true);
        pc(2, 1, true);
        row(5, 1, WorkspaceSubmissionState.SUBMITTED);
        row(5, 2, WorkspaceSubmissionState.SUBMIT_FAILED);
        when(workspaces.markCollecting(5, NOW)).thenReturn(1);

        DispatchResult r = service.collect(5, List.of(1, 99), teacher);

        assertThat(r.dispatched()).isEqualTo(1);
        assertThat(r.skippedOffline()).containsExactly(99); // không thuộc phòng
        assertThat(session(1).last(Opcode.WORKSPACE_COLLECT)).isNotNull();
        assertThat(session(2).sent).isEmpty();
    }

    @Test
    void collect_closed_conflict() {
        ws(5, WorkspaceStatus.CLOSED, NOW);
        assertThatThrownBy(() -> service.collect(5, null, teacher)).isInstanceOfSatisfying(ApiException.class,
                e -> assertThat(status(e)).isEqualTo(409));
        verify(workspaces, never()).markCollecting(any(), any());
    }

    // ================================================================== close / delete

    @Test
    void close_sendsEndToRoom() {
        Workspace w = ws(5, WorkspaceStatus.COLLECTING, NOW);
        pc(1, 1, true);
        pc(2, 2, true); // phòng khác – không nhận
        when(workspaces.markClosed(5, NOW)).thenAnswer(inv -> {
            w.setStatus(WorkspaceStatus.CLOSED);
            return 1;
        });
        WorkspaceDetail d = service.close(5, teacher);
        assertThat(d.status()).isEqualTo(WorkspaceStatus.CLOSED);
        assertThat(session(1).last(Opcode.WORKSPACE_END).json().path("workspaceId").asInt()).isEqualTo(5);
        assertThat(session(2).sent).isEmpty();
        verify(audit).log(eq(7), isNull(), eq("WORKSPACE_CLOSE"), contains("workspaceId=5"));
    }

    @Test
    void close_whenNotActive_conflict() {
        ws(5, WorkspaceStatus.DRAFT, null);
        when(workspaces.markClosed(5, NOW)).thenReturn(0);
        assertThatThrownBy(() -> service.close(5, teacher)).isInstanceOfSatisfying(ApiException.class,
                e -> assertThat(status(e)).isEqualTo(409));
    }

    @Test
    void delete_onlyDraftOrClosed_removesFiles() throws Exception {
        ws(5, WorkspaceStatus.RUNNING, NOW);
        assertThatThrownBy(() -> service.delete(5, teacher)).isInstanceOfSatisfying(ApiException.class,
                e -> assertThat(status(e)).isEqualTo(409));
        ws(6, WorkspaceStatus.CLOSED, NOW);
        Path sub = Files.createDirectories(service.dirOf(6).resolve("submissions"));
        Files.writeString(sub.resolve("1.zip"), "x");
        service.delete(6, teacher);
        verify(workspaces).deleteById(6);
        assertThat(service.dirOf(6)).doesNotExist();
        verify(audit).log(eq(7), isNull(), eq("WORKSPACE_DELETE"), contains("workspaceId=6"));
    }

    // ================================================================== create

    @Test
    void create_fromArchive_storesStarter() throws Exception {
        when(rooms.existsById(1)).thenReturn(true);
        when(workspaces.save(any(Workspace.class))).thenAnswer(inv -> {
            Workspace w = inv.getArgument(0);
            ReflectionTestUtils.setField(w, "id", 9);
            return w;
        });
        byte[] zip = WorkspaceArchivesTest.zip("src/", null, "src/main.cpp", "int main(){}", "README.md", "x");
        CreatedWorkspace c = service.create(1, "  Lab 3 – Danh sách liên kết ", 90,
                new MockMultipartFile("archive", "Lab3.zip", "application/zip", zip), null, teacher);

        assertThat(c.id()).isEqualTo(9);
        assertThat(c.status()).isEqualTo(WorkspaceStatus.DRAFT);
        var captor = org.mockito.ArgumentCaptor.forClass(Workspace.class);
        verify(workspaces).save(captor.capture());
        Workspace w = captor.getValue();
        assertThat(w.getTitle()).isEqualTo("Lab 3 – Danh sách liên kết");
        assertThat(w.getFolderName()).isEqualTo("Lab 3 - Danh sach lien ket");
        assertThat(w.getFileName()).isEqualTo("Lab3.zip");
        assertThat(w.getFileCount()).isEqualTo(2);
        assertThat(w.getFileSize()).isEqualTo((long) zip.length);
        Path starter = service.dirOf(9).resolve("starter.zip");
        assertThat(Files.readAllBytes(starter)).isEqualTo(zip);
        assertThat(w.getFileSha256()).isEqualTo(WorkspaceArchives.sha256Hex(starter));
        try (var tmp = Files.list(dir.resolve("tmp"))) {
            assertThat(tmp).isEmpty(); // file tạm đã chuyển đi
        }
        verify(audit).log(eq(7), isNull(), eq("WORKSPACE_CREATE"), contains("workspaceId=9"));
    }

    @Test
    void create_fromFolderParts_keepsNestedRelativePaths() throws Exception {
        when(rooms.existsById(1)).thenReturn(true);
        when(workspaces.save(any(Workspace.class))).thenAnswer(inv -> {
            Workspace w = inv.getArgument(0);
            ReflectionTestUtils.setField(w, "id", 10);
            return w;
        });
        List<org.springframework.web.multipart.MultipartFile> parts = List.of(
                new MockMultipartFile("files", "src/main.cpp", "text/plain", "int main(){}".getBytes()),
                new MockMultipartFile("files", "src/lib/list.h", "text/plain", "#pragma once".getBytes()),
                new MockMultipartFile("files", "README.md", "text/plain", new byte[0]));
        service.create(1, "Lab 4", 45, null, parts, teacher);
        Path starter = service.dirOf(10).resolve("starter.zip");
        assertThat(WorkspaceArchivesTest.entryNames(starter)).containsExactly("src/main.cpp", "src/lib/list.h", "README.md");
        var captor = org.mockito.ArgumentCaptor.forClass(Workspace.class);
        verify(workspaces).save(captor.capture());
        assertThat(captor.getValue().getFileCount()).isEqualTo(3);
        assertThat(captor.getValue().getFileName()).isEqualTo("Lab 4.zip");
    }

    @Test
    void create_validation() throws Exception {
        when(rooms.existsById(1)).thenReturn(true);
        byte[] zip = WorkspaceArchivesTest.zip("a.txt", "x");
        var archive = new MockMultipartFile("archive", "a.zip", "application/zip", zip);
        var part = new MockMultipartFile("files", "a.txt", "text/plain", "x".getBytes());
        // không có file / cả hai / thiếu tiêu đề / thời gian sai / phòng không tồn tại
        assertBad(() -> service.create(1, "T", 10, null, null, teacher));
        assertBad(() -> service.create(1, "T", 10, archive, List.of(part), teacher));
        assertBad(() -> service.create(1, " ", 10, archive, null, teacher));
        assertBad(() -> service.create(1, "x".repeat(101), 10, archive, null, teacher));
        assertBad(() -> service.create(1, "T", 0, archive, null, teacher));
        assertBad(() -> service.create(1, "T", 601, archive, null, teacher));
        assertBad(() -> service.create(2, "T", 10, archive, null, teacher));
        // zip slip / zip không có file / không phải zip
        assertBad(() -> service.create(1, "T", 10, new MockMultipartFile("archive", "e.zip", "application/zip",
                WorkspaceArchivesTest.zip("../evil.txt", "x")), null, teacher));
        assertBad(() -> service.create(1, "T", 10, new MockMultipartFile("archive", "e.zip", "application/zip",
                WorkspaceArchivesTest.zip("dir/", null)), null, teacher));
        assertBad(() -> service.create(1, "T", 10, new MockMultipartFile("archive", "e.zip", "application/zip",
                "not a zip".getBytes()), null, teacher));
        assertBad(() -> service.create(1, "T", 10, null, List.of(new MockMultipartFile("files", "../x.txt", "text/plain",
                "x".getBytes())), teacher));
        verify(workspaces, never()).save(any());
    }

    static void assertBad(org.assertj.core.api.ThrowableAssert.ThrowingCallable c) {
        assertThatThrownBy(c).isInstanceOfSatisfying(ApiException.class, e -> assertThat(status(e)).isEqualTo(400));
    }

    // ================================================================== Agent: tải đề / nộp bài

    @Test
    void agentStarter_tokenAndRoomChecks_recordsFirstDownload() throws Exception {
        ws(5, WorkspaceStatus.RUNNING, NOW.plusMinutes(10));
        pc(1, 1, true);
        Computer other = pc(3, 2, false);
        when(computers.findById(3)).thenReturn(Optional.of(other));
        Files.createDirectories(service.dirOf(5));
        Files.write(service.dirOf(5).resolve("starter.zip"), WorkspaceArchivesTest.zip("a.txt", "x"));

        assertThatThrownBy(() -> service.agentStarter(5, 1, "bad")).isInstanceOfSatisfying(ApiException.class,
                e -> assertThat(status(e)).isEqualTo(403));
        assertThatThrownBy(() -> service.agentStarter(5, 3, WorkspaceArchives.token(SECRET, 5, 3)))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(status(e)).isEqualTo(403)); // máy phòng khác

        var f = service.agentStarter(5, 1, WorkspaceArchives.token(SECRET, 5, 1));
        assertThat(f.path()).exists();
        assertThat(table.get("5:1").getDownloadedAt()).isEqualTo(NOW);
        service.setClock(() -> NOW.plusMinutes(1));
        service.agentStarter(5, 1, WorkspaceArchives.token(SECRET, 5, 1));
        assertThat(table.get("5:1").getDownloadedAt()).isEqualTo(NOW); // chỉ lần đầu

        ws(6, WorkspaceStatus.DRAFT, null);
        assertThatThrownBy(() -> service.agentStarter(6, 1, WorkspaceArchives.token(SECRET, 6, 1)))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(status(e)).isEqualTo(409));
    }

    @Test
    void agentSubmit_acceptsZip_lateSeconds_headersDecoded_overwritesFile() throws Exception {
        ws(5, WorkspaceStatus.COLLECTING, NOW.minusSeconds(125));
        pc(1, 1, true);
        row(5, 1, WorkspaceSubmissionState.READY);
        byte[] zip = WorkspaceArchivesTest.zip("main.cpp", "int main(){}", "list.h", "x");
        String name = java.net.URLEncoder.encode("Nguyễn Văn An", StandardCharsets.UTF_8);

        SubmitResult r = service.agentSubmit(5, 1, WorkspaceArchives.token(SECRET, 5, 1),
                new ByteArrayInputStream(zip), zip.length, "2251220001", name);

        assertThat(r.status()).isEqualTo("ACCEPTED");
        assertThat(r.lateSeconds()).isEqualTo(125);
        WorkspaceSubmission s = table.get("5:1");
        assertThat(s.getState()).isEqualTo(WorkspaceSubmissionState.SUBMITTED);
        assertThat(s.getStudentCode()).isEqualTo("2251220001");
        assertThat(s.getStudentName()).isEqualTo("Nguyễn Văn An");
        assertThat(s.getSubmittedAt()).isEqualTo(NOW);
        assertThat(s.getFileCount()).isEqualTo(2);
        assertThat(s.getFileSize()).isEqualTo((long) zip.length);
        assertThat(Files.readAllBytes(service.submissionPath(5, 1))).isEqualTo(zip);
        try (var l = Files.list(service.dirOf(5).resolve("submissions"))) {
            assertThat(l).hasSize(1); // không còn file tạm
        }
        WorkspaceDetail d = service.detail(5);
        assertThat(d.rows().get(0).fileName()).isEqualTo("2251220001_Nguyen Van An_Lab 3 - Danh sach lien ket.zip");
        assertThat(d.counts()).isEqualTo(new Counts(1, 0, 1, 0));

        // Thu lại: bản mới ghi đè, nộp trước hạn → lateSeconds âm
        ws(5, WorkspaceStatus.COLLECTING, NOW.plusMinutes(1));
        byte[] zip2 = WorkspaceArchivesTest.zip("main.cpp", "v2");
        SubmitResult r2 = service.agentSubmit(5, 1, WorkspaceArchives.token(SECRET, 5, 1),
                new ByteArrayInputStream(zip2), -1, "2251220001", name);
        assertThat(r2.lateSeconds()).isEqualTo(-60);
        assertThat(Files.readAllBytes(service.submissionPath(5, 1))).isEqualTo(zip2);
        assertThat(table.get("5:1").getFileCount()).isEqualTo(1);
    }

    @Test
    void agentSubmit_rejections() throws Exception {
        pc(1, 1, true);
        byte[] zip = WorkspaceArchivesTest.zip("a.txt", "x");
        String tok5 = WorkspaceArchives.token(SECRET, 5, 1);
        ws(5, WorkspaceStatus.CLOSED, NOW);
        assertStatus(() -> service.agentSubmit(5, 1, tok5, new ByteArrayInputStream(zip), zip.length, null, null), 409);
        ws(5, WorkspaceStatus.DRAFT, null);
        assertStatus(() -> service.agentSubmit(5, 1, tok5, new ByteArrayInputStream(zip), zip.length, null, null), 409);
        ws(5, WorkspaceStatus.RUNNING, NOW);
        assertStatus(() -> service.agentSubmit(5, 1, "0".repeat(32), new ByteArrayInputStream(zip), zip.length, null, null), 403);
        assertStatus(() -> service.agentSubmit(5, 1, tok5, new ByteArrayInputStream(zip), 51L * 1024 * 1024, null, null), 413);
        assertStatus(() -> service.agentSubmit(5, 1, tok5, new ByteArrayInputStream("garbage".getBytes()), 7, null, null), 400);
        assertThat(table).doesNotContainKey("5:1");
        assertThat(service.submissionPath(5, 1)).doesNotExist();
        try (var l = Files.list(service.dirOf(5).resolve("submissions"))) {
            assertThat(l).isEmpty(); // file tạm đã xóa
        }
    }

    static void assertStatus(org.assertj.core.api.ThrowableAssert.ThrowingCallable c, int code) {
        assertThatThrownBy(c).isInstanceOfSatisfying(ApiException.class, e -> assertThat(status(e)).isEqualTo(code));
    }

    @Test
    void agentSubmit_namesFallBackToParticipant_thenUnknownAndComputerName() throws Exception {
        ws(5, WorkspaceStatus.COLLECTING, NOW);
        pc(1, 1, true);
        pc(2, 1, true);
        ClassSession cs = mock(ClassSession.class);
        when(cs.getId()).thenReturn(33);
        when(classSessions.findFirstByRoomIdAndEndedAtIsNull(1)).thenReturn(Optional.of(cs));
        SessionParticipant p = new SessionParticipant(33, "22IT001", "Trần Thị B", SessionParticipant.ADMITTED, NOW);
        p.setComputerId(1);
        SessionParticipant pending = new SessionParticipant(33, "22IT999", "Người chờ", SessionParticipant.PENDING, NOW);
        pending.setComputerId(2);
        when(participants.findBySessionIdAndComputerIdAndLeftAtIsNull(33, 1)).thenReturn(List.of(p));
        when(participants.findBySessionIdAndComputerIdAndLeftAtIsNull(33, 2)).thenReturn(List.of(pending));
        byte[] zip = WorkspaceArchivesTest.zip("a.txt", "x");

        service.agentSubmit(5, 1, WorkspaceArchives.token(SECRET, 5, 1), new ByteArrayInputStream(zip), zip.length, "", " ");
        assertThat(table.get("5:1").getStudentCode()).isEqualTo("22IT001");
        assertThat(table.get("5:1").getStudentName()).isEqualTo("Trần Thị B");

        service.agentSubmit(5, 2, WorkspaceArchives.token(SECRET, 5, 2), new ByteArrayInputStream(zip), zip.length, null, null);
        assertThat(table.get("5:2").getStudentCode()).isEqualTo("UNKNOWN");
        assertThat(table.get("5:2").getStudentName()).isEqualTo("LAB01-PC02");
        assertThat(service.detail(5).rows().get(1).fileName()).isEqualTo("UNKNOWN_LAB01-PC02_Lab 3 - Danh sach lien ket.zip");
    }

    // ================================================================== tải bài nộp

    @Test
    void submissionsBundle_duplicateNamesGetComputerName_andCsvWithBom() throws Exception {
        ws(5, WorkspaceStatus.CLOSED, NOW);
        pc(1, 1, false);
        pc(2, 1, false);
        pc(3, 1, false);
        for (int cid : new int[]{1, 2}) {
            WorkspaceSubmission s = row(5, cid, WorkspaceSubmissionState.SUBMITTED);
            s.setStudentCode("UNKNOWN");
            s.setStudentName("Nguyễn, An");
            s.setSubmittedAt(NOW);
            s.setLateSeconds(125);
            s.setFileCount(1);
            s.setFileSize(10L);
            Files.createDirectories(service.submissionPath(5, cid).getParent());
            Files.write(service.submissionPath(5, cid), WorkspaceArchivesTest.zip("a.txt", "pc" + cid));
        }
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        service.writeSubmissionsBundle(5, out);

        Map<String, byte[]> entries = new LinkedHashMap<>();
        try (ZipInputStream z = new ZipInputStream(new ByteArrayInputStream(out.toByteArray()), StandardCharsets.UTF_8)) {
            ZipEntry e;
            while ((e = z.getNextEntry()) != null) entries.put(e.getName(), z.readAllBytes());
        }
        assertThat(entries.keySet()).containsExactly(
                "UNKNOWN_Nguyen_ An_Lab 3 - Danh sach lien ket_LAB01-PC01.zip",
                "UNKNOWN_Nguyen_ An_Lab 3 - Danh sach lien ket_LAB01-PC02.zip",
                "DanhSach.csv");
        byte[] csv = entries.get("DanhSach.csv");
        assertThat(Arrays.copyOf(csv, 3)).isEqualTo(new byte[]{(byte) 0xEF, (byte) 0xBB, (byte) 0xBF});
        String text = new String(csv, StandardCharsets.UTF_8);
        assertThat(text).contains("Máy,Mã,Họ tên,Trạng thái,Nộp lúc,Trễ (phút),Số file,Dung lượng");
        assertThat(text).contains("LAB01-PC01,UNKNOWN,\"Nguyễn, An\",SUBMITTED,2026-11-28 09:32:05,3,1,10");
        assertThat(text).contains("LAB01-PC03,,,,,,,"); // máy chưa nhận đề
        assertThat(service.submissionFile(5, 2).downloadName()).isEqualTo("UNKNOWN_Nguyen_ An_Lab 3 - Danh sach lien ket.zip");
        assertThatThrownBy(() -> service.submissionFile(5, 3)).isInstanceOfSatisfying(ApiException.class,
                e -> assertThat(e.status()).isEqualTo(HttpStatus.NOT_FOUND));
    }

    // ================================================================== TCP WORKSPACE_STATUS

    @Test
    void onStatus_updatesRow_onlyForRunningWorkspaceOfSendersRoom() throws Exception {
        ws(5, WorkspaceStatus.RUNNING, NOW);
        pc(1, 1, true);
        pc(2, 2, true);
        service.onStatus(session(1), Json.parse("{\"workspaceId\":5,\"state\":\"READY\",\"folder\":\"C:\\\\x\"}".getBytes()));
        assertThat(table.get("5:1").getState()).isEqualTo(WorkspaceSubmissionState.READY);

        service.onStatus(session(2), Json.parse("{\"workspaceId\":5,\"state\":\"READY\"}".getBytes())); // máy phòng khác
        assertThat(table).doesNotContainKey("5:2");
        service.onStatus(session(1), Json.parse("{\"workspaceId\":5,\"state\":\"BOGUS\"}".getBytes()));
        assertThat(table.get("5:1").getState()).isEqualTo(WorkspaceSubmissionState.READY);

        String longDetail = "e".repeat(300);
        service.onStatus(session(1), Json.parse(("{\"workspaceId\":5,\"state\":\"SUBMIT_FAILED\",\"detail\":\"" + longDetail + "\"}").getBytes()));
        assertThat(table.get("5:1").getState()).isEqualTo(WorkspaceSubmissionState.SUBMIT_FAILED);
        assertThat(table.get("5:1").getDetail()).hasSize(200);

        ws(6, WorkspaceStatus.CLOSED, NOW);
        service.onStatus(session(1), Json.parse("{\"workspaceId\":6,\"state\":\"READY\"}".getBytes()));
        assertThat(table).doesNotContainKey("6:1");
    }

    @Test
    void applyStatus_neverDowngradesSubmitted_andIgnoresAgentSubmitted() {
        WorkspaceSubmission s = row(5, 1, WorkspaceSubmissionState.SUBMITTED);
        assertThat(WorkspaceService.applyStatus(s, WorkspaceSubmissionState.READY, null)).isFalse();
        assertThat(WorkspaceService.applyStatus(s, WorkspaceSubmissionState.DOWNLOAD_FAILED, "x")).isFalse();
        assertThat(s.getState()).isEqualTo(WorkspaceSubmissionState.SUBMITTED);
        WorkspaceSubmission r = row(5, 2, WorkspaceSubmissionState.READY);
        assertThat(WorkspaceService.applyStatus(r, WorkspaceSubmissionState.SUBMITTED, null)).isFalse(); // chỉ HTTP đặt SUBMITTED
        assertThat(WorkspaceService.applyStatus(r, WorkspaceSubmissionState.DOWNLOAD_FAILED, "hash")).isTrue();
        assertThat(r.getDetail()).isEqualTo("hash");
        assertThat(WorkspaceService.applyStatus(r, WorkspaceSubmissionState.READY, null)).isTrue();
        assertThat(r.getDetail()).isNull();
    }

    // ================================================================== kết nối lại / đổi phòng

    @Test
    void restore_running_sendsStart() {
        Workspace w = ws(5, WorkspaceStatus.RUNNING, NOW.plusMinutes(30));
        when(workspaces.findFirstByRoomIdAndStatusIn(eq(1), any())).thenReturn(Optional.of(w));
        Computer c = pc(1, 1, true);
        service.restoreFor(session(1), c);
        assertThat(session(1).last(Opcode.WORKSPACE_START).json().path("collecting").asBoolean()).isFalse();
        assertThat(table.get("5:1").getState()).isEqualTo(WorkspaceSubmissionState.SENT);
    }

    @Test
    void restore_collecting_notSubmitted_sendsStartCollecting_submittedGetsNothing() {
        Workspace w = ws(5, WorkspaceStatus.COLLECTING, NOW);
        when(workspaces.findFirstByRoomIdAndStatusIn(eq(1), any())).thenReturn(Optional.of(w));
        Computer c1 = pc(1, 1, true);
        Computer c2 = pc(2, 1, true);
        row(5, 1, WorkspaceSubmissionState.READY);
        row(5, 2, WorkspaceSubmissionState.SUBMITTED);
        service.restoreFor(session(1), c1);
        service.restoreFor(session(2), c2);
        assertThat(session(1).last(Opcode.WORKSPACE_START).json().path("collecting").asBoolean()).isTrue();
        assertThat(table.get("5:1").getState()).isEqualTo(WorkspaceSubmissionState.READY); // không hạ
        assertThat(session(2).sent).isEmpty();
    }

    @Test
    void restore_noActiveWorkspace_sendsNothing() {
        Computer c = pc(1, 1, true);
        service.restoreFor(session(1), c);
        assertThat(session(1).sent).isEmpty();
    }

    @Test
    void computerLeftRoom_withActiveWorkspace_sendsEnd() {
        Workspace w = ws(5, WorkspaceStatus.RUNNING, NOW);
        when(workspaces.findFirstByRoomIdAndStatusIn(eq(1), any())).thenReturn(Optional.of(w));
        pc(1, 2, true);
        service.onComputerLeftRoom(session(1), 1);
        assertThat(session(1).last(Opcode.WORKSPACE_END).json().path("workspaceId").asInt()).isEqualTo(5);
        service.onComputerLeftRoom(session(1), 3); // phòng không có bài
        assertThat(session(1).sent).hasSize(1);
    }

    @Test
    void stateRestorer_callsWorkspaceRestore() {
        Computer c = pc(2, 1, true);
        ComputerRepository repo = mock(ComputerRepository.class);
        when(repo.findById(2)).thenReturn(Optional.of(c));
        ExamService exams = mock(ExamService.class);
        when(exams.runningExam(1)).thenReturn(Optional.empty());
        WorkspaceService wsMock = mock(WorkspaceService.class);
        StateRestorer restorer = new StateRestorer(repo, exams, mock(BroadcastService.class), new RemoteSessionManager(registry),
                publisher, mock(ThumbnailService.class), new ShowcaseState(), mock(AppPolicyService.class),
                mock(ClassSessionService.class));
        restorer.setV110(wsMock);
        restorer.restore(session(2));
        verify(wsMock).restoreFor(session(2), c);
    }

    // ================================================================== list / counts / realtime

    @Test
    void list_filtersByAllowedRooms_andCounts() {
        Workspace a = ws(5, WorkspaceStatus.RUNNING, NOW);
        Workspace b = ws(6, WorkspaceStatus.DRAFT, null);
        b.setRoomId(2);
        when(workspaces.findAllByOrderByCreatedAtDescIdDesc()).thenReturn(List.of(a, b));
        pc(1, 1, false);
        pc(2, 1, false);
        WorkspaceSubmission s = row(5, 1, WorkspaceSubmissionState.READY);
        WorkspaceSubmission f = row(5, 9, WorkspaceSubmissionState.DOWNLOAD_FAILED); // máy đã chuyển phòng
        when(submissions.findByWorkspaceIdIn(any())).thenReturn(List.of(s, f));

        List<WorkspaceSummary> list = service.list(null, Set.of(1));
        assertThat(list).extracting(WorkspaceSummary::id).containsExactly(5);
        assertThat(list.get(0).counts()).isEqualTo(new Counts(3, 1, 0, 1));
        assertThat(service.list(2, Set.of(1))).isEmpty();
    }

    @Test
    void progressEvent_shape() {
        Workspace w = ws(5, WorkspaceStatus.RUNNING, NOW);
        pc(1, 1, true);
        service.onStatus(session(1), parse("{\"workspaceId\":5,\"state\":\"READY\"}"));
        @SuppressWarnings("unchecked")
        var captor = org.mockito.ArgumentCaptor.forClass(Object.class);
        verify(publisher).send(eq("/topic/workspaces/5/progress"), eq(1), captor.capture());
        @SuppressWarnings("unchecked")
        Map<String, Object> ev = (Map<String, Object>) captor.getValue();
        assertThat(ev).containsKeys("workspaceId", "status", "deadlineAt", "serverNow", "row");
        assertThat(ev.get("status")).isEqualTo("RUNNING");
        RowDto row = (RowDto) ev.get("row");
        assertThat(row.computerId()).isEqualTo(1);
        assertThat(row.computerName()).isEqualTo("LAB01-PC01");
        assertThat(row.online()).isTrue();
        assertThat(row.state()).isEqualTo(WorkspaceSubmissionState.READY);
    }

    static JsonNode parse(String s) {
        try {
            return Json.parse(s.getBytes(StandardCharsets.UTF_8));
        } catch (java.io.IOException e) {
            throw new IllegalStateException(e);
        }
    }

    // ------------------------------------------------------------ v1.18 – tên người tạo

    @Test
    void v118_listAndDetailCarryCreatorUsername() {
        Workspace w = ws(5, WorkspaceStatus.DRAFT, null);
        w.setCreatedBy(3);
        when(workspaces.findByRoomIdOrderByCreatedAtDescIdDesc(1)).thenReturn(List.of(w));
        when(submissions.findByWorkspaceIdIn(any())).thenReturn(List.of());
        vn.edu.vku.labmaster.repository.UserRepository users = mock(vn.edu.vku.labmaster.repository.UserRepository.class);
        vn.edu.vku.labmaster.entity.User u = new vn.edu.vku.labmaster.entity.User();
        ReflectionTestUtils.setField(u, "id", 3);
        u.setUsername("teacher");
        when(users.findAllById(any())).thenReturn(List.of(u));
        assertThat(service.list(1, null).get(0).createdByUsername()).isNull(); // chưa có repo → null
        service.setV118(users);
        var s = service.list(1, null).get(0);
        assertThat(s.createdBy()).isEqualTo(3);
        assertThat(s.createdByUsername()).isEqualTo("teacher");
        assertThat(service.detail(5).createdByUsername()).isEqualTo("teacher");
    }
}
