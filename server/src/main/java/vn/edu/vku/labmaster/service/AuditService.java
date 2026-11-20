package vn.edu.vku.labmaster.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import vn.edu.vku.labmaster.entity.AuditLog;
import vn.edu.vku.labmaster.repository.AuditLogRepository;

/**
 * Nhật ký kiểm toán (docs/05 Mục 6). Action cố định: LOGIN, LOCK_SCREEN, UNLOCK_SCREEN, REBOOT, SHUTDOWN,
 * KILL_PROCESS, REMOTE_START, REMOTE_STOP, CREATE_EXAM, START_EXAM, END_EXAM, BROADCAST_START, BROADCAST_STOP,
 * SEND_MESSAGE; v1.3: WAKE_ON_LAN, CHANGE_PASSWORD, UPDATE_ALERT_RULE, ACK_ALERT; quản trị: xem docs/05 Mục 6.
 */
@Service
public class AuditService {

    private static final Logger log = LoggerFactory.getLogger(AuditService.class);

    private final AuditLogRepository repo;

    public AuditService(AuditLogRepository repo) {
        this.repo = repo;
    }

    /** Lỗi ghi nhật ký không được làm hỏng thao tác chính. */
    public void log(Integer userId, Integer computerId, String action, String details) {
        try {
            repo.save(new AuditLog(userId, computerId, action, details));
        } catch (Exception e) {
            log.error("Không ghi được audit {} (user={}, computer={}): {}", action, userId, computerId, e.toString());
        }
    }
}
