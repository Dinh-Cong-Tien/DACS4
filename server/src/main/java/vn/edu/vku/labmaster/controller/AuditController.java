package vn.edu.vku.labmaster.controller;

import org.springframework.data.domain.PageRequest;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import vn.edu.vku.labmaster.entity.AuditLog;
import vn.edu.vku.labmaster.entity.Computer;
import vn.edu.vku.labmaster.entity.User;
import vn.edu.vku.labmaster.repository.AuditLogRepository;
import vn.edu.vku.labmaster.repository.ComputerRepository;
import vn.edu.vku.labmaster.repository.UserRepository;

import java.time.LocalDateTime;
import java.util.*;
import java.util.function.Function;
import java.util.stream.Collectors;

@RestController
@RequestMapping("/api/v1/audit-logs")
public class AuditController {

    public record AuditLogDto(Long id, String username, String action, Integer targetComputerId,
                              String targetComputerName, String details, LocalDateTime createdAt) {}

    private final AuditLogRepository logs;
    private final UserRepository users;
    private final ComputerRepository computers;

    public AuditController(AuditLogRepository logs, UserRepository users, ComputerRepository computers) {
        this.logs = logs;
        this.users = users;
        this.computers = computers;
    }

    @GetMapping
    @PreAuthorize("hasRole('ADMIN')")
    public List<AuditLogDto> list(@RequestParam(defaultValue = "100") int limit,
                                  @RequestParam(defaultValue = "0") int page) { // FT-12: trang (0 = mới nhất)
        int n = Math.max(1, Math.min(limit, 1000));
        return toDtos(logs.findAllByOrderByCreatedAtDescIdDesc(PageRequest.of(Math.max(0, page), n)), users, computers);
    }

    /** Dùng chung với lịch sử lệnh (CommandHistoryController). user_id NULL → "system" (vd. hẹn giờ tự kết thúc ca thi). */
    static List<AuditLogDto> toDtos(List<AuditLog> rows, UserRepository users, ComputerRepository computers) {
        Set<Integer> uids = rows.stream().map(AuditLog::getUserId).filter(Objects::nonNull).collect(Collectors.toSet());
        Set<Integer> cids = rows.stream().map(AuditLog::getTargetComputerId).filter(Objects::nonNull).collect(Collectors.toSet());
        Map<Integer, String> names = users.findAllById(uids).stream()
                .collect(Collectors.toMap(User::getId, User::getUsername));
        Map<Integer, String> comps = computers.findAllById(cids).stream()
                .collect(Collectors.toMap(Computer::getId, Computer::getComputerName));
        return rows.stream().map(a -> new AuditLogDto(a.getId(),
                a.getUserId() == null ? "system" : names.getOrDefault(a.getUserId(), "#" + a.getUserId()),
                a.getAction(), a.getTargetComputerId(),
                a.getTargetComputerId() == null ? null : comps.get(a.getTargetComputerId()),
                a.getDetails(), a.getCreatedAt())).toList();
    }
}
