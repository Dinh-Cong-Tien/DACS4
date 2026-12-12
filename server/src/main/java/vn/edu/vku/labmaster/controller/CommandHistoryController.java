package vn.edu.vku.labmaster.controller;

import org.springframework.data.domain.PageRequest;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import vn.edu.vku.labmaster.controller.AuditController.AuditLogDto;
import vn.edu.vku.labmaster.repository.AuditLogRepository;
import vn.edu.vku.labmaster.repository.ComputerRepository;
import vn.edu.vku.labmaster.repository.UserRepository;
import vn.edu.vku.labmaster.security.AuthUser;

import java.util.List;

/** Lịch sử lệnh điều khiển (v1.3 – docs/03 Mục 5.2). Đọc từ audit_logs, chỉ các action là lệnh. */
@RestController
@RequestMapping("/api/v1/commands")
public class CommandHistoryController {

    /** Đúng chuỗi action mà Server ghi (CommandService, ComputerController, BroadcastController, ExamService). */
    public static final List<String> COMMAND_ACTIONS = List.of(
            "LOCK_SCREEN", "UNLOCK_SCREEN", "REBOOT", "SHUTDOWN", "SEND_MESSAGE", "WAKE_ON_LAN", "KILL_PROCESS",
            "REMOTE_START", "REMOTE_STOP", "BROADCAST_START", "BROADCAST_STOP", "START_EXAM", "END_EXAM",
            "CANCEL_POWER", "FAILSAFE_UNLOCK", // v1.7
            "LOGOFF", "LAUNCH", "SEND_FILE"); // v1.19

    private final AuditLogRepository logs;
    private final UserRepository users;
    private final ComputerRepository computers;

    public CommandHistoryController(AuditLogRepository logs, UserRepository users, ComputerRepository computers) {
        this.logs = logs;
        this.users = users;
        this.computers = computers;
    }

    /** ANY. ROLE_TEACHER chỉ thấy lệnh của chính mình; ROLE_ADMIN thấy tất cả. limit kẹp về 1–500. */
    @GetMapping("/history")
    public List<AuditLogDto> history(@RequestParam(required = false) Integer computerId,
                                     @RequestParam(defaultValue = "100") int limit,
                                     @RequestParam(defaultValue = "0") int page, // FT-12
                                     @AuthenticationPrincipal AuthUser user) {
        int n = Math.max(1, Math.min(limit, 500));
        Integer onlyUser = user.isAdmin() ? null : user.id();
        return AuditController.toDtos(logs.findCommands(COMMAND_ACTIONS, onlyUser, computerId, PageRequest.of(Math.max(0, page), n)),
                users, computers);
    }
}
