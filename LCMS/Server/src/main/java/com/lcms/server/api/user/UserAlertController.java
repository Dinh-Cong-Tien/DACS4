package com.lcms.server.api.user;

import com.lcms.server.alert.AlertService;
import com.lcms.server.audit.AuditService;
import com.lcms.server.common.Check;
import com.lcms.server.common.ClientIp;
import com.lcms.server.security.AuthInterceptor;
import com.lcms.server.security.AuthUser;
import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/alerts")
public class UserAlertController {
    private final AlertService alerts;
    private final AuditService audit;

    public UserAlertController(AlertService alerts, AuditService audit) {
        this.alerts = alerts;
        this.audit = audit;
    }

    @GetMapping
    public List<Map<String, Object>> list(@RequestAttribute(AuthInterceptor.ATTR) AuthUser me, @RequestParam(required = false) String status,
                                          @RequestParam(required = false) String severity, @RequestParam(required = false) Long deviceId,
                                          @RequestParam(required = false) Integer limit) {
        return alerts.list(me, status, severity, deviceId, Check.clamp(limit, 100, 1, 500));
    }

    @GetMapping("/stats")
    public Map<String, Object> stats(@RequestAttribute(AuthInterceptor.ATTR) AuthUser me) { return alerts.stats(me); }

    @GetMapping("/{id}")
    public Map<String, Object> get(@RequestAttribute(AuthInterceptor.ATTR) AuthUser me, @PathVariable long id, HttpServletRequest req) {
        Map<String, Object> a = alerts.get(me, id);
        audit.log(me, "VIEW_ALERT", "ALERT", String.valueOf(id), "SUCCESS", ClientIp.of(req), String.valueOf(a.get("title")));
        return a;
    }
}
