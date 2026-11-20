package vn.edu.vku.labmaster.service;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;
import vn.edu.vku.labmaster.dto.ApiException;
import vn.edu.vku.labmaster.dto.AppPolicyDtos.PolicyRequest;
import vn.edu.vku.labmaster.entity.*;
import vn.edu.vku.labmaster.repository.*;
import vn.edu.vku.labmaster.tcp.Json;
import vn.edu.vku.labmaster.tcp.Opcode;
import vn.edu.vku.labmaster.tcp.RecordingSession;
import vn.edu.vku.labmaster.tcp.SessionRegistry;
import vn.edu.vku.labmaster.websocket.ComputerStatusPublisher;

import java.util.*;
import java.util.concurrent.atomic.AtomicLong;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/** v1.6 F5 – chuẩn hóa danh sách, gửi APP_POLICY (đổi chính sách / kết nối lại / đổi phòng), APP_BLOCKED + rate limit. */
class AppPolicyTest {

    // ------------------------------------------------------------------ chuẩn hóa

    @Test
    void normalize_trimLowercaseExeDedupePath() {
        assertThat(AppPolicyService.normalizeProcesses(List.of(" Zalo ", "zalo.exe", "C:\\Games\\Steam.EXE", "notepad++", "", "  ",
                "League Client.exe"))).containsExactly("zalo.exe", "steam.exe", "notepad++.exe", "league client.exe");
        assertThat(AppPolicyService.normalizeProcesses(null)).isEmpty();
    }

    @Test
    void normalize_rejectsInvalidAndTooMany() {
        assertThatThrownBy(() -> AppPolicyService.normalizeProcesses(List.of("ok.exe", "bad*name", "a".repeat(61))))
                .isInstanceOf(ApiException.class).hasMessageContaining("bad*name");
        List<String> many = IntStream.range(0, 201).mapToObj(i -> "app" + i).toList();
        assertThatThrownBy(() -> AppPolicyService.normalizeProcesses(many)).hasMessageContaining("200");
        assertThat(AppPolicyService.normalizeProcesses(IntStream.range(0, 200).mapToObj(i -> "app" + i).toList())).hasSize(200);
    }

    @Test
    void normalize_modeRules() {
        assertThatThrownBy(() -> AppPolicyService.normalize(new PolicyRequest("WHITELIST", List.of(), null)))
                .hasMessageContaining("ít nhất 1");
        assertThatThrownBy(() -> AppPolicyService.normalize(new PolicyRequest("BLOCK", List.of("a"), null)))
                .hasMessageContaining("mode");
        assertThatThrownBy(() -> AppPolicyService.normalize(new PolicyRequest("BLACKLIST", List.of("a"), "x".repeat(201))))
                .hasMessageContaining("200");
        var n = AppPolicyService.normalize(new PolicyRequest("blacklist", List.of("Discord"), "  "));
        assertThat(n.mode()).isEqualTo(AppPolicyMode.BLACKLIST);
        assertThat(n.message()).isNull();
        // OFF được phép với danh sách rỗng
        assertThat(AppPolicyService.normalize(new PolicyRequest("OFF", null, null)).processes()).isEmpty();
    }

    @Test
    void focusParams_requireOnMode() throws Exception {
        JsonNode ok = Json.MAPPER.readTree("{\"mode\":\"WHITELIST\",\"processes\":[\"Code\",\"chrome.exe\"],\"message\":\"Tập trung\"}");
        var n = AppPolicyService.normalizeFocusParams(ok);
        assertThat(n.processes()).containsExactly("code.exe", "chrome.exe");
        assertThatThrownBy(() -> AppPolicyService.normalizeFocusParams(Json.MAPPER.readTree("{\"mode\":\"OFF\"}")))
                .hasMessageContaining("BLACKLIST");
        assertThatThrownBy(() -> AppPolicyService.normalizeFocusParams(null)).isInstanceOf(ApiException.class);
    }

    @Test
    void payload_offHasEmptyList() {
        assertThat(AppPolicyService.payload(AppPolicyMode.OFF, List.of("a.exe"), "m"))
                .containsEntry("mode", "OFF").containsEntry("processes", List.of()).containsEntry("message", null);
    }

    // ------------------------------------------------------------------ service

    AppPolicyRepository policies = mock(AppPolicyRepository.class);
    AppBlockEventRepository blocks = mock(AppBlockEventRepository.class);
    SessionRegistry registry = new SessionRegistry();
    ComputerStatusPublisher publisher = mock(ComputerStatusPublisher.class);
    AuditService audit = mock(AuditService.class);
    AtomicLong clock = new AtomicLong(1_000_000);
    AppPolicyService svc = new AppPolicyService(policies, blocks, mock(ComputerRepository.class), mock(UserRepository.class),
            registry, new RoomLocks(), publisher, audit, new PerKeyRateLimiter(30, 60_000, clock::get));
    Map<Integer, AppPolicy> stored = new HashMap<>();

    RecordingSession pc1 = new RecordingSession(1, "00:00:00:00:00:01", 1, "PC01");
    RecordingSession pc2 = new RecordingSession(2, "00:00:00:00:00:02", 1, "PC02");
    RecordingSession other = new RecordingSession(9, "00:00:00:00:00:09", 2, "PC09");

    @BeforeEach
    void setUp() {
        when(policies.findById(anyInt())).thenAnswer(i -> Optional.ofNullable(stored.get((Integer) i.getArgument(0))));
        when(policies.existsById(anyInt())).thenAnswer(i -> stored.containsKey((Integer) i.getArgument(0)));
        when(policies.save(any())).thenAnswer(i -> {
            AppPolicy p = i.getArgument(0);
            stored.put(p.getRoomId(), p);
            return p;
        });
        when(blocks.save(any())).thenAnswer(i -> {
            AppBlockEvent e = i.getArgument(0);
            ReflectionTestUtils.setField(e, "id", 100L);
            return e;
        });
        registry.register(pc1);
        registry.register(pc2);
        registry.register(other);
    }

    @Test
    void update_sendsToOnlineRoomComputers_auditsAndPublishes() {
        var dto = svc.update(1, new PolicyRequest("BLACKLIST", List.of("Zalo", "discord.exe"), "Không chat"), 7, null);
        assertThat(dto.processes()).containsExactly("zalo.exe", "discord.exe");
        JsonNode sent = pc1.last(Opcode.APP_POLICY).json();
        assertThat(sent.path("mode").asText()).isEqualTo("BLACKLIST");
        assertThat(sent.path("processes")).hasSize(2);
        assertThat(sent.path("message").asText()).isEqualTo("Không chat");
        assertThat(pc2.last(Opcode.APP_POLICY)).isNotNull();
        assertThat(other.last(Opcode.APP_POLICY)).isNull();
        verify(audit).log(7, null, "APP_POLICY", "roomId=1, mode=BLACKLIST, n=2");
        verify(publisher).send(eq("/topic/rooms/1/app-policy"), eq(1), any());
    }

    @Test
    void turnOff_keepsListForNextTime() {
        svc.update(1, new PolicyRequest("WHITELIST", List.of("code"), null), 7, null);
        svc.turnOff(1, 7, "schedule=#3");
        assertThat(pc1.last(Opcode.APP_POLICY).json().path("mode").asText()).isEqualTo("OFF");
        assertThat(pc1.last(Opcode.APP_POLICY).json().path("processes")).isEmpty();
        assertThat(svc.get(1).processes()).containsExactly("code.exe");
        verify(audit).log(7, null, "APP_POLICY", "roomId=1, mode=OFF, n=1, schedule=#3");
    }

    @Test
    void get_unconfigured_isOff() {
        var dto = svc.get(5);
        assertThat(dto.mode()).isEqualTo("OFF");
        assertThat(dto.processes()).isEmpty();
        assertThat(dto.message()).isNull();
    }

    @Test
    void restore_resendsConfiguredPolicy_moveToUnconfiguredRoomSendsOff() {
        svc.update(1, new PolicyRequest("BLACKLIST", List.of("steam"), null), 7, null);
        RecordingSession back = new RecordingSession(1, "00:00:00:00:00:01", 1, "PC01");
        svc.sendOnRestore(back, 1);
        assertThat(back.last(Opcode.APP_POLICY).json().path("processes").get(0).asText()).isEqualTo("steam.exe");
        // phòng 2 chưa từng cấu hình: restore không gửi, đổi phòng gửi OFF
        RecordingSession moved = new RecordingSession(1, "00:00:00:00:00:01", 2, "PC01");
        svc.sendOnRestore(moved, 2);
        assertThat(moved.last(Opcode.APP_POLICY)).isNull();
        svc.sendOffIfUnconfigured(moved, 2);
        assertThat(moved.last(Opcode.APP_POLICY).json().path("mode").asText()).isEqualTo("OFF");
        // phòng 1 có cấu hình → sendOffIfUnconfigured không gửi gì thêm (StateRestorer đã gửi)
        int n = back.sent.size();
        svc.sendOffIfUnconfigured(back, 1);
        assertThat(back.sent).hasSize(n);
    }

    @Test
    void appBlocked_validated_rateLimited30PerMinute() throws Exception {
        JsonNode ev = Json.MAPPER.readTree("{\"processName\":\"Zalo.exe\",\"windowTitle\":\"Zalo\",\"action\":\"KILLED\",\"error\":null,"
                + "\"timestamp\":\"2026-11-20T08:15:30\"}");
        var dto = svc.onBlocked(pc1, ev);
        assertThat(dto.processName()).isEqualTo("zalo.exe");
        assertThat(dto.computerName()).isEqualTo("PC01");
        assertThat(dto.roomId()).isEqualTo(1);
        verify(publisher).send(eq("/topic/app-blocks"), eq(1), any());

        for (int i = 1; i < 30; i++) assertThat(svc.onBlocked(pc1, ev)).isNotNull();
        assertThat(svc.onBlocked(pc1, ev)).as("gói thứ 31 trong 1 phút").isNull();
        assertThat(svc.onBlocked(pc2, ev)).as("máy khác có hạn mức riêng").isNotNull();
        clock.addAndGet(60_000);
        assertThat(svc.onBlocked(pc1, ev)).isNotNull();
        verify(blocks, times(32)).save(any());

        assertThat(svc.onBlocked(pc2, Json.MAPPER.readTree("{\"processName\":\"../x\",\"action\":\"KILLED\"}"))).isNull();
        assertThat(svc.onBlocked(pc2, Json.MAPPER.readTree("{\"processName\":\"a.exe\",\"action\":\"DELETED\"}"))).isNull();
        var failed = svc.onBlocked(pc2, Json.MAPPER.readTree("{\"processName\":\"a.exe\",\"action\":\"FAILED\",\"error\":\"" + "e".repeat(300)
                + "\",\"windowTitle\":\"\"}"));
        assertThat(failed.error()).hasSize(200);
        assertThat(failed.windowTitle()).isNull();
    }

    // ------------------------------------------------------------------ StateRestorer (kết nối lại)

    @Test
    void stateRestorer_sendsPolicy_showcaseLabel_andRecordsAttendance() {
        svc.update(1, new PolicyRequest("BLACKLIST", List.of("steam"), null), 7, null);
        ComputerRepository computers = mock(ComputerRepository.class);
        Computer c = new Computer();
        ReflectionTestUtils.setField(c, "id", 2);
        c.setRoomId(1);
        c.setComputerName("PC02");
        when(computers.findById(2)).thenReturn(Optional.of(c));
        ExamService exams = mock(ExamService.class);
        when(exams.runningExam(1)).thenReturn(Optional.empty());
        ShowcaseState showcase = new ShowcaseState();
        showcase.set(2);
        ClassSessionService sessions = mock(ClassSessionService.class);
        StateRestorer restorer = new StateRestorer(computers, exams, mock(BroadcastService.class), new RemoteSessionManager(registry),
                publisher, mock(ThumbnailService.class), showcase, svc, sessions);
        RecordingSession back = new RecordingSession(2, "00:00:00:00:00:02", 1, "PC02");
        restorer.restore(back);
        assertThat(back.last(Opcode.APP_POLICY).json().path("mode").asText()).isEqualTo("BLACKLIST");
        assertThat(back.last(Opcode.START_REMOTE).json().path("showcase").asBoolean()).isTrue();
        verify(sessions).onComputerOnline(c);
    }
}
