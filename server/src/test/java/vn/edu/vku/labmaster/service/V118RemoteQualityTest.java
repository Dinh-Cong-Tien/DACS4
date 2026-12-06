package vn.edu.vku.labmaster.service;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.messaging.simp.SimpMessageHeaderAccessor;
import org.springframework.messaging.simp.SimpMessageType;
import org.springframework.messaging.support.MessageBuilder;
import vn.edu.vku.labmaster.security.RoomAccessService;
import vn.edu.vku.labmaster.security.StompAuthInterceptor;
import vn.edu.vku.labmaster.security.StompDestinations;
import vn.edu.vku.labmaster.security.StompSessionUsers;
import vn.edu.vku.labmaster.service.RemoteQualityController.Mode;
import vn.edu.vku.labmaster.tcp.Json;
import vn.edu.vku.labmaster.tcp.Opcode;
import vn.edu.vku.labmaster.tcp.Packet;
import vn.edu.vku.labmaster.tcp.RecordingSession;
import vn.edu.vku.labmaster.tcp.SessionRegistry;
import vn.edu.vku.labmaster.tcp.handler.RemoteInfoHandler;
import vn.edu.vku.labmaster.websocket.ComputerStatusPublisher;
import vn.edu.vku.labmaster.websocket.RemoteInputController;

import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

/** v1.18 – opcode REMOTE_QUALITY, REMOTE_INFO.quality (danh sách trắng), STOMP /app/remote/{id}/quality (phân quyền như /input). */
class V118RemoteQualityTest {

    static JsonNode j(String s) {
        try {
            return Json.MAPPER.readTree(s);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    @Test
    void opcode_registered() {
        assertThat(Opcode.REMOTE_QUALITY).isEqualTo(0x001C);
        assertThat(Opcode.name(0x001C)).isEqualTo("REMOTE_QUALITY");
    }

    // ------------------------------------------------------------------ REMOTE_INFO.quality

    @Test
    void remoteInfoQuality_whitelisted_clamped() {
        Map<String, Object> out = RemoteInfoHandler.monitors(12, j("{\"monitors\":[],\"current\":0,\"quality\":{"
                + "\"mode\":\"AUTO\",\"level\":3,\"serverLevel\":2,\"localLevel\":3,\"width\":1024,\"height\":576,"
                + "\"maxFps\":12,\"secret\":\"x\"}}"));
        @SuppressWarnings("unchecked")
        Map<String, Object> q = (Map<String, Object>) out.get("quality");
        assertThat(q).containsExactly(Map.entry("mode", "AUTO"), Map.entry("level", 3), Map.entry("serverLevel", 2),
                Map.entry("localLevel", 3), Map.entry("width", 1024), Map.entry("height", 576), Map.entry("maxFps", 12));

        @SuppressWarnings("unchecked")
        Map<String, Object> c = (Map<String, Object>) RemoteInfoHandler.monitors(12, j("{\"monitors\":[],\"quality\":{"
                + "\"mode\":\"TURBO\",\"level\":9,\"serverLevel\":-1,\"width\":99999,\"height\":-5,\"maxFps\":0}}")).get("quality");
        assertThat(c).containsEntry("mode", "AUTO").containsEntry("level", 4).containsEntry("serverLevel", 0)
                .containsEntry("localLevel", null).containsEntry("width", 20_000).containsEntry("height", 0)
                .containsEntry("maxFps", 1);
        assertThat(RemoteInfoHandler.quality(j("{\"maxFps\":99,\"level\":0}"))).containsEntry("maxFps", 30);
    }

    @Test
    void remoteInfoQuality_invalidOrMissing_fieldOmitted() {
        assertThat(RemoteInfoHandler.monitors(12, j("{\"monitors\":[],\"current\":0}"))).doesNotContainKey("quality");
        assertThat(RemoteInfoHandler.monitors(12, j("{\"monitors\":[],\"quality\":\"x\"}"))).doesNotContainKey("quality");
        assertThat(RemoteInfoHandler.monitors(12, j("{\"monitors\":[],\"quality\":{\"level\":\"2\"}}"))).doesNotContainKey("quality");
        assertThat(RemoteInfoHandler.monitors(12, j("{\"monitors\":[],\"quality\":{\"mode\":\"LOW\"}}"))).doesNotContainKey("quality");
        assertThat(RemoteInfoHandler.monitors(12, j("{\"monitors\":[],\"quality\":{\"level\":1.5}}"))).doesNotContainKey("quality");
    }

    @Test
    void remoteInfoHandler_forwardsQuality_andRemembersAgentLevelForQualityEvents() throws Exception {
        SessionRegistry registry = new SessionRegistry();
        RecordingSession pc = new RecordingSession(12, "AA:BB:CC:DD:EE:12", 1, "LAB01-PC12");
        registry.register(pc);
        RemoteSessionManager remote = new RemoteSessionManager(registry);
        remote.addViewer("c1", 12, pc, 2);
        ComputerStatusPublisher publisher = mock(ComputerStatusPublisher.class);
        RemoteQualityController quality = new RemoteQualityController(new RemoteFrameFlow(), publisher);
        RemoteInfoHandler h = new RemoteInfoHandler(remote, publisher);
        h.setV118(quality);
        String info = "{\"monitors\":[{\"index\":0,\"width\":1920,\"height\":1080,\"primary\":true}],\"current\":0,"
                + "\"quality\":{\"mode\":\"AUTO\",\"level\":3,\"serverLevel\":2,\"localLevel\":3,\"width\":1024,\"height\":576,\"maxFps\":12}}";
        h.handle(pc, new Packet(Opcode.REMOTE_INFO, info.getBytes(StandardCharsets.UTF_8)));
        quality.onStartRemote(pc);
        @SuppressWarnings("unchecked")
        ArgumentCaptor<Map<String, Object>> ev = ArgumentCaptor.forClass(Map.class);
        verify(publisher, times(2)).send(eq("/topic/remote/12/info"), eq(1), ev.capture());
        List<Map<String, Object>> all = ev.getAllValues();
        assertThat(all.get(0)).containsEntry("type", "MONITORS").containsKey("quality");
        assertThat(all.get(1)).containsEntry("type", "QUALITY").containsEntry("agentLevel", 3)
                .containsEntry("width", 1024).containsEntry("height", 576);
    }

    // ------------------------------------------------------------------ /app/remote/{id}/quality

    private static SimpMessageHeaderAccessor headers(String sessionId, String clientId) {
        SimpMessageHeaderAccessor h = SimpMessageHeaderAccessor.create(SimpMessageType.MESSAGE);
        h.setSessionId(sessionId);
        Map<String, Object> attrs = new HashMap<>();
        attrs.put(StompAuthInterceptor.CLIENT_ID_ATTR, clientId);
        h.setSessionAttributes(attrs);
        return h;
    }

    private static org.springframework.messaging.Message<byte[]> msg(String json) {
        return MessageBuilder.withPayload(json.getBytes(StandardCharsets.UTF_8)).build();
    }

    @Test
    void qualityDestination_whitelisted() {
        assertThat(StompDestinations.parseSend("/app/remote/12/quality")).isEqualTo(12);
        assertThat(StompDestinations.parseSend("/app/remote/12/qualityx")).isNull();
    }

    @Test
    void parseQualityMode_onlyKnownModes() {
        assertThat(RemoteInputController.parseQualityMode(Json.bytes(Map.of("mode", "BALANCED")))).isEqualTo(Mode.BALANCED);
        assertThat(RemoteInputController.parseQualityMode(Json.bytes(Map.of("mode", "auto")))).isNull();
        assertThat(RemoteInputController.parseQualityMode(Json.bytes(Map.of("mode", 1)))).isNull();
        assertThat(RemoteInputController.parseQualityMode(Json.bytes(Map.of()))).isNull();
        assertThat(RemoteInputController.parseQualityMode("nope".getBytes(StandardCharsets.UTF_8))).isNull();
    }

    @Test
    void qualityControl_sameOwnershipCheckAsInput() {
        SessionRegistry registry = new SessionRegistry();
        RecordingSession pc = new RecordingSession(12, "AA:BB:CC:DD:EE:12", 1, "LAB01-PC12");
        registry.register(pc);
        RemoteSessionManager remote = new RemoteSessionManager(registry);
        RoomAccessService access = mock(RoomAccessService.class);
        when(access.canAccessRoom(2, 1)).thenReturn(true);
        when(access.canAccessRoom(3, 1)).thenReturn(true);
        StompSessionUsers users = new StompSessionUsers();
        users.put("ws-owner", 2);
        users.put("ws-other", 3);
        users.put("ws-outsider", 4); // không được phân công phòng 1
        ComputerStatusPublisher publisher = mock(ComputerStatusPublisher.class);
        RemoteQualityController quality = new RemoteQualityController(new RemoteFrameFlow(), publisher);
        RemoteInputController ctl = new RemoteInputController(registry, remote, access, users);
        ctl.setV118(quality);
        remote.addViewer("c1", 12, pc, 2);
        pc.sent.clear();

        ctl.quality(12, msg("{\"mode\":\"LOW\"}"), headers("ws-other", "c2"));     // không mở phiên remote
        ctl.quality(12, msg("{\"mode\":\"LOW\"}"), headers("ws-outsider", "c1"));  // không có quyền phòng
        ctl.quality(12, msg("{\"mode\":\"TURBO\"}"), headers("ws-owner", "c1"));   // mode sai
        assertThat(pc.sent).isEmpty();
        assertThat(quality.mode(12)).isEqualTo(Mode.AUTO);
        verifyNoInteractions(publisher);

        ctl.quality(12, msg("{\"mode\":\"LOW\"}"), headers("ws-owner", "c1"));
        assertThat(pc.last(Opcode.REMOTE_QUALITY).json().get("mode").asText()).isEqualTo("LOW");
        assertThat(pc.last(Opcode.REMOTE_QUALITY).json().get("level").asInt()).isEqualTo(4);
        assertThat(quality.mode(12)).isEqualTo(Mode.LOW);
        @SuppressWarnings("unchecked")
        ArgumentCaptor<Map<String, Object>> ev = ArgumentCaptor.forClass(Map.class);
        verify(publisher).send(eq("/topic/remote/12/info"), eq(1), ev.capture());
        assertThat(ev.getValue()).containsEntry("type", "QUALITY").containsEntry("mode", "LOW").containsEntry("level", 4);
    }
}
