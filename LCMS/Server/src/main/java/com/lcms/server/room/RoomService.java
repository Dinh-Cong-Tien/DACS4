package com.lcms.server.room;

import com.lcms.server.audit.AuditService;
import com.lcms.server.common.Check;
import com.lcms.server.common.Db;
import com.lcms.server.exception.ApiException;
import com.lcms.server.security.AuthUser;
import com.lcms.server.security.PermissionService;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.stereotype.Service;

@Service
public class RoomService {
    private static final String LIST_SQL = "SELECT r.id, r.name, r.description, r.created_at, "
            + "COUNT(d.id) AS device_count, COUNT(d.id) FILTER (WHERE d.status = 'ONLINE') AS online_count, "
            + "COUNT(d.id) FILTER (WHERE d.locked) AS locked_count FROM rooms r LEFT JOIN devices d ON d.room_id = r.id AND d.enabled ";
    private final Db db;
    private final AuditService audit;
    private final PermissionService perms;

    public RoomService(Db db, AuditService audit, PermissionService perms) {
        this.db = db;
        this.audit = audit;
        this.perms = perms;
    }

    public record RoomRequest(String name, String description) { }

    public List<Map<String, Object>> list() { return db.list(LIST_SQL + "GROUP BY r.id ORDER BY r.name"); }

    /** USER chỉ thấy các phòng có thiết bị mà họ được phép xem. */
    public List<Map<String, Object>> listFor(AuthUser u) {
        List<Map<String, Object>> all = list();
        Set<Long> allowed = perms.allowedDeviceIds(u);
        if (allowed == null) return all;
        if (allowed.isEmpty()) return List.of();
        Set<Long> roomIds = new java.util.HashSet<>(db.jdbc().queryForList(
                "SELECT DISTINCT room_id FROM devices WHERE room_id IS NOT NULL AND id IN " + com.lcms.server.common.Sql.in(allowed.size()),
                Long.class, allowed.toArray()));
        return all.stream().filter(r -> roomIds.contains(((Number) r.get("id")).longValue())).toList();
    }

    public Map<String, Object> get(long id) {
        Map<String, Object> r = db.one(LIST_SQL + "WHERE r.id = ? GROUP BY r.id", id);
        if (r == null) throw ApiException.notFound("Không tìm thấy phòng");
        r.put("devices", db.list("SELECT id, device_code, hostname, status, locked, enabled FROM devices WHERE room_id = ? ORDER BY device_code", id));
        return r;
    }

    public Map<String, Object> create(AuthUser admin, RoomRequest r, String ip) {
        String name = Check.text(r.name(), "Tên phòng", 1, 80);
        if (db.count("SELECT COUNT(*) FROM rooms WHERE LOWER(name) = ?", name.toLowerCase()) > 0) throw ApiException.conflict("Tên phòng đã tồn tại");
        long id = db.insert("INSERT INTO rooms (name, description) VALUES (?,?)", name, Check.optionalText(r.description(), 255));
        audit.log(admin, "ROOM_CREATE", "ROOM", name, "SUCCESS", ip, null);
        return get(id);
    }

    public Map<String, Object> update(AuthUser admin, long id, RoomRequest r, String ip) {
        Map<String, Object> cur = get(id);
        String name = r.name() == null ? (String) cur.get("name") : Check.text(r.name(), "Tên phòng", 1, 80);
        if (db.count("SELECT COUNT(*) FROM rooms WHERE LOWER(name) = ? AND id <> ?", name.toLowerCase(), id) > 0) throw ApiException.conflict("Tên phòng đã tồn tại");
        String desc = r.description() == null ? (String) cur.get("description") : Check.optionalText(r.description(), 255);
        db.update("UPDATE rooms SET name = ?, description = ?, updated_at = now() WHERE id = ?", name, desc, id);
        audit.log(admin, "ROOM_UPDATE", "ROOM", name, "SUCCESS", ip, null);
        return get(id);
    }

    public void delete(AuthUser admin, long id, String ip) {
        Map<String, Object> cur = get(id);
        db.update("DELETE FROM rooms WHERE id = ?", id);
        audit.log(admin, "ROOM_DELETE", "ROOM", (String) cur.get("name"), "SUCCESS", ip, "Thiết bị trong phòng được chuyển về 'chưa gán phòng'");
    }
}
