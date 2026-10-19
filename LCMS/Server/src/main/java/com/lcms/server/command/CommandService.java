package com.lcms.server.command;

import com.lcms.server.audit.AuditService;
import com.lcms.server.common.Db;
import com.lcms.server.common.Events;
import com.lcms.server.common.Hashes;
import com.lcms.server.config.SystemSettings;
import com.lcms.server.exception.ApiException;
import com.lcms.server.security.AuthUser;
import com.lcms.server.tcp.connection.ClientConnection;
import com.lcms.server.tcp.connection.ConnectionManager;
import com.lcms.server.tcp.protocol.Envelope;
import com.lcms.server.websocket.event.EventPublisher;
import com.lcms.server.websocket.event.EventType;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.context.event.EventListener;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

/**
 * Vòng đời command: CREATED → AUTHORIZED → SENT → RECEIVED → EXECUTING → SUCCESS | FAILED | TIMEOUT.
 * Mọi command đều thuộc một command_group; trạng thái nhóm: SUCCESS / PARTIAL_SUCCESS / FAILED / TIMEOUT.
 * Toàn bộ logic command nằm ở đây — tcp/ chỉ chuyển ACK vào onAck().
 */
@Service
public class CommandService {
    private static final Logger log = LoggerFactory.getLogger(CommandService.class);
    /** Command chỉ ADMIN được tạo. VIEW_SCREEN/STOP_VIEW do ScreenService kiểm tra quyền xem theo từng thiết bị. */
    private static final Set<String> ADMIN_ONLY = Set.of("LOCK", "UNLOCK", "CONTROL_REQUEST", "BROADCAST_START", "BROADCAST_STOP");
    private static final Set<String> AUDITED_GROUPS = Set.of("LOCK", "UNLOCK", "LOCK_ALL", "UNLOCK_ALL", "CONTROL_REQUEST", "BROADCAST_START", "BROADCAST_STOP");
    private static final Set<String> TERMINAL = Set.of("SUCCESS", "FAILED", "TIMEOUT");

    private final Db db;
    private final ConnectionManager connections;
    private final EventPublisher events;
    private final ApplicationEventPublisher spring;
    private final AuditService audit;
    private final SystemSettings settings;
    private final com.lcms.server.gui.SocketLogService socketLogs;

    public CommandService(Db db, ConnectionManager connections, EventPublisher events, ApplicationEventPublisher spring,
                          AuditService audit, SystemSettings settings, com.lcms.server.gui.SocketLogService socketLogs) {
        this.db = db;
        this.connections = connections;
        this.events = events;
        this.spring = spring;
        this.audit = audit;
        this.settings = settings;
        this.socketLogs = socketLogs;
    }

    /** Một mục tiêu của command nhóm. */
    public record Target(long deviceId, String deviceCode, boolean enabled) { }

    /**
     * Tạo group + command cho từng thiết bị rồi gửi qua TCP.
     * @param user         người yêu cầu (null = hệ thống, chỉ cho phép lệnh không thuộc nhóm ADMIN_ONLY)
     * @param groupType    ví dụ LOCK_ALL, LOCK, UNLOCK, VIEW_SCREEN...
     * @param deviceCmdType message type gửi tới Agent (LOCK, UNLOCK, VIEW_SCREEN, ...)
     */
    public Map<String, Object> dispatch(AuthUser user, String groupType, String scope, List<Target> targets, String deviceCmdType,
                                        Map<String, Object> payload, String ip) {
        if (ADMIN_ONLY.contains(deviceCmdType) && (user == null || !user.isAdmin())) {
            throw ApiException.forbidden("Chỉ ADMIN mới được thực hiện lệnh " + deviceCmdType);
        }
        if (targets == null || targets.isEmpty()) throw ApiException.badRequest("Không có thiết bị mục tiêu");

        long groupId = db.insert("INSERT INTO command_groups (user_id, command_type, scope, total, ip_address) VALUES (?,?,?,?,?)",
                user == null ? null : user.id(), groupType, trunc(scope, 80), targets.size(), ip);
        List<Map<String, Object>> results = new ArrayList<>();

        // Pha 1: tạo đủ mọi command (CREATED) để nhóm không bị chốt trạng thái sớm.
        List<String> ids = new ArrayList<>();
        for (Target t : targets) {
            String commandId = "cmd-" + Hashes.randomHex(8);
            ids.add(commandId);
            db.update("INSERT INTO commands (command_id, group_id, user_id, device_id, command_type) VALUES (?,?,?,?,?)",
                    commandId, groupId, user == null ? null : user.id(), t.deviceId(), deviceCmdType);
        }

        // Pha 2: cấp phép + gửi qua TCP.
        for (int i = 0; i < targets.size(); i++) {
            Target t = targets.get(i);
            String commandId = ids.get(i);
            if (!t.enabled()) {
                finish(commandId, "FAILED", "Thiết bị đang bị vô hiệu hóa", "DEVICE_DISABLED");
            } else {
                db.update("UPDATE commands SET status = 'AUTHORIZED' WHERE command_id = ?", commandId);
                ClientConnection c = connections.get(t.deviceId());
                if (c == null) {
                    finish(commandId, "FAILED", "Thiết bị đang offline", "DEVICE_OFFLINE");
                } else {
                    Envelope env = Envelope.of(deviceCmdType, t.deviceCode(), commandId, payload == null ? new LinkedHashMap<>() : new LinkedHashMap<>(payload));
                    if (c.send(env)) {
                        db.update("UPDATE commands SET status = 'SENT', sent_at = now() WHERE command_id = ? AND status = 'AUTHORIZED'", commandId);
                        socketLogs.log("CMD-SEND", "Đã gửi lệnh " + deviceCmdType + " tới " + t.deviceCode() + " [" + commandId + "]");
                    } else {
                        finish(commandId, "FAILED", "Không gửi được tới Agent", "SEND_FAILED");
                    }
                }
            }
            Map<String, Object> row = db.one("SELECT command_id, device_id, status FROM commands WHERE command_id = ?", commandId);
            row.put("deviceCode", t.deviceCode());
            results.add(row);
        }
        refreshGroup(groupId);
        Map<String, Object> out = group(groupId);
        out.put("results", results);
        return out;
    }

    /** Tiện ích cho lệnh một thiết bị. */
    public Map<String, Object> dispatchOne(AuthUser user, String type, Target target, Map<String, Object> payload, String ip) {
        return dispatch(user, type, "DEVICE:" + target.deviceCode(), List.of(target), type, payload, ip);
    }

    // ---------- ACK từ Agent ----------
    public void onAck(long deviceId, Envelope e) {
        String commandId = e.commandId();
        if (commandId == null) return;
        String status = e.str("status", "");
        socketLogs.log("CMD-ACK", "Phản hồi ACK từ thiết bị #" + deviceId + " [" + commandId + "]: " + status + " (" + e.str("message", "") + ")");
        // chỉ chấp nhận ACK cho command của chính thiết bị này
        Map<String, Object> cmd = db.one("SELECT status FROM commands WHERE command_id = ? AND device_id = ?", commandId, deviceId);
        if (cmd == null || TERMINAL.contains((String) cmd.get("status"))) return;
        switch (status) {
            case "RECEIVED" -> db.update("UPDATE commands SET status = 'RECEIVED' WHERE command_id = ? AND status IN ('SENT','AUTHORIZED')", commandId);
            case "EXECUTING" -> db.update("UPDATE commands SET status = 'EXECUTING' WHERE command_id = ? AND status IN ('SENT','RECEIVED')", commandId);
            case "SUCCESS", "FAILED" -> finish(commandId, status, e.str("message", null), e.str("errorCode", null));
            default -> log.debug("ACK status lạ: {}", status);
        }
        if (!TERMINAL.contains(status)) publishProgress(commandId);
    }

    /** Đưa command về trạng thái cuối (idempotent), ghi kết quả, cập nhật group, phát sự kiện. */
    public void finish(String commandId, String status, String message, String errorCode) {
        Map<String, Object> c = db.one(
                "UPDATE commands SET status = ?, completed_at = now() WHERE command_id = ? AND status NOT IN ('SUCCESS','FAILED','TIMEOUT') "
                        + "RETURNING device_id, group_id, command_type, user_id", status, commandId);
        if (c == null) return;
        long deviceId = ((Number) c.get("deviceId")).longValue();
        Long groupId = c.get("groupId") == null ? null : ((Number) c.get("groupId")).longValue();
        Long userId = c.get("userId") == null ? null : ((Number) c.get("userId")).longValue();
        db.update("INSERT INTO command_results (command_id, device_id, status, result_message, error_code) VALUES (?,?,?,?,?)",
                commandId, deviceId, status, trunc(message, 500), errorCode);
        String code = db.scalar("SELECT device_code FROM devices WHERE id = ?", String.class, deviceId);

        spring.publishEvent(new Events.CommandCompleted(commandId, groupId, deviceId, code, (String) c.get("commandType"), status, message, errorCode, userId));

        Map<String, Object> ev = new LinkedHashMap<>();
        ev.put("commandId", commandId);
        ev.put("groupId", groupId);
        ev.put("deviceId", deviceId);
        ev.put("deviceCode", code);
        ev.put("type", c.get("commandType"));
        ev.put("status", status);
        ev.put("message", message);
        ev.put("errorCode", errorCode);
        events.toAdmins(EventType.COMMAND_RESULT, ev);
        if (groupId != null) refreshGroup(groupId);
    }

    private void publishProgress(String commandId) {
        Map<String, Object> c = db.one("SELECT c.command_id, c.group_id, c.device_id, d.device_code, c.command_type AS type, c.status FROM commands c JOIN devices d ON d.id = c.device_id WHERE c.command_id = ?", commandId);
        if (c != null) events.toAdmins(EventType.COMMAND_RESULT, c);
    }

    /** Tính lại trạng thái nhóm. Không bao giờ báo SUCCESS nếu còn target thất bại. */
    void refreshGroup(long groupId) {
        Map<String, Object> counts = db.one(
                "SELECT COUNT(*) AS total, COUNT(*) FILTER (WHERE status = 'SUCCESS') AS ok, COUNT(*) FILTER (WHERE status = 'FAILED') AS failed, "
                        + "COUNT(*) FILTER (WHERE status = 'TIMEOUT') AS timeout, COUNT(*) FILTER (WHERE status NOT IN ('SUCCESS','FAILED','TIMEOUT')) AS pending "
                        + "FROM commands WHERE group_id = ?", groupId);
        long ok = n(counts.get("ok")), failed = n(counts.get("failed")), timeout = n(counts.get("timeout")), pending = n(counts.get("pending"));
        if (pending > 0) return;
        String status;
        if (failed == 0 && timeout == 0) status = "SUCCESS";
        else if (ok > 0) status = "PARTIAL_SUCCESS";
        else if (failed > 0) status = "FAILED";
        else status = "TIMEOUT";
        int changed = db.update("UPDATE command_groups SET status = ?, completed_at = now() WHERE id = ? AND status = 'PENDING'", status, groupId);
        if (changed == 0) return;
        Map<String, Object> g = group(groupId);
        g.put("success", ok);
        g.put("failed", failed);
        g.put("timeout", timeout);
        events.toAdmins(EventType.COMMAND_RESULT, withGroupFlag(g));
        String type = (String) g.get("commandType");
        if (AUDITED_GROUPS.contains(type)) {
            Long uid = g.get("userId") == null ? null : ((Number) g.get("userId")).longValue();
            String uname = uid == null ? "system" : db.scalar("SELECT username FROM users WHERE id = ?", String.class, uid);
            audit.log(uid, uname, type, "GROUP", (String) g.get("scope"), status, (String) g.get("ipAddress"),
                    "Thành công " + ok + "/" + g.get("total") + (failed > 0 ? ", thất bại " + failed : "") + (timeout > 0 ? ", timeout " + timeout : ""));
        }
    }

    private static Map<String, Object> withGroupFlag(Map<String, Object> g) {
        Map<String, Object> m = new LinkedHashMap<>(g);
        m.put("group", true);
        m.put("groupId", g.get("id"));
        m.put("status", g.get("status"));
        return m;
    }

    @EventListener
    public void onDeviceOffline(Events.DeviceOffline e) {
        for (Map<String, Object> c : db.list("SELECT command_id FROM commands WHERE device_id = ? AND status IN ('SENT','RECEIVED','EXECUTING')", e.deviceId())) {
            finish((String) c.get("commandId"), "FAILED", "Agent mất kết nối khi đang thực hiện", "DEVICE_DISCONNECTED");
        }
    }

    /** Command SENT/RECEIVED/EXECUTING quá lâu → TIMEOUT. */
    @Scheduled(fixedDelay = 2000, initialDelay = 5000)
    public void sweepTimeouts() {
        try {
            int sec = settings.getInt("command.timeout.seconds", 15);
            for (Map<String, Object> c : db.list(
                    "SELECT command_id FROM commands WHERE status IN ('SENT','RECEIVED','EXECUTING') AND sent_at < now() - make_interval(secs => ?)", sec)) {
                finish((String) c.get("commandId"), "TIMEOUT", "Agent không phản hồi trong " + sec + " giây", "TIMEOUT");
            }
        } catch (Exception e) {
            log.warn("Sweep timeout lỗi: {}", e.getMessage());
        }
    }

    // ---------- truy vấn ----------
    public Map<String, Object> group(long id) {
        Map<String, Object> g = db.one("SELECT id, user_id, command_type, scope, status, total, ip_address, created_at, completed_at FROM command_groups WHERE id = ?", id);
        if (g == null) throw ApiException.notFound("Không tìm thấy nhóm lệnh");
        return g;
    }

    public Map<String, Object> groupDetail(long id) {
        Map<String, Object> g = group(id);
        g.put("commands", db.list(
                "SELECT c.command_id, c.device_id, d.device_code, c.command_type, c.status, c.created_at, c.sent_at, c.completed_at, r.result_message, r.error_code "
                        + "FROM commands c JOIN devices d ON d.id = c.device_id LEFT JOIN command_results r ON r.command_id = c.command_id "
                        + "WHERE c.group_id = ? ORDER BY d.device_code", id));
        return g;
    }

    public List<Map<String, Object>> recentGroups(int limit) {
        return db.list("SELECT g.id, g.command_type, g.scope, g.status, g.total, g.created_at, g.completed_at, u.username, "
                + "s.success_count, s.failed_count, s.timeout_count FROM command_groups g LEFT JOIN users u ON u.id = g.user_id "
                + "LEFT JOIN v_group_command_summary s ON s.group_id = g.id ORDER BY g.created_at DESC, g.id DESC LIMIT ?", limit);
    }

    public List<Map<String, Object>> recentCommands(int limit) {
        return db.list("SELECT c.command_id, c.group_id, d.device_code, c.command_type, c.status, u.username, c.created_at, c.sent_at, c.completed_at, "
                + "r.result_message, r.error_code FROM commands c JOIN devices d ON d.id = c.device_id LEFT JOIN users u ON u.id = c.user_id "
                + "LEFT JOIN command_results r ON r.command_id = c.command_id ORDER BY c.created_at DESC, c.id DESC LIMIT ?", limit);
    }

    private static long n(Object o) { return o instanceof Number x ? x.longValue() : 0; }

    private static String trunc(String s, int max) { return s == null ? null : (s.length() <= max ? s : s.substring(0, max)); }
}
