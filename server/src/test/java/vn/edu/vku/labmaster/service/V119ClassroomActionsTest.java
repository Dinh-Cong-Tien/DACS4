package vn.edu.vku.labmaster.service;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.util.ReflectionTestUtils;
import vn.edu.vku.labmaster.config.LabmasterProperties;
import vn.edu.vku.labmaster.dto.ApiException;
import vn.edu.vku.labmaster.dto.ComputerDtos.CommandRequest;
import vn.edu.vku.labmaster.dto.ComputerDtos.CommandResult;
import vn.edu.vku.labmaster.entity.Computer;
import vn.edu.vku.labmaster.entity.ComputerStatus;
import vn.edu.vku.labmaster.entity.User;
import vn.edu.vku.labmaster.repository.ComputerRepository;
import vn.edu.vku.labmaster.repository.ComputerRoomRepository;
import vn.edu.vku.labmaster.repository.UserRepository;
import vn.edu.vku.labmaster.security.AuthUser;
import vn.edu.vku.labmaster.security.RoomAccessService;
import vn.edu.vku.labmaster.tcp.Json;
import vn.edu.vku.labmaster.tcp.Opcode;
import vn.edu.vku.labmaster.tcp.PendingRequests;
import vn.edu.vku.labmaster.tcp.RecordingSession;
import vn.edu.vku.labmaster.tcp.SessionRegistry;
import vn.edu.vku.labmaster.websocket.ComputerStatusPublisher;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/** v1.19 – Chạy chương trình / mở web, Gửi file, Đăng xuất Windows (docs/01 0x003A–0x003E, docs/03 Mục 22). */
class V119ClassroomActionsTest {

    static final String SECRET = "test-agent-secret";

    @TempDir
    Path tmp;

    ComputerRepository computers = mock(ComputerRepository.class);
    UserRepository users = mock(UserRepository.class);
    RoomAccessService access = mock(RoomAccessService.class);
    AuditService audit = mock(AuditService.class);
    ComputerEventService events = mock(ComputerEventService.class);
    SessionRegistry registry = new SessionRegistry();
    Map<Integer, Computer> pcs = new HashMap<>();
    AuthUser teacher = new AuthUser(7, "teacher", "ROLE_TEACHER");
    AuthUser admin = new AuthUser(1, "admin", "ROLE_ADMIN");
    ClassroomActionService svc;

    @BeforeEach
    void setUp() {
        when(computers.findById(anyInt())).thenAnswer(inv -> Optional.ofNullable(pcs.get(inv.<Integer>getArgument(0))));
        when(computers.findAllById(any())).thenAnswer(inv -> {
            List<Computer> out = new ArrayList<>();
            for (Object id : (Iterable<?>) inv.getArgument(0)) if (pcs.containsKey(id)) out.add(pcs.get(id));
            return out;
        });
        User u = mock(User.class);
        when(u.getFullName()).thenReturn("Giảng viên Thực hành");
        when(users.findById(anyInt())).thenReturn(Optional.of(u));
        LabmasterProperties props = new LabmasterProperties(null, SECRET, 1, null, null, null, null,
                new LabmasterProperties.WorkspaceOptions(tmp.resolve("workspaces").toString()), null);
        svc = new ClassroomActionService(computers, registry, access, audit, events, users, props, 8080);
    }

    Computer pc(int id, ComputerStatus status) {
        Computer c = new Computer();
        ReflectionTestUtils.setField(c, "id", id);
        c.setRoomId(1);
        c.setComputerName(String.format("LAB01-PC%02d", id));
        c.setStatus(status);
        pcs.put(id, c);
        if (status != ComputerStatus.OFFLINE) {
            registry.register(new RecordingSession(id, String.format("00:00:00:00:00:%02d", id), 1, c.getComputerName()));
        }
        return c;
    }

    RecordingSession s(int id) {
        return (RecordingSession) registry.get(id);
    }

    static JsonNode json(String raw) throws Exception {
        return Json.parse(raw.getBytes(StandardCharsets.UTF_8));
    }

    // ================================================================== LAUNCH

    @Test
    void validateLaunch_rules() {
        assertThat(ClassroomActionService.validateLaunch("url", " https://vku.udn.vn/de-thi ", "x"))
                .isEqualTo(new ClassroomActionService.LaunchSpec("URL", "https://vku.udn.vn/de-thi", null));
        assertThat(ClassroomActionService.validateLaunch("PROGRAM", "notepad.exe", " C:\\a.txt "))
                .isEqualTo(new ClassroomActionService.LaunchSpec("PROGRAM", "notepad.exe", "C:\\a.txt"));
        assertThat(ClassroomActionService.validateLaunch("PROGRAM", "%USERPROFILE%\\Desktop", "  ").arguments()).isNull();
        for (String[] bad : new String[][]{
                {"SCRIPT", "x"}, {null, "x"}, {"URL", ""}, {"URL", "ftp://a.b"}, {"URL", "javascript:alert(1)"},
                {"URL", "file:///C:/x"}, {"URL", "https://"}, {"URL", "https://a.b/\nx"}, {"PROGRAM", "a\"b"},
                {"PROGRAM", "x".repeat(261)}, {"URL", "https://a.b/" + "x".repeat(2000)}}) {
            assertThatThrownBy(() -> ClassroomActionService.validateLaunch(bad[0], bad[1], null))
                    .as(Arrays.toString(bad)).isInstanceOf(ApiException.class);
        }
        assertThatThrownBy(() -> ClassroomActionService.validateLaunch("PROGRAM", "a.exe", "x".repeat(501)))
                .isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> ClassroomActionService.validateLaunch("PROGRAM", "a.exe", "a\r\nb"))
                .isInstanceOf(ApiException.class);
    }

    @Test
    void launch_sendsToOnline_skipsOfflineAndExam_audits() throws Exception {
        pc(1, ComputerStatus.ONLINE);
        pc(2, ComputerStatus.LOCKED);
        pc(3, ComputerStatus.OFFLINE);
        pc(4, ComputerStatus.IN_EXAM);
        ClassroomActionService.ActionResult r = svc.launch(List.of(4, 3, 2, 1), "URL", "https://lms.vku.udn.vn", null, teacher);
        assertThat(r.id()).matches("l-[0-9a-f]{12}");
        assertThat(r.dispatched()).containsExactly(1, 2);
        assertThat(r.skippedOffline()).containsExactly(3);
        assertThat(r.skippedInExam()).containsExactly(4);
        JsonNode p = s(1).last(Opcode.LAUNCH).json();
        assertThat(p.get("launchId").asText()).isEqualTo(r.id());
        assertThat(p.get("kind").asText()).isEqualTo("URL");
        assertThat(p.get("target").asText()).isEqualTo("https://lms.vku.udn.vn");
        assertThat(p.has("arguments")).isFalse();
        assertThat(p.get("from").asText()).isEqualTo("Giảng viên Thực hành");
        assertThat(s(4).last(Opcode.LAUNCH)).isNull();
        verify(access).requireComputers(eq(teacher), anyCollection());
        verify(audit, times(2)).log(eq(7), anyInt(), eq("LAUNCH"), eq("URL https://lms.vku.udn.vn"));

        // kết quả: chỉ máy trong lượt chạy, đúng launchId
        svc.onLaunchResult(1, json("{\"launchId\":\"" + r.id() + "\",\"ok\":true}"));
        svc.onLaunchResult(2, json("{\"launchId\":\"" + r.id() + "\",\"ok\":false,\"error\":\"Không tìm thấy chương trình\"}"));
        svc.onLaunchResult(4, json("{\"launchId\":\"" + r.id() + "\",\"ok\":true}"));   // không được gửi
        svc.onLaunchResult(1, json("{\"launchId\":\"l-000000000000\",\"ok\":true}"));   // lượt lạ
        svc.onLaunchResult(1, json("{\"ok\":true}"));
        verify(events).publish(eq("LAUNCH_RESULT"), eq(pcs.get(1)),
                argThat(m -> Boolean.TRUE.equals(m.get("ok")) && r.id().equals(m.get("launchId")) && m.get("error") == null));
        verify(events).publish(eq("LAUNCH_RESULT"), eq(pcs.get(2)),
                argThat(m -> Boolean.FALSE.equals(m.get("ok")) && "Không tìm thấy chương trình".equals(m.get("error"))));
        verifyNoMoreInteractions(events);
    }

    /** Lỗi thật (kiểm thử live): Agent trả LAUNCH_RESULT ngay khi nhận – trước khi vòng gửi kết thúc – vẫn phải được nhận. */
    @Test
    void launch_instantReply_duringDispatch_isAccepted() throws Exception {
        for (int id : new int[]{1, 2}) {
            Computer c = new Computer();
            ReflectionTestUtils.setField(c, "id", id);
            c.setRoomId(1);
            c.setComputerName("PC" + id);
            c.setStatus(ComputerStatus.ONLINE);
            pcs.put(id, c);
            registry.register(new RecordingSession(id, "00:00:00:00:00:0" + id, 1, c.getComputerName()) {
                @Override
                public synchronized boolean send(int opcode, byte[] payload) {
                    boolean ok = super.send(opcode, payload);
                    if (opcode == Opcode.LAUNCH) { // trả lời đồng bộ, giữa vòng gửi
                        try {
                            String lid = Json.parse(payload).get("launchId").asText();
                            svc.onLaunchResult(id, json("{\"launchId\":\"" + lid + "\",\"ok\":true}"));
                        } catch (Exception e) {
                            throw new IllegalStateException(e);
                        }
                    }
                    return ok;
                }
            });
        }
        svc.launch(List.of(1, 2), "URL", "https://a.b", null, teacher);
        verify(events, times(2)).publish(eq("LAUNCH_RESULT"), any(), argThat(m -> Boolean.TRUE.equals(m.get("ok"))));
    }

    @Test
    void launch_roomForbidden_sendsNothing() {
        pc(1, ComputerStatus.ONLINE);
        doThrow(ApiException.forbidden("ROOM")).when(access).requireComputers(any(), anyCollection());
        assertThatThrownBy(() -> svc.launch(List.of(1), "PROGRAM", "notepad", null, teacher)).isInstanceOf(ApiException.class);
        assertThat(s(1).sent).isEmpty();
    }

    @Test
    void launch_badTargets() {
        pc(1, ComputerStatus.ONLINE);
        assertThatThrownBy(() -> svc.launch(List.of(), "URL", "https://a.b", null, teacher)).isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> svc.launch(null, "URL", "https://a.b", null, teacher)).isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> svc.launch(List.of(1, 99), "URL", "https://a.b", null, teacher))
                .isInstanceOf(ApiException.class).hasMessageContaining("99");
        assertThat(s(1).sent).isEmpty();
    }

    // ================================================================== FILE_PUSH

    @Test
    void cleanFileName_rules() {
        assertThat(ClassroomActionService.cleanFileName("Bài tập 1.docx")).isEqualTo("Bài tập 1.docx");
        assertThat(ClassroomActionService.cleanFileName("C:\\Users\\gv\\de thi.pdf")).isEqualTo("de thi.pdf");
        assertThat(ClassroomActionService.cleanFileName("../../evil.bat")).isEqualTo("evil.bat");
        assertThat(ClassroomActionService.cleanFileName("a<b>c:d|e?.txt")).isEqualTo("a_b_c_d_e_.txt");
        assertThat(ClassroomActionService.cleanFileName("  . ")).isEqualTo("file");
        assertThat(ClassroomActionService.cleanFileName(null)).isEqualTo("file");
        assertThat(ClassroomActionService.cleanFileName("CON.txt")).isEqualTo("_CON.txt");
        assertThat(ClassroomActionService.cleanFileName("ten.")).isEqualTo("ten");
        String longName = ClassroomActionService.cleanFileName("x".repeat(300) + ".pdf");
        assertThat(longName).hasSize(120).endsWith(".pdf");
    }

    @Test
    void token_perTransferAndComputer() {
        String t = ClassroomActionService.token(SECRET, "f-0123456789ab", 5);
        assertThat(t).matches("[0-9a-f]{32}");
        assertThat(ClassroomActionService.tokenMatches(SECRET, "f-0123456789ab", 5, t.toUpperCase())).isTrue();
        assertThat(ClassroomActionService.tokenMatches(SECRET, "f-0123456789ab", 6, t)).isFalse();
        assertThat(ClassroomActionService.tokenMatches(SECRET, "f-0123456789ac", 5, t)).isFalse();
        assertThat(ClassroomActionService.tokenMatches(SECRET, "f-0123456789ab", 5, null)).isFalse();
        // khác token bài tập (tiền tố "ws:") dù cùng số
        assertThat(t).isNotEqualTo(WorkspaceArchives.token(SECRET, 5, 5));
    }

    @Test
    void sendFile_storesPushesDownloadsAndReports() throws Exception {
        pc(1, ComputerStatus.ONLINE);
        pc(2, ComputerStatus.OFFLINE);
        pc(3, ComputerStatus.IN_EXAM);
        byte[] data = "Nội dung tài liệu".getBytes(StandardCharsets.UTF_8);
        MockMultipartFile f = new MockMultipartFile("file", "Tài liệu buổi 3.pdf", "application/pdf", data);
        ClassroomActionService.FileResult r = svc.sendFile(List.of(1, 2, 3), f, teacher);
        assertThat(r.transferId()).matches("f-[0-9a-f]{12}");
        assertThat(r.fileName()).isEqualTo("Tài liệu buổi 3.pdf");
        assertThat(r.sizeBytes()).isEqualTo(data.length);
        assertThat(r.dispatched()).containsExactly(1);
        assertThat(r.skippedOffline()).containsExactly(2);
        assertThat(r.skippedInExam()).containsExactly(3);

        JsonNode p = s(1).last(Opcode.FILE_PUSH).json();
        assertThat(p.get("transferId").asText()).isEqualTo(r.transferId());
        assertThat(p.get("fileName").asText()).isEqualTo("Tài liệu buổi 3.pdf");
        assertThat(p.get("sizeBytes").asLong()).isEqualTo(data.length);
        assertThat(p.get("sha256").asText()).isEqualTo(java.util.HexFormat.of().formatHex(
                java.security.MessageDigest.getInstance("SHA-256").digest(data)));
        assertThat(p.at("/download/httpPort").asInt()).isEqualTo(8080);
        assertThat(p.at("/download/path").asText()).isEqualTo("/api/v1/agent/files/" + r.transferId());
        String token = p.at("/download/token").asText();
        assertThat(token).isEqualTo(ClassroomActionService.token(SECRET, r.transferId(), 1));
        verify(audit).log(eq(7), eq(1), eq("SEND_FILE"), contains("Tài liệu buổi 3.pdf"));

        // tải: đúng máy + token
        WorkspaceService.FileRef ref = svc.agentDownload(r.transferId(), 1, token);
        assertThat(Files.readAllBytes(ref.path())).isEqualTo(data);
        assertThat(ref.downloadName()).isEqualTo("Tài liệu buổi 3.pdf");
        assertThat(ref.path().startsWith(tmp.resolve("sent-files"))).isTrue();
        assertThatThrownBy(() -> svc.agentDownload(r.transferId(), 1, "0".repeat(32))).isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> svc.agentDownload(r.transferId(), 2,
                ClassroomActionService.token(SECRET, r.transferId(), 2))).isInstanceOf(ApiException.class); // không được gửi
        assertThatThrownBy(() -> svc.agentDownload("f-000000000000", 1, token)).isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> svc.agentDownload(null, 1, token)).isInstanceOf(ApiException.class);

        // báo trạng thái
        svc.onFileStatus(1, json("{\"transferId\":\"" + r.transferId() + "\",\"state\":\"SAVED\",\"detail\":null}"));
        svc.onFileStatus(2, json("{\"transferId\":\"" + r.transferId() + "\",\"state\":\"SAVED\"}")); // không trong lượt
        svc.onFileStatus(1, json("{\"transferId\":\"" + r.transferId() + "\",\"state\":\"WEIRD\"}"));
        verify(events).publish(eq("FILE_STATUS"), eq(pcs.get(1)),
                argThat(m -> "SAVED".equals(m.get("state")) && "Tài liệu buổi 3.pdf".equals(m.get("fileName"))));
        verifyNoMoreInteractions(events);
    }

    @Test
    void sendFile_noneDispatched_deletesFile() throws Exception {
        pc(2, ComputerStatus.OFFLINE);
        MockMultipartFile f = new MockMultipartFile("file", "a.txt", "text/plain", new byte[]{1, 2, 3});
        ClassroomActionService.FileResult r = svc.sendFile(List.of(2), f, teacher);
        assertThat(r.dispatched()).isEmpty();
        assertThat(tmp.resolve("sent-files").resolve(r.transferId())).doesNotExist();
        assertThatThrownBy(() -> svc.agentDownload(r.transferId(), 2, ClassroomActionService.token(SECRET, r.transferId(), 2)))
                .isInstanceOf(ApiException.class);
    }

    @Test
    void sendFile_rejectsEmptyAndForbidden() {
        pc(1, ComputerStatus.ONLINE);
        assertThatThrownBy(() -> svc.sendFile(List.of(1), new MockMultipartFile("file", "a.txt", "text/plain", new byte[0]), teacher))
                .isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> svc.sendFile(List.of(1), null, teacher)).isInstanceOf(ApiException.class);
        doThrow(ApiException.forbidden("ROOM")).when(access).requireComputers(any(), anyCollection());
        assertThatThrownBy(() -> svc.sendFile(List.of(1), new MockMultipartFile("file", "a.txt", "text/plain", new byte[]{1}), teacher))
                .isInstanceOf(ApiException.class);
        assertThat(s(1).sent).isEmpty();
    }

    // ================================================================== LOGOFF

    CommandService commandService() {
        return new CommandService(computers, mock(ComputerService.class), registry, new RoomLocks(),
                mock(ComputerStatusPublisher.class), audit, mock(PendingRequests.class), users,
                mock(ComputerRoomRepository.class), mock(WakeOnLanService.class), access, mock(LockTimers.class),
                new PowerTracker(), new MessageReceipts(), events);
    }

    @Test
    void logoff_countdown_cancellable() throws Exception {
        pc(1, ComputerStatus.ONLINE);
        pc(2, ComputerStatus.IN_EXAM);
        CommandService cmd = commandService();
        CommandResult r = cmd.dispatch(new CommandRequest(List.of(1, 2), "logoff", "Hết giờ thực hành", null, null, 30, null), admin);
        assertThat(r.dispatched()).containsExactly(1);
        assertThat(r.skippedInExam()).containsExactly(2);
        assertThat(r.executeAt()).isNotNull();
        JsonNode p = s(1).last(Opcode.LOGOFF).json();
        assertThat(p.get("delaySeconds").asInt()).isEqualTo(30);
        assertThat(p.get("message").asText()).isEqualTo("Hết giờ thực hành");
        verify(events).publish(eq("POWER_SCHEDULED"), eq(pcs.get(1)), argThat(m -> "LOGOFF".equals(m.get("action"))));

        cmd.dispatch(new CommandRequest(List.of(1), "CANCEL_POWER", null), admin);
        assertThat(s(1).last(Opcode.CANCEL_POWER)).isNotNull();
        verify(events).publish(eq("POWER_CANCELLED"), eq(pcs.get(1)), argThat(m -> "LOGOFF".equals(m.get("action"))));
    }

    /** v1.19+: giảng viên đăng xuất / hủy đăng xuất được (trong phòng mình); khởi động lại / tắt máy vẫn chỉ ADMIN. */
    @Test
    void logoff_teacherAllowed_rebootStillAdminOnly() throws Exception {
        pc(1, ComputerStatus.ONLINE);
        CommandService cmd = commandService();
        for (String c : new String[]{"REBOOT", "SHUTDOWN"}) {
            assertThatThrownBy(() -> cmd.dispatch(new CommandRequest(List.of(1), c, null), teacher))
                    .isInstanceOf(ApiException.class).hasMessageContaining("quản trị viên");
        }
        assertThat(s(1).sent).isEmpty();

        CommandResult r = cmd.dispatch(new CommandRequest(List.of(1), "LOGOFF", null), teacher);
        assertThat(r.dispatched()).containsExactly(1);
        verify(access).requireComputers(eq(teacher), anyCollection()); // vẫn kiểm phòng được phân công
        verify(audit).log(eq(7), eq(1), eq("LOGOFF"), anyString());
        cmd.dispatch(new CommandRequest(List.of(1), "CANCEL_POWER", null), teacher);
        assertThat(s(1).last(Opcode.CANCEL_POWER)).isNotNull();
        // không còn lệnh nào chờ → giảng viên không gửi CANCEL_POWER tùy ý được (ADMIN thì được, như trước)
        int sent = s(1).sent.size();
        assertThatThrownBy(() -> cmd.dispatch(new CommandRequest(List.of(1), "CANCEL_POWER", null), teacher))
                .isInstanceOf(ApiException.class).hasMessageContaining("không có lệnh");
        assertThat(s(1).sent).hasSize(sent);
        cmd.dispatch(new CommandRequest(List.of(1), "CANCEL_POWER", null), admin);
        assertThat(s(1).sent).hasSize(sent + 1);
    }

    @Test
    void logoff_teacherCannotOverrideOrCancelAdminReboot() {
        pc(1, ComputerStatus.ONLINE);
        pc(2, ComputerStatus.ONLINE);
        CommandService cmd = commandService();
        cmd.dispatch(new CommandRequest(List.of(1), "REBOOT", null), admin);
        int before = s(1).sent.size();
        assertThatThrownBy(() -> cmd.dispatch(new CommandRequest(List.of(2, 1), "LOGOFF", null), teacher))
                .isInstanceOf(ApiException.class).hasMessageContaining("khởi động lại");
        assertThatThrownBy(() -> cmd.dispatch(new CommandRequest(List.of(1), "CANCEL_POWER", null), teacher))
                .isInstanceOf(ApiException.class).hasMessageContaining("quản trị viên");
        assertThat(s(1).sent).hasSize(before);
        assertThat(s(2).sent).isEmpty(); // cả yêu cầu bị từ chối, chưa gửi máy nào
        // ADMIN vẫn hủy được
        cmd.dispatch(new CommandRequest(List.of(1), "CANCEL_POWER", null), admin);
        assertThat(s(1).last(Opcode.CANCEL_POWER)).isNotNull();
    }

    @Test
    void opcodes_registered() {
        assertThat(Opcode.LAUNCH).isEqualTo(0x003A);
        assertThat(Opcode.LAUNCH_RESULT).isEqualTo(0x003B);
        assertThat(Opcode.FILE_PUSH).isEqualTo(0x003C);
        assertThat(Opcode.FILE_STATUS).isEqualTo(0x003D);
        assertThat(Opcode.LOGOFF).isEqualTo(0x003E);
        assertThat(Opcode.name(0x003E)).isEqualTo("LOGOFF");
        assertThat(Opcode.name(0x003C)).isEqualTo("FILE_PUSH");
    }
}
