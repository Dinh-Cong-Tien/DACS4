package com.lcms.server.security;

import com.lcms.server.common.Db;
import com.lcms.server.exception.ApiException;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.stereotype.Component;

/**
 * Phân quyền dữ liệu theo thiết bị. ADMIN thấy tất cả; USER chỉ thấy thiết bị được cấp (trực tiếp hoặc qua Room).
 * Được dùng đồng thời ở REST, WebSocket subscription và truy vấn database (lọc theo id).
 */
@Component
public class PermissionService {
    private final Db db;

    public PermissionService(Db db) { this.db = db; }

    /** Tập id thiết bị mà user được xem (đang enabled). Với ADMIN: trả null nghĩa là "tất cả". */
    public Set<Long> allowedDeviceIds(AuthUser u) {
        if (u.isAdmin()) return null;
        return new HashSet<>(db.jdbc().queryForList(
                "SELECT d.id FROM devices d WHERE d.enabled AND EXISTS ("
                        + "SELECT 1 FROM user_permissions p WHERE p.user_id = ? AND (p.device_id = d.id OR p.room_id = d.room_id))",
                Long.class, u.id()));
    }

    public Set<Long> screenDeviceIds(AuthUser u) {
        if (u.isAdmin()) return null;
        return new HashSet<>(db.jdbc().queryForList(
                "SELECT d.id FROM devices d WHERE d.enabled AND EXISTS ("
                        + "SELECT 1 FROM user_permissions p WHERE p.user_id = ? AND p.can_view_screen AND (p.device_id = d.id OR p.room_id = d.room_id))",
                Long.class, u.id()));
    }

    public boolean canViewDevice(AuthUser u, long deviceId) {
        Set<Long> a = allowedDeviceIds(u);
        return a == null || a.contains(deviceId);
    }

    public boolean canViewScreen(AuthUser u, long deviceId) {
        Set<Long> a = screenDeviceIds(u);
        return a == null || a.contains(deviceId);
    }

    public void requireDevice(AuthUser u, long deviceId) {
        if (!canViewDevice(u, deviceId)) throw ApiException.forbidden("Bạn không có quyền với thiết bị này");
    }

    public void requireScreen(AuthUser u, long deviceId) {
        if (!canViewScreen(u, deviceId)) throw ApiException.forbidden("Bạn chưa được cấp quyền xem màn hình thiết bị này");
    }

    /** Lọc danh sách hàng (có khóa "id" hoặc "deviceId") theo quyền. */
    public List<Map<String, Object>> filterByDevice(AuthUser u, List<Map<String, Object>> rows, String key) {
        Set<Long> a = allowedDeviceIds(u);
        if (a == null) return rows;
        return rows.stream().filter(r -> r.get(key) instanceof Number n && a.contains(n.longValue())).toList();
    }
}
