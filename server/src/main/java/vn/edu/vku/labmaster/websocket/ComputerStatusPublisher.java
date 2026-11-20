package vn.edu.vku.labmaster.websocket;

import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.stereotype.Component;
import vn.edu.vku.labmaster.entity.Computer;
import vn.edu.vku.labmaster.entity.ComputerStatus;

import java.time.LocalDateTime;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Đẩy sự kiện realtime lên STOMP theo bảng topic docs/03 Mục 6 – nơi DUY NHẤT trong Server được gọi
 * {@code convertAndSend} (kiểm bởi {@code SingleStompPublisherTest}).
 *
 * <p>v1.5 (phân quyền theo phòng): MỌI frame tới {@code /topic/**} được gắn native header {@value #ROOM_HEADER} = id
 * phòng mà sự kiện thuộc về. {@link RoomOutboundInterceptor} dựa vào header này để bỏ frame với người không được phân
 * công phòng đó; frame thiếu header chỉ ADMIN nhận được (fail-closed).
 */
@Component
public class ComputerStatusPublisher {

    public static final String ROOM_HEADER = "lm-room-id";

    private final SimpMessagingTemplate messaging;

    public ComputerStatusPublisher(SimpMessagingTemplate messaging) {
        this.messaging = messaging;
    }

    public void publishStatus(Computer c, ComputerStatus status) {
        publishStatus(c, status, c.getRoomId());
    }

    /**
     * Gắn nhãn phòng {@code tagRoomId} (có thể khác phòng hiện tại của máy): chuyển máy sang phòng khác thì phát thêm 1
     * lần với nhãn phòng CŨ để giáo viên phòng cũ gỡ thẻ máy (payload vẫn mang roomId mới).
     */
    public void publishStatus(Computer c, ComputerStatus status, Integer tagRoomId) {
        publishStatus(c, status, tagRoomId, null);
    }

    /** v1.7: {@code extra} thêm trường vào sự kiện (vd. {@code autoUnlockAt} khi khóa có thời hạn). */
    public void publishStatus(Computer c, ComputerStatus status, Integer tagRoomId, Map<String, Object> extra) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("computerId", c.getId());
        m.put("roomId", c.getRoomId());
        m.put("computerName", c.getComputerName());
        m.put("status", status.name());
        m.put("ipAddress", c.getIpAddress());
        m.put("timestamp", LocalDateTime.now());
        if (extra != null) m.putAll(extra);
        send("/topic/computers/status", tagRoomId, m);
    }

    /**
     * @param roomId phòng của sự kiện (null → không gắn header → chỉ ADMIN nhận).
     */
    public void send(String destination, Integer roomId, Object payload) {
        if (roomId == null) {
            messaging.convertAndSend(destination, payload);
        } else {
            messaging.convertAndSend(destination, payload, Map.of(ROOM_HEADER, roomId.toString()));
        }
    }
}
