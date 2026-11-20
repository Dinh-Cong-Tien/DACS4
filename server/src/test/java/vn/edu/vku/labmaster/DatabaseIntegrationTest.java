package vn.edu.vku.labmaster;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIf;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.http.*;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import vn.edu.vku.labmaster.entity.User;
import vn.edu.vku.labmaster.repository.UserRepository;

import java.sql.DriverManager;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Task 1.1 + 2.1 (cần PostgreSQL đã chạy db/init.sql). Tự BỎ QUA nếu không kết nối được DB
 * để `mvnw test` vẫn chạy được trên máy chưa cài DB.
 * Cổng TCP = 0 (ngẫu nhiên) để không đụng Server thật đang chạy cổng 8888.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {"labmaster.tcp.port=0", "labmaster.discovery-port=0", "spring.jpa.hibernate.ddl-auto=validate"})
@EnabledIf("vn.edu.vku.labmaster.DatabaseIntegrationTest#databaseAvailable")
class DatabaseIntegrationTest {

    @Autowired UserRepository users;
    @Autowired TestRestTemplate http;

    @BeforeEach
    void jdkClient() {
        // HttpURLConnection mặc định không đọc được body của 401 → dùng java.net.http
        http.getRestTemplate().setRequestFactory(new JdkClientHttpRequestFactory());
    }

    static boolean databaseAvailable() {
        String host = env("DB_HOST", "localhost"), port = env("DB_PORT", "5432"), db = env("DB_NAME", "hybrid_labmaster");
        try (var c = DriverManager.getConnection("jdbc:postgresql://" + host + ":" + port + "/" + db,
                env("DB_USER", "labmaster"), env("DB_PASSWORD", "labmaster_secret"))) {
            return c.isValid(2);
        } catch (Exception e) {
            System.out.println("[DatabaseIntegrationTest] Bỏ qua – không kết nối được PostgreSQL: " + e.getMessage());
            return false;
        }
    }

    private static String env(String k, String def) {
        String v = System.getenv(k);
        return v == null || v.isBlank() ? def : v;
    }

    @Test
    void seededUsersExist_andBcryptMatches() {
        User admin = users.findByUsername("admin").orElseThrow();
        User teacher = users.findByUsername("teacher").orElseThrow();
        BCryptPasswordEncoder enc = new BCryptPasswordEncoder();
        assertThat(enc.matches("Password@123", admin.getPasswordHash())).isTrue();
        assertThat(enc.matches("Password@123", teacher.getPasswordHash())).isTrue();
    }

    @Test
    void loginAndAuthorization() {
        ResponseEntity<Map> ok = http.postForEntity("/api/v1/auth/login", Map.of("username", "teacher", "password", "Password@123"), Map.class);
        assertThat(ok.getStatusCode()).isEqualTo(HttpStatus.OK);
        String token = (String) ok.getBody().get("accessToken");
        assertThat(token).isNotBlank();

        ResponseEntity<Map> bad = http.postForEntity("/api/v1/auth/login", Map.of("username", "teacher", "password", "x"), Map.class);
        assertThat(bad.getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
        assertThat(bad.getBody()).containsEntry("error", "UNAUTHORIZED").containsKeys("timestamp", "message", "path");

        assertThat(http.getForEntity("/api/v1/auth/me", Map.class).getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);

        HttpHeaders h = new HttpHeaders();
        h.setBearerAuth(token);
        assertThat(http.exchange("/api/v1/auth/me", HttpMethod.GET, new HttpEntity<>(h), Map.class).getStatusCode())
                .isEqualTo(HttpStatus.OK);
        // TEACHER gọi API chỉ ADMIN → 403
        assertThat(http.exchange("/api/v1/computers/1/processes/123", HttpMethod.DELETE, new HttpEntity<>(h), Map.class)
                .getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
        assertThat(http.exchange("/api/v1/audit-logs", HttpMethod.GET, new HttpEntity<>(h), Object.class)
                .getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
        // Đề thi sai → 400 (không phải 500)
        h.setContentType(MediaType.APPLICATION_JSON);
        String badExam = "{\"roomId\":999999,\"title\":\"x\",\"durationMinutes\":0,\"examData\":{\"questions\":[]}}";
        assertThat(http.exchange("/api/v1/exams", HttpMethod.POST, new HttpEntity<>(badExam, h), Map.class)
                .getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
    }
}
