package com.lcms.server.monitoring;

import com.lcms.server.common.Db;
import com.lcms.server.device.DeviceService;
import com.lcms.server.notification.NotificationService;
import com.lcms.server.security.AuthUser;
import com.lcms.server.security.PermissionService;
import com.lcms.server.tcp.TcpServer;
import com.lcms.server.tcp.connection.ConnectionManager;
import java.lang.management.ManagementFactory;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.stereotype.Service;

/** Dữ liệu tổng quan cho Dashboard (USER: chỉ thiết bị được cấp; ADMIN: toàn hệ thống + thông tin vận hành). */
@Service
public class DashboardService {
    private final Db db;
    private final PermissionService perms;
    private final DeviceService devices;
    private final NotificationService notifications;
    private final ConnectionManager connections;
    private final TcpServer tcp;

    public DashboardService(Db db, PermissionService perms, DeviceService devices, NotificationService notifications,
                            ConnectionManager connections, TcpServer tcp) {
        this.db = db;
        this.perms = perms;
        this.devices = devices;
        this.notifications = notifications;
        this.connections = connections;
        this.tcp = tcp;
    }

    public Map<String, Object> forUser(AuthUser u) {
        List<Map<String, Object>> list = devices.list(u, null, null, null);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("counts", counts(list));
        out.put("devices", list);
        out.put("recentAlerts", recentAlerts(u, 6));
        out.put("recentNotifications", notifications.list(u, false, 6).get("items"));
        out.put("server", serverStatus());
        return out;
    }

    public Map<String, Object> forAdmin(AuthUser u) {
        Map<String, Object> out = forUser(u);
        @SuppressWarnings("unchecked")
        Map<String, Object> counts = (Map<String, Object>) out.get("counts");
        counts.put("activeSessions", db.count("SELECT (SELECT COUNT(*) FROM view_sessions WHERE status='ACTIVE') "
                + "+ (SELECT COUNT(*) FROM control_sessions WHERE status='ACTIVE')"));
        counts.put("activeBroadcast", db.count("SELECT COUNT(*) FROM broadcast_sessions WHERE status='ACTIVE'"));
        out.put("alertStats", db.list("SELECT severity, COUNT(*) AS total FROM alerts WHERE status <> 'RESOLVED' GROUP BY severity"));
        out.put("recentCommands", db.list(
                "SELECT g.id, g.command_type, g.scope, g.status, g.total, g.created_at, u.username FROM command_groups g "
                        + "LEFT JOIN users u ON u.id = g.user_id ORDER BY g.created_at DESC, g.id DESC LIMIT 6"));
        out.put("recentAudit", db.list("SELECT id, username, action, target_type, target_id, status, created_at FROM audit_logs ORDER BY created_at DESC, id DESC LIMIT 8"));
        return out;
    }

    private Map<String, Object> counts(List<Map<String, Object>> list) {
        long online = 0, offline = 0, locked = 0, warning = 0, critical = 0;
        Set<Long> ids = new java.util.HashSet<>();
        for (Map<String, Object> d : list) ids.add(((Number) d.get("id")).longValue());
        Map<Long, String> worst = ids.isEmpty() ? Map.of() : worstSeverity(ids);
        for (Map<String, Object> d : list) {
            long id = ((Number) d.get("id")).longValue();
            if ("ONLINE".equals(d.get("status"))) online++; else offline++;
            if (Boolean.TRUE.equals(d.get("locked"))) locked++;
            String sev = worst.get(id);
            if ("CRITICAL".equals(sev)) critical++;
            else if (sev != null && !"INFO".equals(sev)) warning++;
        }
        Map<String, Object> c = new LinkedHashMap<>();
        c.put("total", list.size());
        c.put("online", online);
        c.put("offline", offline);
        c.put("locked", locked);
        c.put("warning", warning);
        c.put("critical", critical);
        return c;
    }

    private Map<Long, String> worstSeverity(Set<Long> ids) {
        List<Object> args = new java.util.ArrayList<>(ids);
        List<Map<String, Object>> rows = db.list("SELECT device_id, severity FROM alerts WHERE status <> 'RESOLVED' AND device_id IN "
                + com.lcms.server.common.Sql.in(ids.size()), args.toArray());
        List<String> order = List.of("INFO", "LOW", "MEDIUM", "HIGH", "CRITICAL");
        Map<Long, String> worst = new java.util.HashMap<>();
        for (Map<String, Object> r : rows) {
            long id = ((Number) r.get("deviceId")).longValue();
            String s = (String) r.get("severity");
            String cur = worst.get(id);
            if (cur == null || order.indexOf(s) > order.indexOf(cur)) worst.put(id, s);
        }
        return worst;
    }

    private List<Map<String, Object>> recentAlerts(AuthUser u, int limit) {
        Set<Long> allowed = perms.allowedDeviceIds(u);
        if (allowed == null) {
            return db.list("SELECT a.id, a.device_id, d.device_code, a.severity, a.title, a.message, a.status, a.created_at FROM alerts a "
                    + "JOIN devices d ON d.id = a.device_id ORDER BY a.created_at DESC, a.id DESC LIMIT ?", limit);
        }
        if (allowed.isEmpty()) return List.of();
        List<Object> args = new java.util.ArrayList<>(allowed);
        args.add(limit);
        return db.list("SELECT a.id, a.device_id, d.device_code, a.severity, a.title, a.message, a.status, a.created_at FROM alerts a "
                + "JOIN devices d ON d.id = a.device_id WHERE a.device_id IN " + com.lcms.server.common.Sql.in(allowed.size())
                + " ORDER BY a.created_at DESC, a.id DESC LIMIT ?", args.toArray());
    }

    public Map<String, Object> serverStatus() {
        Map<String, Object> s = new LinkedHashMap<>();
        s.put("status", "UP");
        s.put("time", Instant.now());
        s.put("uptimeSeconds", ManagementFactory.getRuntimeMXBean().getUptime() / 1000);
        s.put("tcpPort", tcp.port());
        s.put("connectedAgents", connections.size());
        s.put("javaVersion", System.getProperty("java.version"));
        Runtime rt = Runtime.getRuntime();
        s.put("heapUsedMb", (rt.totalMemory() - rt.freeMemory()) / (1024 * 1024));
        s.put("heapMaxMb", rt.maxMemory() / (1024 * 1024));
        return s;
    }
}
