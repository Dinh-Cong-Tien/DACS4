package vn.edu.vku.labmaster;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.condition.EnabledIf;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.http.*;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import vn.edu.vku.labmaster.service.AppPolicyService;
import vn.edu.vku.labmaster.service.StateRestorer;
import vn.edu.vku.labmaster.service.RoomLocks;
import vn.edu.vku.labmaster.tcp.Json;
import vn.edu.vku.labmaster.tcp.Opcode;
import vn.edu.vku.labmaster.tcp.RecordingSession;
import vn.edu.vku.labmaster.tcp.SessionRegistry;

import java.time.Instant;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * v1.6 – F2 sơ đồ phòng, F3 hẹn giờ, F4 buổi học + báo cáo, F5 chế độ tập trung, chạy với PostgreSQL thật (schema v1.6)
 * qua REST thật; Agent giả = RecordingSession. Giáo viên A phụ trách R1, B phụ trách R2. Tự dọn mọi dữ liệu đã tạo.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {"labmaster.tcp.port=0", "labmaster.discovery-port=0", "spring.jpa.hibernate.ddl-auto=validate"})
@EnabledIf("vn.edu.vku.labmaster.DatabaseIntegrationTest#databaseAvailable")
@TestMethodOrder(MethodOrderer.OrderAnnotation.class)
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class V16FeaturesIntegrationTest {

    static final String PFX = "zzv16" + Long.toString(System.nanoTime() % 1_000_000_000L, 36);
    static final ObjectMapper M = new ObjectMapper();

    @Autowired TestRestTemplate http;
    @Autowired JdbcTemplate jdbc;
    @Autowired SessionRegistry registry;
    @Autowired StateRestorer restorer;
    @Autowired RoomLocks roomLocks;
    @Autowired AppPolicyService appPolicies;

    String adminToken, tokenA, tokenB;
    int userA, userB, r1, r2, c1, c2, c3;
    long auditStart;
    RecordingSession s1, s2;
    Integer sessionId;

    @BeforeAll
    void setUp() {
        http.getRestTemplate().setRequestFactory(new JdkClientHttpRequestFactory());
        auditStart = jdbc.queryForObject("select coalesce(max(id),0) from audit_logs", Long.class);
        adminToken = login("admin");
        r1 = call(adminToken, HttpMethod.POST, "/api/v1/rooms", Map.of("roomName", PFX + "-R1")).body.path("id").asInt();
        r2 = call(adminToken, HttpMethod.POST, "/api/v1/rooms", Map.of("roomName", PFX + "-R2")).body.path("id").asInt();
        userA = call(adminToken, HttpMethod.POST, "/api/v1/users", user(PFX + "a")).body.path("id").asInt();
        userB = call(adminToken, HttpMethod.POST, "/api/v1/users", user(PFX + "b")).body.path("id").asInt();
        call(adminToken, HttpMethod.PUT, "/api/v1/users/" + userA + "/rooms", Map.of("roomIds", List.of(r1)));
        call(adminToken, HttpMethod.PUT, "/api/v1/users/" + userB + "/rooms", Map.of("roomIds", List.of(r2)));
        tokenA = login(PFX + "a");
        tokenB = login(PFX + "b");
        c1 = insertComputer(r1, "1", "sv001");
        c2 = insertComputer(r1, "2", "sv002");
        c3 = insertComputer(r1, "3", null);
        s1 = online(c1, r1);
        s2 = online(c2, r1);
    }

    @AfterAll
    void cleanUp() {
        if (s1 != null) registry.unregister(s1);
        if (s2 != null) registry.unregister(s2);
        jdbc.update("delete from schedules where room_id in (?, ?)", r1, r2);
        jdbc.update("delete from class_sessions where room_id in (?, ?)", r1, r2); // attendance_records: CASCADE
        jdbc.update("delete from app_block_events where room_id in (?, ?)", r1, r2);
        jdbc.update("delete from app_policies where room_id in (?, ?)", r1, r2);
        jdbc.update("delete from audit_logs where id > ? and (user_id in (?, ?) or target_computer_id in (?, ?, ?) or details like ? "
                        + "or details ~ ? or details ~ ?)", auditStart, userA, userB, c1, c2, c3, "%" + PFX + "%",
                "roomId=" + r1 + "([^0-9]|$)", "roomId=" + r2 + "([^0-9]|$)");
        jdbc.update("delete from computers where id in (?, ?, ?)", c1, c2, c3);
        jdbc.update("delete from users where id in (?, ?)", userA, userB);
        jdbc.update("delete from computer_rooms where id in (?, ?)", r1, r2);
        jdbc.update("delete from audit_logs where id > ? and user_id = (select id from users where username='admin') "
                + "and action in ('LOGIN','ASSIGN_ROOMS','CREATE_USER','CREATE_ROOM','DELETE_USER','DELETE_ROOM')"
                + " and (details is null or details like ?)", auditStart, "%" + PFX + "%");
    }

    @Test
    @Order(1)
    void teacherB_gets403_onNewRoom1Endpoints() {
        String[][] calls = {
                {"GET", "/api/v1/rooms/" + r1 + "/layout"},
                {"PUT", "/api/v1/rooms/" + r1 + "/layout"},
                {"POST", "/api/v1/rooms/" + r1 + "/sessions"},
                {"GET", "/api/v1/rooms/" + r1 + "/sessions"},
                {"GET", "/api/v1/rooms/" + r1 + "/sessions/active"},
                {"GET", "/api/v1/rooms/" + r1 + "/app-policy"},
                {"PUT", "/api/v1/rooms/" + r1 + "/app-policy"},
                {"GET", "/api/v1/rooms/" + r1 + "/app-blocks"},
                {"GET", "/api/v1/schedules?roomId=" + r1},
        };
        for (String[] c : calls) {
            Res r = call(tokenB, HttpMethod.valueOf(c[0]), c[1], Map.of());
            assertThat(r.status).as(c[0] + " " + c[1]).isEqualTo(403);
            assertThat(r.body.path("error").asText()).isEqualTo("ROOM_FORBIDDEN");
        }
        Res s = call(tokenB, HttpMethod.POST, "/api/v1/schedules", Map.of("roomId", r1, "name", "x", "action", "LOCK_SCREEN",
                "daysOfWeek", List.of(1), "runTime", "07:00"));
        assertThat(s.status).isEqualTo(403);
    }

    @Test
    @Order(2)
    void layout_putGet_validation_andComputerDtoSeat() {
        Res bad = call(tokenA, HttpMethod.PUT, "/api/v1/rooms/" + r1 + "/layout", Map.of("rows", 2, "cols", 2,
                "seats", List.of(seat(c1, 0, 0), seat(c2, 0, 0))));
        assertThat(bad.status).isEqualTo(400);
        Res ok = call(tokenA, HttpMethod.PUT, "/api/v1/rooms/" + r1 + "/layout", Map.of("rows", 3, "cols", 4,
                "seats", List.of(seat(c1, 1, 2), seat(c2, 0, 0))));
        assertThat(ok.status).isEqualTo(200);
        assertThat(ok.body.path("rows").asInt()).isEqualTo(3);
        assertThat(ok.body.path("seats")).hasSize(2);
        assertThat(ok.body.path("seats").get(0).path("computerId").asInt()).isEqualTo(c2);
        // thay toàn bộ: lần 2 chỉ còn c1
        call(tokenA, HttpMethod.PUT, "/api/v1/rooms/" + r1 + "/layout", Map.of("rows", 3, "cols", 4, "seats", List.of(seat(c1, 1, 2))));
        Res get = call(tokenA, HttpMethod.GET, "/api/v1/rooms/" + r1 + "/layout", null);
        assertThat(get.body.path("seats")).hasSize(1);
        JsonNode comps = call(tokenA, HttpMethod.GET, "/api/v1/rooms/" + r1 + "/computers", null).body;
        for (JsonNode c : comps) {
            if (c.path("id").asInt() == c1) {
                assertThat(c.path("seatRow").asInt()).isEqualTo(1);
                assertThat(c.path("seatCol").asInt()).isEqualTo(2);
                assertThat(c.path("windowsUser").asText()).isEqualTo("sv001");
            }
            if (c.path("id").asInt() == c2) assertThat(c.path("seatRow").isNull()).isTrue();
        }
        JsonNode rooms = call(tokenA, HttpMethod.GET, "/api/v1/rooms", null).body;
        assertThat(rooms.get(0).path("layoutRows").asInt()).isEqualTo(3);
        assertThat(jdbc.queryForObject("select count(*) from audit_logs where id > ? and action='UPDATE_LAYOUT' and user_id=?",
                Integer.class, auditStart, userA)).isEqualTo(2);
    }

    @Test
    @Order(3)
    void appPolicy_put_sendsToAgents_blocksListed() throws Exception {
        Res empty = call(tokenA, HttpMethod.GET, "/api/v1/rooms/" + r1 + "/app-policy", null);
        assertThat(empty.body.path("mode").asText()).isEqualTo("OFF");
        assertThat(call(tokenA, HttpMethod.PUT, "/api/v1/rooms/" + r1 + "/app-policy",
                Map.of("mode", "WHITELIST", "processes", List.of())).status).isEqualTo(400);
        Res put = call(tokenA, HttpMethod.PUT, "/api/v1/rooms/" + r1 + "/app-policy",
                Map.of("mode", "BLACKLIST", "processes", List.of("Zalo", "notepad++.exe"), "message", "Tập trung"));
        assertThat(put.status).isEqualTo(200);
        assertThat(put.body.path("processes").toString()).isEqualTo("[\"zalo.exe\",\"notepad++.exe\"]");
        assertThat(put.body.path("updatedByUsername").asText()).isEqualTo(PFX + "a");
        assertThat(s1.last(Opcode.APP_POLICY).json().path("mode").asText()).isEqualTo("BLACKLIST");
        assertThat(s2.last(Opcode.APP_POLICY)).isNotNull();

        appPolicies.onBlocked(s1, Json.MAPPER.readTree("{\"processName\":\"zalo.exe\",\"windowTitle\":\"Zalo\",\"action\":\"KILLED\"}"));
        Res blocks = call(tokenA, HttpMethod.GET, "/api/v1/rooms/" + r1 + "/app-blocks?limit=10", null);
        assertThat(blocks.body).hasSize(1);
        assertThat(blocks.body.get(0).path("computerName").asText()).isEqualTo(PFX + "-PC1");
        assertThat(blocks.body.get(0).path("action").asText()).isEqualTo("KILLED");

        // kết nối lại → StateRestorer gửi lại chính sách
        RecordingSession back = new RecordingSession(c2, s2.mac(), r1, s2.computerName());
        back.setLastSeen(Instant.now().plus(1, ChronoUnit.HOURS));
        registry.register(back);
        s2 = back;
        roomLocks.run(r1, () -> restorer.restore(back));
        assertThat(back.last(Opcode.APP_POLICY).json().path("processes")).hasSize(2);
    }

    @Test
    @Order(4)
    void session_startReport_end() {
        Res start = call(tokenA, HttpMethod.POST, "/api/v1/rooms/" + r1 + "/sessions", Map.of("title", PFX + " buổi 1"));
        assertThat(start.status).isEqualTo(201);
        sessionId = start.body.path("id").asInt();
        assertThat(start.body.path("presentCount").asInt()).isEqualTo(2);
        assertThat(call(tokenA, HttpMethod.POST, "/api/v1/rooms/" + r1 + "/sessions", Map.of("title", "x")).status).isEqualTo(409);
        Res active = call(tokenA, HttpMethod.GET, "/api/v1/rooms/" + r1 + "/sessions/active", null);
        assertThat(active.status).isEqualTo(200);
        assertThat(active.body.path("id").asInt()).isEqualTo(sessionId);
        assertThat(call(tokenA, HttpMethod.GET, "/api/v1/rooms/" + r2 + "/sessions/active", null).status).isEqualTo(403);

        Res report = call(tokenA, HttpMethod.GET, "/api/v1/sessions/" + sessionId + "/report", null);
        assertThat(report.status).isEqualTo(200);
        JsonNode sum = report.body.path("summary");
        assertThat(sum.path("totalComputers").asInt()).isEqualTo(3);
        assertThat(sum.path("present").asInt()).isEqualTo(2);
        assertThat(sum.path("absent").asInt()).isEqualTo(1);
        assertThat(sum.path("appBlocks").asInt()).isZero(); // chặn ứng dụng ở bước trước xảy ra trước buổi học
        Map<String, String> status = new HashMap<>();
        report.body.path("attendance").forEach(a -> status.put(a.path("computerName").asText(), a.path("status").asText()));
        assertThat(status).containsEntry(PFX + "-PC1", "PRESENT").containsEntry(PFX + "-PC3", "ABSENT");
        report.body.path("attendance").forEach(a -> {
            if (a.path("computerId").asInt() == c1) {
                assertThat(a.path("seat").asText()).isEqualTo("B3");
                assertThat(a.path("windowsUser").asText()).isEqualTo("sv001");
                assertThat(a.path("online").asBoolean()).isTrue();
            }
        });
        assertThat(report.body.path("commands").toString()).contains("SESSION_START");

        assertThat(call(tokenB, HttpMethod.POST, "/api/v1/sessions/" + sessionId + "/end", null).status).isEqualTo(403);
        Res end = call(tokenA, HttpMethod.POST, "/api/v1/sessions/" + sessionId + "/end", null);
        assertThat(end.status).isEqualTo(200);
        assertThat(end.body.path("endedByUsername").asText()).isEqualTo(PFX + "a");
        assertThat(call(tokenA, HttpMethod.POST, "/api/v1/sessions/" + sessionId + "/end", null).status).isEqualTo(409);
        assertThat(call(tokenA, HttpMethod.GET, "/api/v1/rooms/" + r1 + "/sessions/active", null).status).isEqualTo(204);
        assertThat(jdbc.queryForObject("select count(*) from attendance_records where session_id=? and connected_since is not null",
                Integer.class, sessionId)).isZero();
        assertThat(call(tokenA, HttpMethod.GET, "/api/v1/rooms/" + r1 + "/sessions?limit=5", null).body).hasSize(1);
    }

    @Test
    @Order(5)
    void schedules_crud_runNow_shutdownAdminOnly() {
        Res bad = call(tokenA, HttpMethod.POST, "/api/v1/schedules", Map.of("roomId", r1, "name", "x", "action", "LOCK_SCREEN",
                "daysOfWeek", List.of(1), "runDate", LocalDate.now().plusDays(1).toString(), "runTime", "07:00"));
        assertThat(bad.status).isEqualTo(400);
        Res shut = call(tokenA, HttpMethod.POST, "/api/v1/schedules", Map.of("roomId", r1, "name", "Tắt", "action", "SHUTDOWN",
                "daysOfWeek", List.of(1, 2, 3, 4, 5, 6), "runTime", "17:30"));
        assertThat(shut.status).isEqualTo(403);
        Res created = call(tokenA, HttpMethod.POST, "/api/v1/schedules", Map.of("roomId", r1, "name", PFX + " khóa", "action", "LOCK_SCREEN",
                "daysOfWeek", List.of(1, 2, 3, 4, 5), "runTime", "07:00", "params", Map.of("message", "Đầu giờ")));
        assertThat(created.status).isEqualTo(201);
        int id = created.body.path("id").asInt();
        assertThat(created.body.path("daysOfWeek").toString()).isEqualTo("[1,2,3,4,5]");
        assertThat(created.body.path("runTime").asText()).isEqualTo("07:00");
        assertThat(created.body.path("nextRunAt").isNull()).isFalse();
        assertThat(created.body.path("createdByUsername").asText()).isEqualTo(PFX + "a");
        assertThat(jdbc.queryForObject("select days_of_week from schedules where id=?", Integer.class, id)).isEqualTo(31);

        Res list = call(tokenA, HttpMethod.GET, "/api/v1/schedules", null);
        assertThat(list.body).hasSize(1);
        assertThat(call(tokenB, HttpMethod.GET, "/api/v1/schedules", null).body).isEmpty();
        assertThat(call(tokenB, HttpMethod.POST, "/api/v1/schedules/" + id + "/run-now", null).status).isEqualTo(403);

        Res run = call(tokenA, HttpMethod.POST, "/api/v1/schedules/" + id + "/run-now", null);
        assertThat(run.status).isEqualTo(200);
        assertThat(run.body.path("lastResult").asText()).startsWith("Đã gửi 2 máy").contains("1 máy offline");
        assertThat(s1.last(Opcode.LOCK_MACHINE).json().path("message").asText()).isEqualTo("Đầu giờ");
        assertThat(jdbc.queryForObject("select count(*) from audit_logs where id > ? and action='LOCK_SCREEN' and details like ?",
                Integer.class, auditStart, "%schedule=#" + id + "%")).isEqualTo(3);
        assertThat(jdbc.queryForObject("select count(*) from audit_logs where id > ? and action='SCHEDULE_RUN' and user_id=?",
                Integer.class, auditStart, userA)).isEqualTo(1);
        jdbc.update("update computers set lock_requested=false, lock_message=null where id in (?, ?, ?)", c1, c2, c3);

        Res upd = call(tokenA, HttpMethod.PUT, "/api/v1/schedules/" + id, Map.of("roomId", r1, "name", PFX + " khóa", "action", "UNLOCK_SCREEN",
                "runDate", LocalDate.now().plusDays(2).toString(), "runTime", "08:15", "enabled", false));
        assertThat(upd.status).isEqualTo(200);
        assertThat(upd.body.path("enabled").asBoolean()).isFalse();
        assertThat(upd.body.path("nextRunAt").isNull()).isTrue();
        assertThat(upd.body.path("daysOfWeek")).isEmpty();
        Res focus = call(tokenA, HttpMethod.POST, "/api/v1/schedules", Map.of("roomId", r1, "name", PFX + " focus", "action", "FOCUS_ON",
                "daysOfWeek", List.of(7), "runTime", "09:00", "params", Map.of("mode", "WHITELIST", "processes", List.of("Code"))));
        assertThat(focus.status).isEqualTo(201);
        assertThat(focus.body.path("params").path("processes").get(0).asText()).isEqualTo("code.exe");
        assertThat(call(tokenA, HttpMethod.DELETE, "/api/v1/schedules/" + id, null).status).isEqualTo(204);

        Res adminShut = call(adminToken, HttpMethod.POST, "/api/v1/schedules", Map.of("roomId", r1, "name", PFX + " tắt", "action", "SHUTDOWN",
                "daysOfWeek", List.of(1), "runTime", "17:30"));
        assertThat(adminShut.status).isEqualTo(201);
        assertThat(call(tokenA, HttpMethod.DELETE, "/api/v1/schedules/" + adminShut.body.path("id").asInt(), null).status).isEqualTo(403);
    }

    // ------------------------------------------------------------------ helpers

    record Res(int status, JsonNode body) {}

    Res call(String token, HttpMethod method, String url, Object body) {
        HttpHeaders h = new HttpHeaders();
        h.setBearerAuth(token);
        h.set("X-Client-Id", "it16");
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

    static Map<String, Object> seat(int id, int row, int col) {
        return Map.of("computerId", id, "row", row, "col", col);
    }

    int insertComputer(int room, String suffix, String windowsUser) {
        String mac = String.format("06:%02X:%02X:%02X:00:0%s", (PFX.hashCode() >> 16) & 0xFF, (PFX.hashCode() >> 8) & 0xFF,
                PFX.hashCode() & 0xFF, suffix);
        return jdbc.queryForObject("insert into computers(room_id, computer_name, mac_address, status, windows_user) "
                + "values (?, ?, ?, 'ONLINE', ?) returning id", Integer.class, room, PFX + "-PC" + suffix, mac, windowsUser);
    }

    RecordingSession online(int computerId, int roomId) {
        RecordingSession s = new RecordingSession(computerId, "06:00:00:00:01:0" + computerId % 10, roomId, PFX + "-PC" + computerId);
        s.setLastSeen(Instant.now().plus(1, ChronoUnit.HOURS));
        registry.register(s);
        return s;
    }
}
