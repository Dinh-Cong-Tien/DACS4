package vn.edu.vku.labmaster.tcp.handler;

import com.fasterxml.jackson.databind.JsonNode;
import org.springframework.stereotype.Component;
import vn.edu.vku.labmaster.repository.ComputerRepository;
import vn.edu.vku.labmaster.service.ComputerEventService;
import vn.edu.vku.labmaster.service.MessageReceipts;
import vn.edu.vku.labmaster.tcp.ClientSession;
import vn.edu.vku.labmaster.tcp.Json;
import vn.edu.vku.labmaster.tcp.Opcode;
import vn.edu.vku.labmaster.tcp.Packet;
import vn.edu.vku.labmaster.tcp.PacketHandler;

import java.time.LocalDateTime;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;

/**
 * MESSAGE_ACK (0x0036, v1.7): sinh viên bấm "Đã hiểu" trên tin nhắn. Chỉ máy có trong danh sách nhận, 1 lần / máy
 * ({@link MessageReceipts}) → sự kiện MESSAGE_READ trên /topic/computers/events. v1.11: thêm read_at + sự kiện READ
 * của phòng (giữ MESSAGE_READ cũ). Không ghi audit (không phải thao
 * tác của giáo viên, tránh ngập nhật ký).
 */
@Component
public class MessageAckHandler implements PacketHandler {

    private final MessageReceipts receipts;
    private final ComputerRepository computers;
    private final ComputerEventService events;
    private vn.edu.vku.labmaster.service.MessageService messages;

    /** v1.11 (setter): ghi read_at vào bảng messages + sự kiện READ trên /topic/rooms/{roomId}/messages. */
    @org.springframework.beans.factory.annotation.Autowired
    public void setV111(vn.edu.vku.labmaster.service.MessageService messages) {
        this.messages = messages;
    }

    public MessageAckHandler(MessageReceipts receipts, ComputerRepository computers, ComputerEventService events) {
        this.receipts = receipts;
        this.computers = computers;
        this.events = events;
    }

    @Override
    public Set<Integer> opcodes() {
        return Set.of(Opcode.MESSAGE_ACK);
    }

    @Override
    public void handle(ClientSession session, Packet packet) throws Exception {
        JsonNode n = Json.parse(packet.payload());
        String id = n.path("messageId").isTextual() ? n.get("messageId").asText() : null;
        if (id == null || id.length() > 40 || session.computerId() == null) return;
        // v1.11: read_at trong DB độc lập với bộ nhớ MessageReceipts (vẫn đúng sau khi Server khởi động lại);
        // chỉ khớp dòng TEACHER của chính máy này → máy lạ không đánh dấu được tin của máy khác.
        if (messages != null) messages.onAck(session.computerId(), id);
        if (!receipts.ack(id, session.computerId())) return;
        computers.findById(session.computerId()).ifPresent(c -> {
            Map<String, Object> extra = new LinkedHashMap<>();
            extra.put("messageId", id);
            extra.put("readAt", LocalDateTime.now());
            events.publish("MESSAGE_READ", c, extra);
        });
    }
}
