package vn.edu.vku.labmaster.websocket;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.messaging.Message;
import org.springframework.messaging.handler.annotation.DestinationVariable;
import org.springframework.messaging.handler.annotation.MessageMapping;
import org.springframework.messaging.simp.SimpMessageHeaderAccessor;
import org.springframework.stereotype.Controller;
import vn.edu.vku.labmaster.security.RoomAccessService;
import vn.edu.vku.labmaster.security.StompAuthInterceptor;
import vn.edu.vku.labmaster.security.StompSessionUsers;
import vn.edu.vku.labmaster.service.RemoteSessionManager;
import vn.edu.vku.labmaster.tcp.ClientSession;
import vn.edu.vku.labmaster.tcp.Opcode;
import vn.edu.vku.labmaster.tcp.SessionRegistry;

import java.util.Map;

/**
 * /app/remote/{computerId}/input → chuyển NGUYÊN VĂN JSON qua TCP INPUT_EVENT (0x0013).
 * v1.5: chỉ chuyển khi (1) user của session STOMP còn tồn tại và được phân công phòng HIỆN TẠI của máy, và (2) chính
 * clientId của session này đang mở phiên remote với máy đó dưới cùng user (RemoteSessionManager). Sai → bỏ + WARN.
 */
@Controller
public class RemoteInputController {

    private static final Logger log = LoggerFactory.getLogger(RemoteInputController.class);

    private final SessionRegistry registry;
    private final RemoteSessionManager remote;
    private final RoomAccessService access;
    private final StompSessionUsers sessionUsers;

    public RemoteInputController(SessionRegistry registry, RemoteSessionManager remote, RoomAccessService access,
                                 StompSessionUsers sessionUsers) {
        this.registry = registry;
        this.remote = remote;
        this.access = access;
        this.sessionUsers = sessionUsers;
    }

    @MessageMapping("/remote/{computerId}/input")
    public void input(@DestinationVariable Integer computerId, Message<byte[]> message, SimpMessageHeaderAccessor headers) {
        byte[] body = message.getPayload();
        if (body == null || body.length == 0 || body.length > 4096) return;
        Integer userId = sessionUsers.get(headers.getSessionId());
        Map<String, Object> attrs = headers.getSessionAttributes();
        Object clientId = attrs == null ? null : attrs.get(StompAuthInterceptor.CLIENT_ID_ATTR);
        ClientSession s = registry.get(computerId);
        if (s == null) return; // máy offline
        if (userId == null || !access.canAccessRoom(userId, s.roomId())) {
            log.warn("INPUT_EVENT bị từ chối: user {} không được phân công phòng {} của máy #{}", userId, s.roomId(), computerId);
            return;
        }
        Integer owner = clientId == null ? null : remote.viewerUser(clientId.toString(), computerId);
        if (owner == null || !owner.equals(userId)) {
            log.warn("INPUT_EVENT bị từ chối: user {} (client {}) không mở phiên remote với máy #{}", userId, clientId, computerId);
            return;
        }
        s.send(Opcode.INPUT_EVENT, body);
    }
}
