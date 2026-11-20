package vn.edu.vku.labmaster.controller;

import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import vn.edu.vku.labmaster.dto.ComputerDtos.CommandRequest;
import vn.edu.vku.labmaster.dto.ComputerDtos.CommandResult;
import vn.edu.vku.labmaster.dto.ComputerDtos.ComputerDto;
import vn.edu.vku.labmaster.dto.ComputerDtos.KillResult;
import vn.edu.vku.labmaster.dto.ComputerDtos.MetricHistory;
import vn.edu.vku.labmaster.dto.ComputerDtos.ProcessInfo;
import vn.edu.vku.labmaster.entity.Computer;
import vn.edu.vku.labmaster.security.AuthUser;
import vn.edu.vku.labmaster.security.RoomAccessService;
import vn.edu.vku.labmaster.service.AuditService;
import vn.edu.vku.labmaster.service.CommandService;
import vn.edu.vku.labmaster.service.ComputerService;
import vn.edu.vku.labmaster.service.MetricHistoryService;
import vn.edu.vku.labmaster.service.RemoteSessionManager;
import vn.edu.vku.labmaster.tcp.ClientSession;

import java.util.List;

@RestController
@RequestMapping("/api/v1/computers")
public class ComputerController {

    private final CommandService commands;
    private final ComputerService computers;
    private final RemoteSessionManager remote;
    private final AuditService audit;
    private final MetricHistoryService metricHistory;
    private final RoomAccessService access;

    public ComputerController(CommandService commands, ComputerService computers, RemoteSessionManager remote,
                              AuditService audit, MetricHistoryService metricHistory, RoomAccessService access) {
        this.access = access;
        this.commands = commands;
        this.computers = computers;
        this.remote = remote;
        this.audit = audit;
        this.metricHistory = metricHistory;
    }

    /** LOCK/UNLOCK/SEND_MESSAGE/WAKE_ON_LAN: ANY; REBOOT/SHUTDOWN: ADMIN (kiểm trong CommandService). */
    @PostMapping("/commands")
    public CommandResult command(@RequestBody CommandRequest req, @AuthenticationPrincipal AuthUser user) {
        return commands.dispatch(req, user);
    }

    /** Chi tiết 1 máy (v1.3 – docs/03 Mục 2.2a), ANY. Không tồn tại → 404. */
    @GetMapping("/{id}")
    public ComputerDto computer(@PathVariable Integer id, @AuthenticationPrincipal AuthUser user) {
        access.requireComputer(user, id);
        return computers.computer(id);
    }

    /** Lịch sử CPU/RAM/Disk (v1.3 – docs/03 Mục 2.8). range = 1h|6h|24h|7d (mặc định 1h). */
    @GetMapping("/{id}/metrics")
    public MetricHistory metrics(@PathVariable Integer id, @RequestParam(required = false) String range,
                                 @AuthenticationPrincipal AuthUser user) {
        access.requireComputer(user, id);
        return metricHistory.history(id, range);
    }

    @GetMapping("/{id}/processes")
    public List<ProcessInfo> processes(@PathVariable Integer id, @AuthenticationPrincipal AuthUser user) {
        access.requireComputer(user, id);
        return commands.processes(id);
    }

    @DeleteMapping("/{id}/processes/{pid}")
    @PreAuthorize("hasRole('ADMIN')")
    public KillResult kill(@PathVariable Integer id, @PathVariable long pid, @AuthenticationPrincipal AuthUser user) {
        access.requireComputer(user, id);
        return commands.kill(id, pid, user);
    }

    @PostMapping("/{id}/remote/start")
    public ResponseEntity<Void> remoteStart(@PathVariable Integer id,
                                            @RequestHeader(value = "X-Client-Id", required = false) String clientId,
                                            @AuthenticationPrincipal AuthUser user) {
        String cid = BroadcastController.requireClientId(clientId, user);
        Computer c = access.requireComputer(user, id); // 404 / 403 ROOM_FORBIDDEN
        ClientSession s = computers.requireOnline(c);
        // v1.5: ghi REMOTE_START cho MỖI người bắt đầu xem (minh bạch việc xem màn hình), không chỉ người đầu tiên
        if (remote.addViewer(cid, id, s, user.id())) audit.log(user.id(), id, "REMOTE_START", null);
        return ResponseEntity.noContent().build();
    }

    /** Luôn 204, kể cả máy offline – không để lại người xem "ma". */
    @PostMapping("/{id}/remote/stop")
    public ResponseEntity<Void> remoteStop(@PathVariable Integer id,
                                           @RequestHeader(value = "X-Client-Id", required = false) String clientId,
                                           @AuthenticationPrincipal AuthUser user) {
        String cid = BroadcastController.requireClientId(clientId, user);
        access.requireComputer(user, id);
        if (remote.removeViewer(cid, id)) audit.log(user.id(), id, "REMOTE_STOP", null);
        return ResponseEntity.noContent().build();
    }
}
