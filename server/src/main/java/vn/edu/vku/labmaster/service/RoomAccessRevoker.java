package vn.edu.vku.labmaster.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;
import vn.edu.vku.labmaster.security.RoomAccessService;
import vn.edu.vku.labmaster.security.RoomAccessService.RoomAccessChangedEvent;
import vn.edu.vku.labmaster.tcp.ClientSession;
import vn.edu.vku.labmaster.tcp.SessionRegistry;

/**
 * Thu hồi quyền CHỦ ĐỘNG (v1.5 – docs/07 Mục 6.4): khi phân công / role / user / phòng / phòng của máy thay đổi,
 * dừng ngay các phiên Remote, lưới màn hình và buổi phát bài giảng mà chủ của chúng không còn được phép – cùng đường
 * dừng như khi Admin ngắt WebSocket. Frame STOMP còn sót đã bị {@code RoomOutboundInterceptor} chặn ở chiều ra.
 *
 * <p>Kiểm tra lại TOÀN BỘ người xem (vài chục phần tử) thay vì chỉ user bị đổi: đơn giản và đúng cả khi xóa phòng /
 * chuyển máy (ảnh hưởng nhiều user).
 */
@Component
public class RoomAccessRevoker {

    private static final Logger log = LoggerFactory.getLogger(RoomAccessRevoker.class);

    private final RoomAccessService access;
    private final RemoteSessionManager remote;
    private final ThumbnailService thumbnails;
    private final BroadcastService broadcast;
    private final SessionRegistry registry;
    private final AuditService audit;

    public RoomAccessRevoker(RoomAccessService access, RemoteSessionManager remote, ThumbnailService thumbnails,
                             BroadcastService broadcast, SessionRegistry registry, AuditService audit) {
        this.access = access;
        this.remote = remote;
        this.thumbnails = thumbnails;
        this.broadcast = broadcast;
        this.registry = registry;
        this.audit = audit;
    }

    @EventListener
    public void onChanged(RoomAccessChangedEvent e) {
        revokeAll(e.reason());
    }

    public void revokeAll(String reason) {
        // Remote: phòng HIỆN TẠI của máy (phiên TCP đã bind lại khi đổi phòng; máy offline → đọc DB)
        var stopped = remote.revokeIf((userId, computerId) -> {
            ClientSession s = registry.get(computerId);
            Integer roomId = s != null && s.roomId() != null ? s.roomId() : null;
            return roomId != null ? access.canAccessRoom(userId, roomId) : access.canAccessComputer(userId, computerId);
        });
        for (RemoteSessionManager.Viewer v : stopped) {
            audit.log(v.userId() != null && v.userId() > 0 ? v.userId() : null, v.computerId(), "REMOTE_STOP", "REVOKED");
            log.warn("Thu hồi quyền ({}): dừng Remote máy #{} của user {}", reason, v.computerId(), v.userId());
        }
        int thumbs = thumbnails.revokeIf(access::canAccessRoom);
        boolean bc = broadcast.revokeIfOwnerLostAccess();
        if (!stopped.isEmpty() || thumbs > 0 || bc) {
            log.info("Thu hồi quyền ({}): {} phiên Remote, {} lưới giám sát, buổi phát {}", reason, stopped.size(), thumbs,
                    bc ? "đã dừng" : "không đổi");
        }
    }
}
