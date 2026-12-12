package vn.edu.vku.labmaster.controller;

import com.fasterxml.jackson.databind.JsonNode;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import vn.edu.vku.labmaster.security.AuthUser;
import vn.edu.vku.labmaster.service.TerminologyService;

import javax.sql.DataSource;
import java.sql.Connection;
import java.sql.Statement;
import java.util.LinkedHashMap;
import java.util.Map;

/** v1.7 – cấu hình hệ thống (docs/03 Mục 9): bộ từ hiển thị "Môi trường sử dụng". */
@RestController
@RequestMapping("/api/v1/system")
public class SystemController {

    private final TerminologyService terms;

    public SystemController(TerminologyService terms) {
        this.terms = terms;
    }

    private DataSource dataSource;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    public void setDataSource(DataSource ds) { this.dataSource = ds; }

    /**
     * FT-13 – tình trạng kết nối CSDL cho thanh trạng thái Admin App: {db: UP|DOWN, dbLatencyMs}.
     * DB đặt ở xa (Neon) có độ trễ cao hơn LAN → app báo "CSDL phản hồi chậm" khi vượt ngưỡng.
     */
    @GetMapping("/health")
    public Map<String, Object> health() {
        Map<String, Object> r = new LinkedHashMap<>();
        if (dataSource == null) {
            r.put("db", "UNKNOWN");
            return r;
        }
        long t0 = System.nanoTime();
        try (Connection c = dataSource.getConnection(); Statement st = c.createStatement()) {
            st.setQueryTimeout(5);
            st.execute("SELECT 1");
            r.put("db", "UP");
        } catch (Exception e) {
            r.put("db", "DOWN");
        }
        r.put("dbLatencyMs", (System.nanoTime() - t0) / 1_000_000);
        return r;
    }

    /** Mọi tài khoản đã đăng nhập (Admin App cần để hiển thị). */
    @GetMapping("/terminology")
    public Map<String, Object> get() {
        return terms.current().toMap();
    }

    /** Chỉ ADMIN (kiểm trong service → 403). */
    @PutMapping("/terminology")
    public Map<String, Object> put(@RequestBody JsonNode body, @AuthenticationPrincipal AuthUser user) {
        return terms.update(body, user).toMap();
    }
}
