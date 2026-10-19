package com.lcms.server.audit;

import com.lcms.server.common.Db;
import com.lcms.server.security.AuthUser;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

/** Ghi và truy vấn audit log. Không bao giờ làm hỏng nghiệp vụ chính nếu ghi log lỗi. */
@Service
public class AuditService {
    private static final Logger log = LoggerFactory.getLogger(AuditService.class);
    private final Db db;

    public AuditService(Db db) { this.db = db; }

    public void log(AuthUser u, String action, String targetType, String targetId, String status, String ip, String details) {
        log(u == null ? null : u.id(), u == null ? "system" : u.username(), action, targetType, targetId, status, ip, details);
    }

    public void log(Long userId, String username, String action, String targetType, String targetId, String status, String ip, String details) {
        try {
            db.update("INSERT INTO audit_logs (user_id, username, action, target_type, target_id, status, ip_address, details) VALUES (?,?,?,?,?,?,?,?)",
                    userId, username, action, targetType, targetId, status, ip, trim(details, 1000));
        } catch (Exception e) {
            log.warn("Không ghi được audit log {}: {}", action, e.getMessage());
        }
    }

    public Map<String, Object> search(Long userId, String action, String status, String q, Instant from, Instant to, int page, int size) {
        StringBuilder where = new StringBuilder(" WHERE 1=1");
        List<Object> args = new ArrayList<>();
        if (userId != null) { where.append(" AND user_id = ?"); args.add(userId); }
        if (action != null && !action.isBlank()) { where.append(" AND action = ?"); args.add(action.trim().toUpperCase()); }
        if (status != null && !status.isBlank()) { where.append(" AND status = ?"); args.add(status.trim().toUpperCase()); }
        if (q != null && !q.isBlank()) {
            where.append(" AND (LOWER(username) LIKE ? OR LOWER(target_id) LIKE ? OR LOWER(details) LIKE ?)");
            String like = "%" + q.trim().toLowerCase() + "%";
            args.add(like); args.add(like); args.add(like);
        }
        if (from != null) { where.append(" AND created_at >= ?"); args.add(Timestamp.from(from)); }
        if (to != null) { where.append(" AND created_at <= ?"); args.add(Timestamp.from(to)); }
        long total = db.count("SELECT COUNT(*) FROM audit_logs" + where, args.toArray());
        List<Object> pageArgs = new ArrayList<>(args);
        pageArgs.add(size);
        pageArgs.add((long) page * size);
        List<Map<String, Object>> items = db.list(
                "SELECT id, user_id, username, action, target_type, target_id, status, ip_address, details, created_at FROM audit_logs"
                        + where + " ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?", pageArgs.toArray());
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("items", items);
        out.put("total", total);
        out.put("page", page);
        out.put("size", size);
        return out;
    }

    public List<Map<String, Object>> distinctActions() {
        return db.list("SELECT DISTINCT action FROM audit_logs ORDER BY action");
    }

    private static String trim(String s, int max) {
        if (s == null) return null;
        return s.length() <= max ? s : s.substring(0, max);
    }
}
