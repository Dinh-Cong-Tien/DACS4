package com.lcms.server.api.admin;

import com.lcms.server.audit.AuditService;
import com.lcms.server.common.Check;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/admin/audit")
public class AdminAuditController {
    private final AuditService audit;

    public AdminAuditController(AuditService audit) { this.audit = audit; }

    @GetMapping
    public Map<String, Object> search(@RequestParam(required = false) Long userId, @RequestParam(required = false) String action,
                                      @RequestParam(required = false) String status, @RequestParam(required = false) String q,
                                      @RequestParam(required = false) String from, @RequestParam(required = false) String to,
                                      @RequestParam(required = false) Integer page, @RequestParam(required = false) Integer size) {
        return audit.search(userId, action, status, q, parse(from), parse(to), Check.clamp(page, 0, 0, 100000), Check.clamp(size, 25, 1, 200));
    }

    @GetMapping("/actions")
    public List<Map<String, Object>> actions() { return audit.distinctActions(); }

    private static Instant parse(String s) {
        try {
            return s == null || s.isBlank() ? null : Instant.parse(s);
        } catch (Exception e) {
            throw com.lcms.server.exception.ApiException.badRequest("Thời gian không hợp lệ (cần ISO-8601)");
        }
    }
}
