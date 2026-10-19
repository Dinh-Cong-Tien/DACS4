package com.lcms.server.alert;

import com.lcms.server.audit.AuditService;
import com.lcms.server.common.Check;
import com.lcms.server.common.Db;
import com.lcms.server.exception.ApiException;
import com.lcms.server.security.AuthUser;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.stereotype.Service;

@Service
public class AlertRuleService {
    private static final Set<String> METRICS = Set.of("CPU", "RAM", "DISK", "AGENT_OFFLINE");
    private static final Set<String> OPERATORS = Set.of(">", ">=", "<", "<=");
    private static final Set<String> SEVERITIES = Set.of("INFO", "LOW", "MEDIUM", "HIGH", "CRITICAL");
    private static final String COLS = "id, name, metric, operator, threshold, severity, enabled, created_at, updated_at";
    private final Db db;
    private final AlertEngine engine;
    private final AuditService audit;

    public AlertRuleService(Db db, AlertEngine engine, AuditService audit) {
        this.db = db;
        this.engine = engine;
        this.audit = audit;
    }

    public record RuleRequest(String name, String metric, String operator, Double threshold, String severity, Boolean enabled) { }

    public List<Map<String, Object>> list() { return db.list("SELECT " + COLS + " FROM alert_rules ORDER BY id"); }

    public Map<String, Object> create(AuthUser admin, RuleRequest r, String ip) {
        String name = Check.text(r.name(), "Tên rule", 2, 100);
        String metric = Check.oneOf(r.metric(), "Metric", METRICS);
        String op = r.operator() == null ? ">" : r.operator().trim();
        if (!OPERATORS.contains(op)) throw ApiException.badRequest("Toán tử không hợp lệ");
        double th = threshold(metric, r.threshold());
        String sev = Check.oneOf(r.severity(), "Severity", SEVERITIES);
        long id = db.insert("INSERT INTO alert_rules (name, metric, operator, threshold, severity, enabled) VALUES (?,?,?,?,?,?)",
                name, metric, op, th, sev, r.enabled() == null || r.enabled());
        engine.invalidateRules();
        audit.log(admin, "ALERT_RULE_CREATE", "ALERT_RULE", String.valueOf(id), "SUCCESS", ip, name);
        return get(id);
    }

    public Map<String, Object> update(AuthUser admin, long id, RuleRequest r, String ip) {
        Map<String, Object> cur = get(id);
        String name = r.name() == null ? (String) cur.get("name") : Check.text(r.name(), "Tên rule", 2, 100);
        String metric = r.metric() == null ? (String) cur.get("metric") : Check.oneOf(r.metric(), "Metric", METRICS);
        String op = r.operator() == null ? (String) cur.get("operator") : r.operator().trim();
        if (!OPERATORS.contains(op)) throw ApiException.badRequest("Toán tử không hợp lệ");
        double th = r.threshold() == null ? ((Number) cur.get("threshold")).doubleValue() : threshold(metric, r.threshold());
        String sev = r.severity() == null ? (String) cur.get("severity") : Check.oneOf(r.severity(), "Severity", SEVERITIES);
        boolean enabled = r.enabled() == null ? (Boolean) cur.get("enabled") : r.enabled();
        db.update("UPDATE alert_rules SET name=?, metric=?, operator=?, threshold=?, severity=?, enabled=?, updated_at=now() WHERE id=?",
                name, metric, op, th, sev, enabled, id);
        engine.invalidateRules();
        audit.log(admin, "ALERT_RULE_UPDATE", "ALERT_RULE", String.valueOf(id), "SUCCESS", ip, name);
        return get(id);
    }

    public void delete(AuthUser admin, long id, String ip) {
        Map<String, Object> cur = get(id);
        db.update("DELETE FROM alert_rules WHERE id = ?", id);
        engine.invalidateRules();
        audit.log(admin, "ALERT_RULE_DELETE", "ALERT_RULE", String.valueOf(id), "SUCCESS", ip, String.valueOf(cur.get("name")));
    }

    public Map<String, Object> get(long id) {
        Map<String, Object> r = db.one("SELECT " + COLS + " FROM alert_rules WHERE id = ?", id);
        if (r == null) throw ApiException.notFound("Không tìm thấy rule");
        return r;
    }

    private static double threshold(String metric, Double t) {
        if ("AGENT_OFFLINE".equals(metric)) return 0;
        if (t == null || t < 0 || t > 100) throw ApiException.badRequest("Ngưỡng phải trong khoảng 0–100");
        return t;
    }
}
