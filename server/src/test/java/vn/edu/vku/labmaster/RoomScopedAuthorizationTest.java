package vn.edu.vku.labmaster;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.condition.EnabledIf;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.http.*;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.messaging.simp.stomp.*;
import org.springframework.web.socket.WebSocketHttpHeaders;
import org.springframework.web.socket.client.standard.StandardWebSocketClient;
import org.springframework.web.socket.messaging.WebSocketStompClient;
import vn.edu.vku.labmaster.entity.Computer;
import vn.edu.vku.labmaster.entity.ComputerStatus;
import vn.edu.vku.labmaster.repository.ComputerRepository;
import vn.edu.vku.labmaster.service.RemoteSessionManager;
import vn.edu.vku.labmaster.service.ThumbnailService;
import vn.edu.vku.labmaster.tcp.Opcode;
import vn.edu.vku.labmaster.tcp.RecordingSession;
import vn.edu.vku.labmaster.tcp.SessionRegistry;
import vn.edu.vku.labmaster.websocket.ComputerStatusPublisher;

import java.lang.reflect.Type;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.concurrent.*;
import java.util.function.BooleanSupplier;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * v1.5 – TC22 Phân quyền theo phòng (docs/08). Giáo viên A phụ trách phòng R1, giáo viên B phụ trách phòng R2.
 * Chạy với PostgreSQL thật + STOMP client thật (WebSocket) trên cổng ngẫu nhiên; tự dọn mọi dữ liệu đã tạo.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {"labmaster.tcp.port=0", "labmaster.discovery-port=0", "spring.jpa.hibernate.ddl-auto=validate"})
@EnabledIf("vn.edu.vku.labmaster.DatabaseIntegrationTest#databaseAvailable")
@TestMethodOrder(MethodOrderer.OrderAnnotation.class)
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class RoomScopedAuthorizationTest {

    static final String PFX = "zzv15" + Long.toString(System.nanoTime() % 1_000_000_000L, 36);
    static final ObjectMapper M = new ObjectMapper();

    @Autowired TestRestTemplate http;
    @Autowired JdbcTemplate jdbc;
    @Autowired SessionRegistry registry;
    @Autowired ComputerRepository computers;
    @Autowired ComputerStatusPublisher publisher;
    @Autowired RemoteSessionManager remote;
    @Autowired ThumbnailService thumbnails;
    @LocalServerPort int port;

    String adminToken, tokenA, tokenB;
    int userA, userB, r1, r2, c1, c2, exam1;
    long alert1;
    long auditStart;
    RecordingSession s1, s2;
    final List<StompSession> stompSessions = new ArrayList<>();

    // ------------------------------------------------------------------ setup / cleanup

    @BeforeAll
    void setUp() throws Exception {
        http.getRestTemplate().setRequestFactory(new JdkClientHttpRequestFactory());
        auditStart = jdbc.queryForObject("select coalesce(max(id),0) from audit_logs", Long.class);
        adminToken = login("admin");
        r1 = (int) call(adminToken, HttpMethod.POST, "/api/v1/rooms", Map.of("roomName", PFX + "-R1")).body.path("id").asInt();
        r2 = (int) call(adminToken, HttpMethod.POST, "/api/v1/rooms", Map.of("roomName", PFX + "-R2")).body.path("id").asInt();
        userA = call(adminToken, HttpMethod.POST, "/api/v1/users", user(PFX + "a")).body.path("id").asInt();
        userB = call(adminToken, HttpMethod.POST, "/api/v1/users", user(PFX + "b")).body.path("id").asInt();
        c1 = insertComputer(r1, "1");
        c2 = insertComputer(r2, "2");
        alert1 = jdbc.queryForObject("insert into resource_alerts(computer_id, metric, threshold_percent, peak_percent, status, resolved_at) "
                + "values (?, 'CPU', 90, 97, 'RESOLVED', now()) returning id", Long.class, c1);
        assertThat(call(adminToken, HttpMethod.PUT, "/api/v1/users/" + userA + "/rooms", Map.of("roomIds", List.of(r1))).status).isEqualTo(200);
        assertThat(call(adminToken, HttpMethod.PUT, "/api/v1/users/" + userB + "/rooms", Map.of("roomIds", List.of(r2, r2))).status).isEqualTo(200);
        tokenA = login(PFX + "a");
        tokenB = login(PFX + "b");
        exam1 = call(tokenA, HttpMethod.POST, "/api/v1/exams", Map.of("roomId", r1, "title", PFX, "durationMinutes", 10,
                "examData", Map.of("questions", List.of(Map.of("id", 1, "question", "1+1?", "options", List.of("A. 1", "B. 2"), "correctAnswer", "B")))))
                .body.path("id").asInt();
        assertThat(exam1).isPositive();
        s1 = online(c1, r1);
        s2 = online(c2, r2);
    }

    @AfterAll
    void cleanUp() {
        stompSessions.forEach(s -> { try { s.disconnect(); } catch (Exception ignored) { } });
        if (s1 != null) { remote.removeClient("A-web"); registry.unregister(s1); }
        if (s2 != null) registry.unregister(s2);
        thumbnails.removeClient("A-web");
        List<Integer> uids = List.of(userA, userB);
        jdbc.update("delete from exams where room_id in (?, ?)", r1, r2);
        jdbc.update("delete from audit_logs where id > ? and (user_id in (?, ?) or target_computer_id in (?, ?) or details like ?)",
                auditStart, userA, userB, c1, c2, "%" + PFX + "%");
        jdbc.update("delete from resource_alerts where computer_id in (?, ?)", c1, c2);
        jdbc.update("delete from computers where id in (?, ?)", c1, c2);
        for (int u : uids) jdbc.update("delete from users where id = ?", u);
        jdbc.update("delete from computer_rooms where id in (?, ?)", r1, r2);
        // audit của admin về các thao tác dựng dữ liệu (ASSIGN_ROOMS/CREATE_*/LOGIN trong lúc chạy test này)
        jdbc.update("delete from audit_logs where id > ? and user_id = (select id from users where username='admin') "
                + "and action in ('LOGIN','ASSIGN_ROOMS','CREATE_USER','CREATE_ROOM','DELETE_USER','DELETE_ROOM','UPDATE_USER')"
                + " and (details is null or details like ?)", auditStart, "%" + PFX + "%");
    }

    // ------------------------------------------------------------------ REST

    @Test
    @Order(1)
    void teacherB_gets403_onEveryRoom1Endpoint() {
        String[][] calls = {
                {"GET", "/api/v1/rooms/" + r1 + "/computers"},
                {"GET", "/api/v1/rooms/" + r1 + "/thumbnails"},
                {"POST", "/api/v1/rooms/" + r1 + "/thumbnails/start"},
                {"POST", "/api/v1/rooms/" + r1 + "/thumbnails/stop"},
                {"POST", "/api/v1/rooms/" + r1 + "/broadcast/start"},
                {"GET", "/api/v1/computers/" + c1},
                {"GET", "/api/v1/computers/" + c1 + "/metrics"},
                {"GET", "/api/v1/computers/" + c1 + "/processes"},
                {"POST", "/api/v1/computers/" + c1 + "/remote/start"},
                {"POST", "/api/v1/computers/" + c1 + "/remote/stop"},
                {"GET", "/api/v1/exams/" + exam1},
                {"POST", "/api/v1/exams/" + exam1 + "/start"},
                {"POST", "/api/v1/exams/" + exam1 + "/end"},
                {"GET", "/api/v1/exams/" + exam1 + "/results"},
                {"GET", "/api/v1/alerts?computerId=" + c1},
                {"POST", "/api/v1/alerts/" + alert1 + "/ack"},
        };
        for (String[] c : calls) {
            Res r = call(tokenB, HttpMethod.valueOf(c[0]), c[1], null);
            assertThat(r.status).as(c[0] + " " + c[1]).isEqualTo(403);
            assertThat(r.body.path("error").asText()).as(c[1]).isEqualTo("ROOM_FORBIDDEN");
            assertThat(r.body.path("message").asText()).isEqualTo("Bạn không được phân công phòng máy này");
            assertThat(r.body.has("timestamp") && r.body.has("path")).isTrue();
        }
        // POST /exams vào phòng không được phân công
        Res ex = call(tokenB, HttpMethod.POST, "/api/v1/exams", Map.of("roomId", r1, "title", "x", "durationMinutes", 10,
                "examData", Map.of("questions", List.of())));
        assertThat(ex.status).isEqualTo(403);
        // DELETE process: TEACHER → 403 (đã là ADMIN-only)
        assertThat(call(tokenB, HttpMethod.DELETE, "/api/v1/computers/" + c1 + "/processes/1", null).status).isEqualTo(403);
        // Máy không tồn tại vẫn 404
        assertThat(call(tokenB, HttpMethod.GET, "/api/v1/computers/999999999", null).status).isEqualTo(404);
        assertThat(call(tokenB, HttpMethod.GET, "/api/v1/rooms/999999999/computers", null).status).isEqualTo(404);
        // Chủ phòng (A) dùng bình thường
        assertThat(call(tokenA, HttpMethod.GET, "/api/v1/rooms/" + r1 + "/computers", null).status).isEqualTo(200);
        assertThat(call(tokenA, HttpMethod.GET, "/api/v1/computers/" + c1, null).status).isEqualTo(200);
        assertThat(call(tokenA, HttpMethod.GET, "/api/v1/exams/" + exam1, null).status).isEqualTo(200);
        assertThat(call(tokenB, HttpMethod.GET, "/api/v1/computers/" + c2, null).status).isEqualTo(200);
        // Audit ROOM_ACCESS_DENIED: tối đa 1 dòng / user / phút dù bị từ chối ~18 lần
        Integer denied = jdbc.queryForObject("select count(*) from audit_logs where id > ? and user_id = ? and action = 'ROOM_ACCESS_DENIED'",
                Integer.class, auditStart, userB);
        assertThat(denied).isEqualTo(1);
    }

    @Test
    @Order(2)
    void lists_areFiltered_andMeShowsRooms() {
        JsonNode roomsB = call(tokenB, HttpMethod.GET, "/api/v1/rooms", null).body;
        assertThat(ids(roomsB)).containsExactly(r2);
        assertThat(roomsB.get(0).has("teacherUsernames")).isFalse();
        JsonNode roomsAdmin = call(adminToken, HttpMethod.GET, "/api/v1/rooms", null).body;
        assertThat(ids(roomsAdmin)).contains(r1, r2);
        for (JsonNode r : roomsAdmin) {
            if (r.path("id").asInt() == r1) assertThat(r.path("teacherUsernames").toString()).contains(PFX + "a").doesNotContain(PFX + "b");
        }
        assertThat(ids(call(tokenB, HttpMethod.GET, "/api/v1/exams", null).body)).doesNotContain(exam1);
        assertThat(call(tokenB, HttpMethod.GET, "/api/v1/exams?roomId=" + r1, null).body).isEmpty();
        assertThat(ids(call(tokenA, HttpMethod.GET, "/api/v1/exams", null).body)).contains(exam1);
        assertThat(alertIds(call(tokenB, HttpMethod.GET, "/api/v1/alerts?limit=500", null).body)).doesNotContain(alert1);
        assertThat(alertIds(call(tokenA, HttpMethod.GET, "/api/v1/alerts?limit=500", null).body)).contains(alert1);
        assertThat(alertIds(call(adminToken, HttpMethod.GET, "/api/v1/alerts?limit=500", null).body)).contains(alert1);

        JsonNode meB = call(tokenB, HttpMethod.GET, "/api/v1/auth/me", null).body;
        assertThat(ids2(meB.path("roomIds"))).containsExactly(r2);
        assertThat(meB.path("allRooms").asBoolean()).isFalse();
        JsonNode meAdmin = call(adminToken, HttpMethod.GET, "/api/v1/auth/me", null).body;
        assertThat(meAdmin.path("allRooms").asBoolean()).isTrue();
        assertThat(ids2(meAdmin.path("roomIds"))).contains(r1, r2);

        // Admin endpoints phân công
        JsonNode got = call(adminToken, HttpMethod.GET, "/api/v1/users/" + userB + "/rooms", null).body;
        assertThat(ids2(got.path("roomIds"))).containsExactly(r2); // trùng lặp đã bỏ
        assertThat(call(adminToken, HttpMethod.PUT, "/api/v1/users/" + userB + "/rooms", Map.of("roomIds", List.of(r2, 999999999))).status).isEqualTo(400);
        assertThat(call(tokenB, HttpMethod.PUT, "/api/v1/users/" + userB + "/rooms", Map.of("roomIds", List.of(r1))).status).isEqualTo(403);
        assertThat(call(tokenB, HttpMethod.GET, "/api/v1/users/" + userB + "/rooms", null).status).isEqualTo(403);
        JsonNode usersList = call(adminToken, HttpMethod.GET, "/api/v1/users", null).body;
        for (JsonNode u : usersList) if (u.path("id").asInt() == userA) assertThat(ids2(u.path("roomIds"))).containsExactly(r1);
        Integer assignAudit = jdbc.queryForObject("select count(*) from audit_logs where id > ? and action='ASSIGN_ROOMS' and details = ?",
                Integer.class, auditStart, "user=" + PFX + "b rooms=[" + r2 + "]");
        assertThat(assignAudit).isEqualTo(1);
    }

    @Test
    @Order(3)
    void mixedTargetCommand_403_andNothingDispatched() {
        int before1 = s1.sent.size(), before2 = s2.sent.size();
        for (String cmd : List.of("LOCK_SCREEN", "SEND_MESSAGE", "WAKE_ON_LAN", "UNLOCK_SCREEN")) {
            Res r = call(tokenB, HttpMethod.POST, "/api/v1/computers/commands",
                    Map.of("targetComputerIds", List.of(c2, c1), "command", cmd, "message", "hello"));
            assertThat(r.status).as(cmd).isEqualTo(403);
            assertThat(r.body.path("error").asText()).isEqualTo("ROOM_FORBIDDEN");
        }
        assertThat(s1.sent.size()).isEqualTo(before1);
        assertThat(s2.sent.size()).isEqualTo(before2); // KHÔNG gửi một phần cho máy B được phép
        assertThat(jdbc.queryForObject("select lock_requested from computers where id = ?", Boolean.class, c2)).isFalse();
        assertThat(jdbc.queryForObject("select count(*) from audit_logs where id > ? and target_computer_id in (?, ?) "
                + "and action in ('LOCK_SCREEN','SEND_MESSAGE','WAKE_ON_LAN','UNLOCK_SCREEN')", Integer.class, auditStart, c1, c2)).isZero();
        // Lệnh chỉ cho máy của mình → được gửi
        Res ok = call(tokenB, HttpMethod.POST, "/api/v1/computers/commands",
                Map.of("targetComputerIds", List.of(c2), "command", "SEND_MESSAGE", "message", "hello"));
        assertThat(ok.status).isEqualTo(200);
        assertThat(s2.last(Opcode.SHOW_MESSAGE)).isNotNull();
    }

    @Test
    @Order(4)
    void broadcastStop_requiresAccessToActiveBroadcastRoom() {
        assertThat(call(tokenA, HttpMethod.POST, "/api/v1/rooms/" + r1 + "/broadcast/start", null, "A-web").status).isEqualTo(200);
        try {
            Res stopB = call(tokenB, HttpMethod.POST, "/api/v1/rooms/" + r2 + "/broadcast/stop?force=true", null, "B-web");
            assertThat(stopB.status).isEqualTo(403);
            assertThat(stopB.body.path("error").asText()).isEqualTo("ROOM_FORBIDDEN");
        } finally {
            assertThat(call(tokenA, HttpMethod.POST, "/api/v1/rooms/" + r1 + "/broadcast/stop", null, "A-web").status).isEqualTo(204);
        }
        // Không có buổi phát → hành vi cũ (204)
        assertThat(call(tokenB, HttpMethod.POST, "/api/v1/rooms/" + r2 + "/broadcast/stop", null, "B-web").status).isEqualTo(204);
    }

    // ------------------------------------------------------------------ STOMP

    @Test
    @Order(5)
    void stompSubscribe_toOtherRoomTopics_isRejected() throws Exception {
        for (String dest : List.of("/topic/rooms/" + r1 + "/thumbnails", "/topic/remote/" + c1, "/topic/exams/" + exam1 + "/alerts",
                "/topic/**", "/topic/rooms/*/thumbnails", "/topic/remote/abc", "/topic/unknown")) {
            Client b = connect(tokenB, "B-rej-" + Math.abs(dest.hashCode()));
            b.session.subscribe(dest, b);
            waitUntil(() -> !b.session.isConnected() || b.error != null, 5000);
            assertThat(b.error).as(dest).isNotNull();
            assertThat(b.error).as(dest).contains("FORBIDDEN");
            // Admin App tự đăng xuất nếu ERROR chứa các từ này → frame từ chối phòng KHÔNG được chứa
            for (String w : List.of("jwt", "token", "expired", "unauthorized", "đăng nhập")) {
                assertThat(b.error.toLowerCase(Locale.ROOT)).as(dest).doesNotContain(w);
            }
        }
        // Phòng của mình → được (session vẫn sống)
        Client ok = connect(tokenB, "B-ok");
        ok.session.subscribe("/topic/rooms/" + r2 + "/thumbnails", ok);
        ok.session.subscribe("/topic/remote/" + c2, ok);
        Thread.sleep(500);
        assertThat(ok.session.isConnected()).isTrue();
        assertThat(ok.error).isNull();
        // SEND thẳng vào /topic → bị từ chối (không cho giả mạo sự kiện / tự đặt header phòng)
        Client spoof = connect(tokenB, "B-spoof");
        StompHeaders sh = new StompHeaders();
        sh.setDestination("/topic/computers/status");
        sh.add("lm-room-id", String.valueOf(r1));
        spoof.session.send(sh, "{}".getBytes());
        waitUntil(() -> spoof.error != null, 5000);
        assertThat(spoof.error).contains("FORBIDDEN");
    }

    @Test
    @Order(6)
    void globalTopics_deliverOnlyAssignedRooms_andRevocationIsImmediate() throws Exception {
        Client a = connect(tokenA, "A-web");
        Client b = connect(tokenB, "B-web");
        Client adm = connect(adminToken, "ADM-web");
        for (Client c : List.of(a, b, adm)) {
            for (String t : List.of("/topic/computers/status", "/topic/computers/metrics", "/topic/alerts")) c.session.subscribe(t, c);
        }
        // Chờ subscription có hiệu lực: phát mốc cho từng phòng tới khi người được phép nhận được
        primeUntilReceived(a, r1);
        primeUntilReceived(b, r2);
        a.frames.clear(); b.frames.clear(); adm.frames.clear();

        Computer pc1 = computers.findById(c1).orElseThrow();
        String n1 = "room1-" + UUID.randomUUID();
        publisher.publishStatus(pc1, ComputerStatus.ONLINE);
        publisher.send("/topic/computers/metrics", r1, Map.of("computerId", c1, "nonce", n1));
        publisher.send("/topic/alerts", r1, Map.of("event", "OPENED", "nonce", n1));
        publisher.send("/topic/alerts", null, Map.of("event", "UNTAGGED", "nonce", n1)); // thiếu nhãn → chỉ admin
        String marker = mark(b, r2);
        waitUntil(() -> a.count(n1) >= 2 && adm.count(n1) >= 3, 5000);
        Thread.sleep(300);
        assertThat(b.payloads()).as("B không được nhận frame của phòng 1").noneMatch(p -> p.contains(n1) || p.contains("\"computerId\":" + c1));
        assertThat(b.count(marker)).isEqualTo(1);
        assertThat(a.count(n1)).isEqualTo(2); // metrics + alerts (không nhận frame không nhãn)
        assertThat(a.payloads()).anyMatch(p -> p.contains("\"computerId\":" + c1) && p.contains("ONLINE"));
        assertThat(adm.count(n1)).isEqualTo(3);
        assertThat(a.headers).anyMatch(h -> String.valueOf(r1).equals(h.getFirst("lm-room-id"))); // header còn ở frame MESSAGE

        // A mở Remote + lưới phòng 1 rồi bị admin gỡ phân công GIỮA phiên
        assertThat(call(tokenA, HttpMethod.POST, "/api/v1/computers/" + c1 + "/remote/start", null, "A-web").status).isEqualTo(204);
        assertThat(call(tokenA, HttpMethod.POST, "/api/v1/rooms/" + r1 + "/thumbnails/start", null, "A-web").status).isEqualTo(204);
        a.session.subscribe("/topic/remote/" + c1, a);
        a.session.subscribe("/topic/rooms/" + r1 + "/thumbnails", a);
        assertThat(remote.hasViewers(c1)).isTrue();
        assertThat(thumbnails.isWatched(r1)).isTrue();

        assertThat(call(adminToken, HttpMethod.PUT, "/api/v1/users/" + userA + "/rooms", Map.of("roomIds", List.of())).status).isEqualTo(200);
        assertThat(remote.hasViewers(c1)).as("Remote bị dừng chủ động").isFalse();
        assertThat(s1.last(Opcode.STOP_REMOTE)).isNotNull();
        assertThat(thumbnails.isWatched(r1)).as("lưới bị dừng chủ động").isFalse();
        a.frames.clear();
        String n2 = "after-revoke-" + UUID.randomUUID();
        publisher.send("/topic/computers/metrics", r1, Map.of("nonce", n2));
        publisher.send("/topic/remote/" + c1, r1, Map.of("nonce", n2));
        publisher.send("/topic/rooms/" + r1 + "/thumbnails", r1, Map.of("nonce", n2));
        waitUntil(() -> adm.count(n2) >= 1, 5000);
        Thread.sleep(500);
        assertThat(a.count(n2)).as("thu hồi có hiệu lực ngay với subscription đã tạo trước").isZero();
        assertThat(adm.count(n2)).isEqualTo(1); // admin vẫn thấy (chỉ đăng ký metrics)
        assertThat(jdbc.queryForObject("select count(*) from audit_logs where id > ? and user_id = ? and action in ('REMOTE_START','REMOTE_STOP','THUMBNAILS_START','THUMBNAILS_STOP')",
                Integer.class, auditStart, userA)).isEqualTo(4);
        // REST cũng bị chặn ngay
        assertThat(call(tokenA, HttpMethod.GET, "/api/v1/computers/" + c1, null).status).isEqualTo(403);
        assertThat(ids(call(tokenA, HttpMethod.GET, "/api/v1/rooms", null).body)).isEmpty();
    }

    // ------------------------------------------------------------------ helpers

    record Res(int status, JsonNode body) {}

    Res call(String token, HttpMethod method, String url, Object body) {
        return call(token, method, url, body, "it-client");
    }

    Res call(String token, HttpMethod method, String url, Object body, String clientId) {
        HttpHeaders h = new HttpHeaders();
        h.setBearerAuth(token);
        h.set("X-Client-Id", clientId);
        h.setContentType(MediaType.APPLICATION_JSON);
        ResponseEntity<String> r = http.exchange(url, method, new HttpEntity<>(body, h), String.class);
        try {
            return new Res(r.getStatusCode().value(), r.getBody() == null ? M.createObjectNode() : M.readTree(r.getBody()));
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    String login(String username) {
        ResponseEntity<Map> r = http.postForEntity("/api/v1/auth/login", Map.of("username", username, "password", "Password@123"), Map.class);
        assertThat(r.getStatusCode()).isEqualTo(HttpStatus.OK);
        return (String) r.getBody().get("accessToken");
    }

    static Map<String, Object> user(String username) {
        return Map.of("username", username, "fullName", "IT " + username, "password", "Password@123", "role", "ROLE_TEACHER");
    }

    int insertComputer(int room, String suffix) {
        String mac = String.format("02:%02X:%02X:%02X:00:0%s", (PFX.hashCode() >> 16) & 0xFF, (PFX.hashCode() >> 8) & 0xFF,
                PFX.hashCode() & 0xFF, suffix);
        return jdbc.queryForObject("insert into computers(room_id, computer_name, mac_address, status) values (?, ?, ?, 'OFFLINE') returning id",
                Integer.class, room, PFX + "-PC" + suffix, mac);
    }

    RecordingSession online(int computerId, int roomId) {
        RecordingSession s = new RecordingSession(computerId, "02:00:00:00:00:0" + computerId % 10, roomId, PFX + computerId);
        s.setLastSeen(Instant.now().plus(1, ChronoUnit.HOURS)); // OfflineScanner không dọn trong lúc test
        registry.register(s);
        return s;
    }

    static List<Integer> ids(JsonNode arr) {
        List<Integer> out = new ArrayList<>();
        arr.forEach(n -> out.add(n.path("id").asInt()));
        return out;
    }

    static List<Integer> ids2(JsonNode arr) {
        List<Integer> out = new ArrayList<>();
        arr.forEach(n -> out.add(n.asInt()));
        return out;
    }

    static List<Long> alertIds(JsonNode arr) {
        List<Long> out = new ArrayList<>();
        arr.forEach(n -> out.add(n.path("id").asLong()));
        return out;
    }

    void primeUntilReceived(Client c, int room) throws Exception {
        long end = System.currentTimeMillis() + 10_000;
        while (System.currentTimeMillis() < end) {
            String m = "prime-" + UUID.randomUUID();
            publisher.send("/topic/computers/metrics", room, Map.of("nonce", m));
            publisher.send("/topic/computers/status", room, Map.of("nonce", m));
            publisher.send("/topic/alerts", room, Map.of("nonce", m));
            Thread.sleep(200);
            if (c.count(m) >= 3) return;
        }
        throw new AssertionError("subscription không có hiệu lực");
    }

    String mark(Client c, int room) throws Exception {
        String m = "marker-" + UUID.randomUUID();
        publisher.send("/topic/computers/metrics", room, Map.of("nonce", m));
        waitUntil(() -> c.count(m) >= 1, 5000);
        return m;
    }

    static void waitUntil(BooleanSupplier cond, long ms) throws InterruptedException {
        long end = System.currentTimeMillis() + ms;
        while (!cond.getAsBoolean() && System.currentTimeMillis() < end) Thread.sleep(50);
    }

    Client connect(String token, String clientId) throws Exception {
        WebSocketStompClient stomp = new WebSocketStompClient(new StandardWebSocketClient());
        StompHeaders ch = new StompHeaders();
        ch.add("Authorization", "Bearer " + token);
        ch.add("clientId", clientId);
        Client c = new Client();
        c.session = stomp.connectAsync("ws://localhost:" + port + "/ws-lab", new WebSocketHttpHeaders(), ch, c)
                .get(10, TimeUnit.SECONDS);
        stompSessions.add(c.session);
        return c;
    }

    /** Handler ghi lại frame MESSAGE (payload + header) và ERROR. */
    static class Client extends StompSessionHandlerAdapter {
        StompSession session;
        volatile String error;
        final List<String> frames = new CopyOnWriteArrayList<>();
        final List<StompHeaders> headers = new CopyOnWriteArrayList<>();

        @Override
        public Type getPayloadType(StompHeaders h) {
            return byte[].class;
        }

        @Override
        public void handleFrame(StompHeaders h, Object payload) {
            if (h.getDestination() == null && h.getFirst("message") != null) { // ERROR frame (session handler)
                error = h.getFirst("message");
                return;
            }
            frames.add(new String((byte[]) payload, java.nio.charset.StandardCharsets.UTF_8));
            headers.add(h);
        }

        @Override
        public void handleTransportError(StompSession s, Throwable ex) {
            if (error == null && ex instanceof ConnectionLostException) error = "CLOSED";
        }

        List<String> payloads() {
            return List.copyOf(frames);
        }

        long count(String needle) {
            return frames.stream().filter(f -> f.contains(needle)).count();
        }
    }
}
