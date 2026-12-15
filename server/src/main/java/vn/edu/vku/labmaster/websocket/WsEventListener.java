package vn.edu.vku.labmaster.websocket;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.event.EventListener;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.messaging.SessionConnectEvent;
import org.springframework.web.socket.messaging.SessionDisconnectEvent;
import vn.edu.vku.labmaster.security.StompAuthInterceptor;
import vn.edu.vku.labmaster.security.StompSessionUsers;
import vn.edu.vku.labmaster.service.BroadcastService;
import vn.edu.vku.labmaster.service.RemoteSessionManager;
import vn.edu.vku.labmaster.service.ThumbnailService;

import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * clientId → stompSessionId MỚI NHẤT. Sự kiện ngắt muộn của session cũ (Admin đã nối lại) không được xóa
 * người xem vừa đăng ký lại → chỉ dọn khi remove(clientId, sessionId) trả true (docs/05 Mục 3).
 */
@Component
public class WsEventListener {

    private static final Logger log = LoggerFactory.getLogger(WsEventListener.class);

    private final ConcurrentHashMap<String, String> clientSessions = new ConcurrentHashMap<>();
    private final RemoteSessionManager remote;
    private final BroadcastService broadcast;
    private final ThumbnailService thumbnails;
    private final StompSessionUsers sessionUsers;
    private vn.edu.vku.labmaster.service.PresenceService presence;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    public void setPresenceService(vn.edu.vku.labmaster.service.PresenceService presence) {
        this.presence = presence;
    }

    public WsEventListener(RemoteSessionManager remote, BroadcastService broadcast, ThumbnailService thumbnails,
                           StompSessionUsers sessionUsers) {
        this.sessionUsers = sessionUsers;
        this.remote = remote;
        this.broadcast = broadcast;
        this.thumbnails = thumbnails;
    }

    /** SessionConnectEvent mang chính frame CONNECT (đã qua StompAuthInterceptor). */
    @EventListener
    public void onConnect(SessionConnectEvent event) {
        StompHeaderAccessor acc = StompHeaderAccessor.wrap(event.getMessage());
        String clientId = clientId(acc);
        String sessionId = acc.getSessionId();
        if (presence != null) {
            // v1.21: chỉ session đã xác thực (có trong sessionUsers) mới tính là "trực tuyến"
            Map<String, Object> attrs = acc.getSessionAttributes();
            Object ua = attrs == null ? null : attrs.get(vn.edu.vku.labmaster.service.PresenceService.USER_AGENT_ATTR);
            presence.connected(sessionId, sessionUsers.get(sessionId), ua == null ? null : ua.toString());
        }
        if (clientId == null || sessionId == null) return;
        clientSessions.put(clientId, sessionId);
        broadcast.onClientConnected(clientId);
        log.debug("STOMP CONNECT clientId={} session={}", clientId, sessionId);
    }

    @EventListener
    public void onDisconnect(SessionDisconnectEvent event) {
        StompHeaderAccessor acc = StompHeaderAccessor.wrap(event.getMessage());
        String clientId = clientId(acc);
        String sessionId = event.getSessionId();
        sessionUsers.remove(sessionId); // v1.5: session đã đóng → không còn frame nào được gửi cho nó
        if (presence != null) presence.disconnected(sessionId);
        if (clientId == null || sessionId == null) return;
        if (clientSessions.remove(clientId, sessionId)) {
            remote.removeClient(clientId);
            thumbnails.removeClient(clientId);
            broadcast.onClientDisconnected(clientId);
            log.debug("STOMP DISCONNECT clientId={} session={}", clientId, sessionId);
        }
    }

    private static String clientId(StompHeaderAccessor acc) {
        Map<String, Object> attrs = acc.getSessionAttributes();
        Object v = attrs == null ? null : attrs.get(StompAuthInterceptor.CLIENT_ID_ATTR);
        // v1.5: chỉ tin mã đã gắn người dùng lúc CONNECT; không đọc lại header thô (chưa gắn userId).
        return v == null ? null : v.toString();
    }
}
