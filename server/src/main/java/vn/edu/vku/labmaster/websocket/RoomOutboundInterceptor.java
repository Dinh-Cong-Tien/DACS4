package vn.edu.vku.labmaster.websocket;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.messaging.Message;
import org.springframework.messaging.MessageChannel;
import org.springframework.messaging.simp.SimpMessageHeaderAccessor;
import org.springframework.messaging.simp.SimpMessageType;
import org.springframework.messaging.support.ChannelInterceptor;
import org.springframework.messaging.support.NativeMessageHeaderAccessor;
import org.springframework.stereotype.Component;
import vn.edu.vku.labmaster.security.RoomAccessService;
import vn.edu.vku.labmaster.security.StompDestinations;
import vn.edu.vku.labmaster.security.StompSessionUsers;

import java.util.List;
import java.util.Map;

/**
 * Lớp 2 của phân quyền STOMP (v1.5): chạy trên {@code clientOutboundChannel} cho MỌI frame MESSAGE gửi xuống client.
 *
 * <ul>
 *   <li>Tra user của session ({@link StompSessionUsers}); không có / user đã bị xóa → bỏ frame.</li>
 *   <li>Đọc native header {@value ComputerStatusPublisher#ROOM_HEADER} (do {@link ComputerStatusPublisher} gắn):
 *   ADMIN → giữ; TEACHER → giữ khi được phân công phòng đó; thiếu header / sai định dạng → chỉ ADMIN (fail-closed).</li>
 *   <li>Không đụng frame khác MESSAGE (CONNECTED, RECEIPT, ERROR, heartbeat).</li>
 * </ul>
 * Nhờ lớp này thu hồi quyền có hiệu lực NGAY, kể cả với subscription đã tạo trước đó. Tra quyền từ cache của
 * {@link RoomAccessService} → O(1) cho thumbnails/remote tần số cao.
 */
@Component
public class RoomOutboundInterceptor implements ChannelInterceptor {

    private static final Logger log = LoggerFactory.getLogger(RoomOutboundInterceptor.class);

    private final RoomAccessService access;
    private final StompSessionUsers sessionUsers;

    public RoomOutboundInterceptor(RoomAccessService access, StompSessionUsers sessionUsers) {
        this.access = access;
        this.sessionUsers = sessionUsers;
    }

    @Override
    public Message<?> preSend(Message<?> message, MessageChannel channel) {
        return allow(message) ? message : null; // null = không gửi frame này
    }

    boolean allow(Message<?> message) {
        Map<String, Object> h = message.getHeaders();
        if (SimpMessageHeaderAccessor.getMessageType(h) != SimpMessageType.MESSAGE) return true;
        String sessionId = SimpMessageHeaderAccessor.getSessionId(h);
        Integer userId = sessionUsers.get(sessionId);
        RoomAccessService.Access a = access.access(userId);
        if (!a.exists()) {
            log.debug("Bỏ frame {} cho session {}: không rõ user / user đã bị xóa", destination(h), sessionId);
            return false;
        }
        String roomHdr = roomHeader(h);
        // v1.22: tin nhắn có header phòng = hội thoại người dùng ↔ GIẢNG VIÊN → quản trị viên không nhận (hội thoại của quản
        // trị viên được gửi KHÔNG có header phòng → chỉ quản trị viên nhận, giảng viên bị lọc ở dưới).
        if (a.admin()) return !(roomHdr != null && isRoomMessages(destination(h)));
        Integer roomId = StompDestinations.parseRoomHeader(roomHdr);
        if (roomId == null) {
            log.debug("Bỏ frame {} thiếu header phòng cho user {}", destination(h), userId);
            return false;
        }
        return a.canAccess(roomId);
    }

    private static final java.util.regex.Pattern ROOM_MESSAGES = java.util.regex.Pattern.compile("^/topic/rooms/\\d+/messages$");

    /** v1.22: /topic/rooms/{roomId}/messages (tin nhắn 2 chiều). */
    public static boolean isRoomMessages(String destination) {
        return destination != null && ROOM_MESSAGES.matcher(destination).matches();
    }

    private static String destination(Map<String, Object> h) {
        return SimpMessageHeaderAccessor.getDestination(h);
    }

    @SuppressWarnings("unchecked")
    static String roomHeader(Map<String, Object> h) {
        Object nh = h.get(NativeMessageHeaderAccessor.NATIVE_HEADERS);
        if (!(nh instanceof Map<?, ?> m)) return null;
        Object v = ((Map<String, Object>) m).get(ComputerStatusPublisher.ROOM_HEADER);
        if (v instanceof List<?> l && l.size() == 1 && l.get(0) instanceof String s) return s; // >1 giá trị → mơ hồ → bỏ
        return null;
    }
}
