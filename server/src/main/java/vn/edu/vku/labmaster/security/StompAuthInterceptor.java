package vn.edu.vku.labmaster.security;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.messaging.Message;
import org.springframework.messaging.MessageChannel;
import org.springframework.messaging.MessagingException;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.ChannelInterceptor;
import org.springframework.messaging.support.MessageHeaderAccessor;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Component;

import java.security.Principal;
import java.util.Map;

/**
 * Lớp inbound của STOMP:
 * <ul>
 *   <li>CONNECT/STOMP: kiểm JWT; đọc header clientId NGAY Ở ĐÂY (không phải ở SessionConnectedEvent – message của sự
 *   kiện đó là CONNECT_ACK, không có header gốc) và lưu vào session attributes; ghi sessionId → userId
 *   ({@link StompSessionUsers}) cho bộ lọc chiều ra. Thiếu/sai → từ chối.</li>
 *   <li>SUBSCRIBE (v1.5): chỉ destination thuộc danh sách trắng {@link StompDestinations}; topic theo phòng / máy /
 *   ca thi phải được phân công phòng tương ứng ({@link RoomAccessService}); khác → {@code FORBIDDEN}.</li>
 *   <li>SEND (v1.5): chỉ tới {@code /app/remote/{id}/input} (client KHÔNG được SEND thẳng vào {@code /topic/**} – nếu
 *   không, SimpleBroker phát lại cho mọi người và header phòng do client tự đặt sẽ lọt qua bộ lọc chiều ra).</li>
 * </ul>
 * Không phụ thuộc bean nào của cấu hình broker (JwtService, RoomAccessService, StompSessionUsers) → không tạo vòng.
 */
@Component
public class StompAuthInterceptor implements ChannelInterceptor {

    private static final Logger log = LoggerFactory.getLogger(StompAuthInterceptor.class);

    public static final String CLIENT_ID_ATTR = "clientId";

    /** Mã client gắn với người dùng (v1.5): {@code u<userId>:<clientId>}. Dùng chung cho REST (X-Client-Id) và STOMP. */
    public static String scopedClientId(Integer userId, String rawClientId) {
        return "u" + userId + ":" + rawClientId.trim();
    }

    private final JwtService jwt;
    private final RoomAccessService access;
    private final StompSessionUsers sessionUsers;

    public StompAuthInterceptor(JwtService jwt, RoomAccessService access, StompSessionUsers sessionUsers) {
        this.jwt = jwt;
        this.access = access;
        this.sessionUsers = sessionUsers;
    }

    @Override
    public Message<?> preSend(Message<?> message, MessageChannel channel) {
        StompHeaderAccessor accessor = MessageHeaderAccessor.getAccessor(message, StompHeaderAccessor.class);
        if (accessor == null) return message;
        StompCommand cmd = accessor.getCommand();
        // Frame STOMP cũng là lệnh kết nối (STOMP 1.2) → xác thực y như CONNECT
        if (StompCommand.CONNECT.equals(cmd) || StompCommand.STOMP.equals(cmd)) {
            String header = accessor.getFirstNativeHeader("Authorization");
            if (header == null) header = accessor.getFirstNativeHeader("authorization");
            AuthUser user = jwt.verify(JwtService.bearer(header));
            if (user == null) throw new MessagingException("UNAUTHORIZED: token thiếu, sai hoặc hết hạn");
            if (!access.exists(user.id())) throw new MessagingException("UNAUTHORIZED: tài khoản không còn tồn tại");
            String clientId = accessor.getFirstNativeHeader(CLIENT_ID_ATTR);
            if (clientId == null || clientId.isBlank() || clientId.length() > 64) {
                throw new MessagingException("VALIDATION_ERROR: thiếu header clientId");
            }
            Map<String, Object> attrs = accessor.getSessionAttributes();
            if (attrs != null) attrs.put(CLIENT_ID_ATTR, scopedClientId(user.id(), clientId));
            accessor.setUser(JwtService.toAuthentication(user));
            sessionUsers.put(accessor.getSessionId(), user.id());
        } else if (StompCommand.SUBSCRIBE.equals(cmd)) {
            Integer uid = userId(accessor.getUser());
            if (uid == null) throw new MessagingException("UNAUTHORIZED");
            String dest = accessor.getDestination();
            if (!canSubscribe(uid, dest)) {
                log.warn("STOMP SUBSCRIBE bị từ chối: user={} destination={}", uid, dest);
                throw new MessagingException("FORBIDDEN: không được đăng ký " + dest);
            }
        } else if (StompCommand.SEND.equals(cmd)) {
            Integer uid = userId(accessor.getUser());
            if (uid == null) throw new MessagingException("UNAUTHORIZED");
            String dest = accessor.getDestination();
            if (StompDestinations.parseSend(dest) == null || !access.exists(uid)) {
                log.warn("STOMP SEND bị từ chối: user={} destination={}", uid, dest);
                throw new MessagingException("FORBIDDEN: không được gửi tới " + dest);
            }
            // Quyền với máy + phiên remote của chính user: kiểm ở RemoteInputController (cần clientId của session)
        }
        return message;
    }

    /** Lớp 1 (SUBSCRIBE). Package-private để kiểm thử đơn vị. */
    boolean canSubscribe(Integer userId, String destination) {
        StompDestinations.Target t = StompDestinations.parseSubscribe(destination);
        if (t == null) return false; // không thuộc danh sách trắng (gồm cả wildcard, id không phải số)
        return switch (t.kind()) {
            case GLOBAL -> access.exists(userId); // lọc từng frame ở chiều ra
            case ROOM -> access.canAccessRoom(userId, t.id());
            case COMPUTER -> access.canAccessComputer(userId, t.id());
            case EXAM -> access.canAccessExam(userId, t.id());
            case WORKSPACE -> access.canAccessWorkspace(userId, t.id());
        };
    }

    static Integer userId(Principal p) {
        if (p instanceof Authentication a && a.getPrincipal() instanceof AuthUser u) return u.id();
        if (p instanceof AuthUser u) return u.id();
        return null;
    }
}
