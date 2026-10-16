package com.lcms.server.api.admin;

import com.lcms.server.alert.AlertRuleService;
import com.lcms.server.alert.AlertService;
import com.lcms.server.common.ClientIp;
import com.lcms.server.security.AuthInterceptor;
import com.lcms.server.security.AuthUser;
import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import java.util.Map;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/admin")
public class AdminAlertController {
    private final AlertService alerts;
    private final AlertRuleService rules;

    public AdminAlertController(AlertService alerts, AlertRuleService rules) {
        this.alerts = alerts;
        this.rules = rules;
    }

    @PostMapping("/alerts/{id}/acknowledge")
    public Map<String, Object> ack(@RequestAttribute(AuthInterceptor.ATTR) AuthUser me, @PathVariable long id, HttpServletRequest req) {
        return alerts.acknowledge(me, id, ClientIp.of(req));
    }

    @PostMapping("/alerts/{id}/resolve")
    public Map<String, Object> resolve(@RequestAttribute(AuthInterceptor.ATTR) AuthUser me, @PathVariable long id, HttpServletRequest req) {
        return alerts.resolve(me, id, ClientIp.of(req));
    }

    @GetMapping("/alert-rules")
    public List<Map<String, Object>> rules() { return rules.list(); }

    @PostMapping("/alert-rules")
    public Map<String, Object> create(@RequestAttribute(AuthInterceptor.ATTR) AuthUser me, @RequestBody AlertRuleService.RuleRequest r, HttpServletRequest req) {
        return rules.create(me, r, ClientIp.of(req));
    }

    @PutMapping("/alert-rules/{id}")
    public Map<String, Object> update(@RequestAttribute(AuthInterceptor.ATTR) AuthUser me, @PathVariable long id, @RequestBody AlertRuleService.RuleRequest r, HttpServletRequest req) {
        return rules.update(me, id, r, ClientIp.of(req));
    }

    @DeleteMapping("/alert-rules/{id}")
    public Map<String, Object> delete(@RequestAttribute(AuthInterceptor.ATTR) AuthUser me, @PathVariable long id, HttpServletRequest req) {
        rules.delete(me, id, ClientIp.of(req));
        return Map.of("ok", true);
    }
}
