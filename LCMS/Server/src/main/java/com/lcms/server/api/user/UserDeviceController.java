package com.lcms.server.api.user;

import com.lcms.server.audit.AuditService;
import com.lcms.server.command.CommandService;
import com.lcms.server.common.Check;
import com.lcms.server.common.ClientIp;
import com.lcms.server.device.DeviceService;
import com.lcms.server.monitoring.MonitoringService;
import com.lcms.server.process.ProcessService;
import com.lcms.server.room.RoomService;
import com.lcms.server.security.AuthInterceptor;
import com.lcms.server.security.AuthUser;
import com.lcms.server.security.PermissionService;
import com.lcms.server.tcp.connection.ConnectionManager;
import jakarta.servlet.http.HttpServletRequest;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * Thiết bị / điều khiển phòng máy / giám sát dành cho Giáo viên (TEACHER) và Sinh viên (STUDENT).
 * Mọi truy vấn và hành động đều được kiểm tra phân quyền độc lập tại backend.
 */
@RestController
@RequestMapping("/api")
public class UserDeviceController {
    private final DeviceService devices;
    private final MonitoringService monitoring;
    private final ProcessService processes;
    private final RoomService rooms;
    private final PermissionService perms;
    private final AuditService audit;
    private final CommandService commands;
    private final ConnectionManager connections;

    public UserDeviceController(DeviceService devices, MonitoringService monitoring, ProcessService processes, RoomService rooms,
                                PermissionService perms, AuditService audit, CommandService commands, ConnectionManager connections) {
        this.devices = devices;
        this.monitoring = monitoring;
        this.processes = processes;
        this.rooms = rooms;
        this.perms = perms;
        this.audit = audit;
        this.commands = commands;
        this.connections = connections;
    }

    @GetMapping("/devices")
    public List<Map<String, Object>> list(@RequestAttribute(AuthInterceptor.ATTR) AuthUser me, @RequestParam(required = false) String q,
                                          @RequestParam(required = false) String status, @RequestParam(required = false) Long roomId) {
        List<Map<String, Object>> list = devices.list(me, q, status, roomId);
        java.util.Set<Long> screen = perms.screenDeviceIds(me);
        for (Map<String, Object> d : list) {
            long devId = ((Number) d.get("id")).longValue();
            d.put("canViewScreen", screen == null || screen.contains(devId));
            d.put("isOnline", connections.isOnline(devId));
        }
        return list;
    }

    @GetMapping("/devices/{id}")
    public Map<String, Object> get(@RequestAttribute(AuthInterceptor.ATTR) AuthUser me, @PathVariable long id) {
        Map<String, Object> d = devices.get(me, id);
        d.put("canViewScreen", perms.canViewScreen(me, id));
        d.put("isOnline", connections.isOnline(id));
        return d;
    }

    /** Ghi nhận người dùng đã mở trang chi tiết thiết bị (audit VIEW_DEVICE). */
    @PostMapping("/devices/{id}/viewed")
    public Map<String, Object> viewed(@RequestAttribute(AuthInterceptor.ATTR) AuthUser me, @PathVariable long id, HttpServletRequest req) {
        Map<String, Object> d = devices.get(me, id);
        audit.log(me, "VIEW_DEVICE", "DEVICE", (String) d.get("deviceCode"), "SUCCESS", ClientIp.of(req), null);
        return Map.of("ok", true);
    }

    @GetMapping("/devices/{id}/metrics")
    public List<Map<String, Object>> metrics(@RequestAttribute(AuthInterceptor.ATTR) AuthUser me, @PathVariable long id,
                                             @RequestParam(required = false) Integer minutes, @RequestParam(required = false) Integer limit) {
        perms.requireDevice(me, id);
        return monitoring.history(id, Check.clamp(minutes, 30, 1, 1440), Check.clamp(limit, 360, 10, 1000));
    }

    @GetMapping("/devices/{id}/processes")
    public Map<String, Object> processes(@RequestAttribute(AuthInterceptor.ATTR) AuthUser me, @PathVariable long id,
                                         @RequestParam(required = false) String sort, @RequestParam(required = false) Boolean desc,
                                         @RequestParam(required = false) String q, @RequestParam(required = false) Integer limit) {
        perms.requireDevice(me, id);
        return processes.list(id, sort == null ? "cpu_usage" : sort, desc == null || desc, q, Check.clamp(limit, 100, 1, 300));
    }

    @GetMapping("/rooms")
    public List<Map<String, Object>> rooms(@RequestAttribute(AuthInterceptor.ATTR) AuthUser me) {
        return rooms.listFor(me);
    }

    // ========== CÁC LỆNH ĐIỀU KHIỂN DÀNH CHO GIÁO VIÊN TRONG PHÒNG HỌC ==========

    @PostMapping("/devices/{id}/lock")
    public Map<String, Object> lockDevice(@RequestAttribute(AuthInterceptor.ATTR) AuthUser me, @PathVariable long id,
                                          @RequestBody(required = false) Map<String, Object> body, HttpServletRequest req) {
        perms.requireDevice(me, id);
        Map<String, Object> d = devices.get(me, id);
        String msg = body != null && body.containsKey("message") ? String.valueOf(body.get("message")) : "Máy đang được Giáo viên khóa";
        return commands.dispatchOne(me, "LOCK", new CommandService.Target(id, (String) d.get("deviceCode"), true), Map.of("message", msg), ClientIp.of(req));
    }

    @PostMapping("/devices/{id}/unlock")
    public Map<String, Object> unlockDevice(@RequestAttribute(AuthInterceptor.ATTR) AuthUser me, @PathVariable long id, HttpServletRequest req) {
        perms.requireDevice(me, id);
        Map<String, Object> d = devices.get(me, id);
        return commands.dispatchOne(me, "UNLOCK", new CommandService.Target(id, (String) d.get("deviceCode"), true), Map.of("reason", "Giáo viên mở khóa"), ClientIp.of(req));
    }

    @PostMapping("/devices/{id}/message")
    public Map<String, Object> sendMessage(@RequestAttribute(AuthInterceptor.ATTR) AuthUser me, @PathVariable long id,
                                           @RequestBody Map<String, Object> body, HttpServletRequest req) {
        perms.requireDevice(me, id);
        Map<String, Object> d = devices.get(me, id);
        String msg = String.valueOf(body.getOrDefault("message", ""));
        return commands.dispatchOne(me, "MESSAGE", new CommandService.Target(id, (String) d.get("deviceCode"), true), Map.of("message", msg, "text", msg), ClientIp.of(req));
    }

    @PostMapping("/devices/{id}/reboot")
    public Map<String, Object> rebootDevice(@RequestAttribute(AuthInterceptor.ATTR) AuthUser me, @PathVariable long id, HttpServletRequest req) {
        perms.requireDevice(me, id);
        Map<String, Object> d = devices.get(me, id);
        return commands.dispatchOne(me, "REBOOT", new CommandService.Target(id, (String) d.get("deviceCode"), true), Map.of(), ClientIp.of(req));
    }

    @PostMapping("/devices/{id}/shutdown")
    public Map<String, Object> shutdownDevice(@RequestAttribute(AuthInterceptor.ATTR) AuthUser me, @PathVariable long id, HttpServletRequest req) {
        perms.requireDevice(me, id);
        Map<String, Object> d = devices.get(me, id);
        return commands.dispatchOne(me, "SHUTDOWN", new CommandService.Target(id, (String) d.get("deviceCode"), true), Map.of(), ClientIp.of(req));
    }

    @PostMapping("/rooms/{id}/lock")
    public Map<String, Object> lockRoom(@RequestAttribute(AuthInterceptor.ATTR) AuthUser me, @PathVariable long id,
                                        @RequestBody(required = false) Map<String, Object> body, HttpServletRequest req) {
        List<Map<String, Object>> devs = devices.list(me, null, null, id);
        List<CommandService.Target> targets = new ArrayList<>();
        for (Map<String, Object> d : devs) {
            targets.add(new CommandService.Target(((Number) d.get("id")).longValue(), (String) d.get("deviceCode"), true));
        }
        String msg = body != null && body.containsKey("message") ? String.valueOf(body.get("message")) : "Giáo viên yêu cầu tập trung nghe giảng";
        return commands.dispatch(me, "LOCK_ROOM", "ROOM", targets, "LOCK", Map.of("message", msg), ClientIp.of(req));
    }

    @PostMapping("/rooms/{id}/unlock")
    public Map<String, Object> unlockRoom(@RequestAttribute(AuthInterceptor.ATTR) AuthUser me, @PathVariable long id, HttpServletRequest req) {
        List<Map<String, Object>> devs = devices.list(me, null, null, id);
        List<CommandService.Target> targets = new ArrayList<>();
        for (Map<String, Object> d : devs) {
            targets.add(new CommandService.Target(((Number) d.get("id")).longValue(), (String) d.get("deviceCode"), true));
        }
        return commands.dispatch(me, "UNLOCK_ROOM", "ROOM", targets, "UNLOCK", Map.of("reason", "Giáo viên mở khóa toàn bộ"), ClientIp.of(req));
    }

    @PostMapping("/rooms/{id}/message")
    public Map<String, Object> messageRoom(@RequestAttribute(AuthInterceptor.ATTR) AuthUser me, @PathVariable long id,
                                           @RequestBody Map<String, Object> body, HttpServletRequest req) {
        List<Map<String, Object>> devs = devices.list(me, null, null, id);
        List<CommandService.Target> targets = new ArrayList<>();
        for (Map<String, Object> d : devs) {
            targets.add(new CommandService.Target(((Number) d.get("id")).longValue(), (String) d.get("deviceCode"), true));
        }
        String msg = String.valueOf(body.getOrDefault("message", ""));
        return commands.dispatch(me, "ROOM_MESSAGE", "ROOM", targets, "MESSAGE", Map.of("message", msg, "text", msg), ClientIp.of(req));
    }

    @PostMapping("/rooms/{id}/reboot")
    public Map<String, Object> rebootRoom(@RequestAttribute(AuthInterceptor.ATTR) AuthUser me, @PathVariable long id, HttpServletRequest req) {
        List<Map<String, Object>> devs = devices.list(me, null, null, id);
        List<CommandService.Target> targets = new ArrayList<>();
        for (Map<String, Object> d : devs) {
            targets.add(new CommandService.Target(((Number) d.get("id")).longValue(), (String) d.get("deviceCode"), true));
        }
        return commands.dispatch(me, "REBOOT_ROOM", "ROOM", targets, "REBOOT", Map.of(), ClientIp.of(req));
    }

    @PostMapping("/rooms/{id}/shutdown")
    public Map<String, Object> shutdownRoom(@RequestAttribute(AuthInterceptor.ATTR) AuthUser me, @PathVariable long id, HttpServletRequest req) {
        List<Map<String, Object>> devs = devices.list(me, null, null, id);
        List<CommandService.Target> targets = new ArrayList<>();
        for (Map<String, Object> d : devs) {
            targets.add(new CommandService.Target(((Number) d.get("id")).longValue(), (String) d.get("deviceCode"), true));
        }
        return commands.dispatch(me, "SHUTDOWN_ROOM", "ROOM", targets, "SHUTDOWN", Map.of(), ClientIp.of(req));
    }

    // ========== CỔNG TƯƠNG TÁC DÀNH CHO SINH VIÊN (STUDENT) ==========

    @PostMapping("/student/raise-hand")
    public Map<String, Object> raiseHand(@RequestAttribute(AuthInterceptor.ATTR) AuthUser me,
                                         @RequestBody(required = false) Map<String, Object> body, HttpServletRequest req) {
        String note = body != null && body.containsKey("note") ? String.valueOf(body.get("note")) : "Sinh viên cần trợ giúp kỹ thuật";
        audit.log(me, "STUDENT_RAISE_HAND", "STUDENT", me.username(), "SUCCESS", ClientIp.of(req), note);
        return Map.of("success", true, "message", "Đã gửi tín hiệu giơ tay / trợ giúp tới Giảng viên phụ trách!");
    }
}
