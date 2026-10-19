package com.lcms.server.api.admin;

import com.lcms.server.audit.AuditService;
import com.lcms.server.common.ClientIp;
import com.lcms.server.config.SystemSettings;
import com.lcms.server.exception.ApiException;
import com.lcms.server.monitoring.DashboardService;
import com.lcms.server.security.AuthInterceptor;
import com.lcms.server.security.AuthUser;
import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/admin")
public class AdminSettingController {
    private final SystemSettings settings;
    private final AuditService audit;
    private final DashboardService dashboard;

    public AdminSettingController(SystemSettings settings, AuditService audit, DashboardService dashboard) {
        this.settings = settings;
        this.audit = audit;
        this.dashboard = dashboard;
    }

    @GetMapping("/settings")
    public List<Map<String, Object>> list() { return settings.all(); }

    /** Body: { "key": "heartbeat.timeout.seconds", "value": "20" } — giá trị phải là số nguyên 1–100000. */
    @PutMapping("/settings")
    public Map<String, Object> update(@RequestAttribute(AuthInterceptor.ATTR) AuthUser me, @RequestBody Map<String, String> body, HttpServletRequest req) {
        String key = body.get("key");
        String value = body.get("value") == null ? "" : body.get("value").trim();
        if (key == null || !settings.exists(key)) throw ApiException.notFound("Không có cấu hình này");
        int n;
        try {
            n = Integer.parseInt(value);
        } catch (NumberFormatException e) {
            throw ApiException.badRequest("Giá trị phải là số nguyên");
        }
        if (n < 1 || n > 100000) throw ApiException.badRequest("Giá trị phải trong khoảng 1–100000");
        settings.set(key, String.valueOf(n));
        audit.log(me, "SETTING_UPDATE", "SETTING", key, "SUCCESS", ClientIp.of(req), "value=" + n);
        return Map.of("ok", true);
    }

    @GetMapping("/dashboard")
    public Map<String, Object> dashboard(@RequestAttribute(AuthInterceptor.ATTR) AuthUser me) { return dashboard.forAdmin(me); }
}
