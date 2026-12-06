package vn.edu.vku.labmaster.tcp.handler;

import org.springframework.stereotype.Component;
import vn.edu.vku.labmaster.service.HandService;
import vn.edu.vku.labmaster.service.MessageService;
import vn.edu.vku.labmaster.tcp.ClientSession;
import vn.edu.vku.labmaster.tcp.Json;
import vn.edu.vku.labmaster.tcp.Opcode;
import vn.edu.vku.labmaster.tcp.Packet;
import vn.edu.vku.labmaster.tcp.PacketHandler;

import java.util.Set;

/**
 * v1.11 – STUDENT_MESSAGE (0x0037, nhắn giảng viên) và HAND_RAISE (0x0038, giơ / hạ tay). Kiểm tra (IN_EXAM, giới hạn
 * tốc độ, danh tính) nằm trong {@link MessageService} / {@link HandService}.
 */
@Component
public class StudentMessageHandler implements PacketHandler {

    private final MessageService messages;
    private final HandService hands;

    public StudentMessageHandler(MessageService messages, HandService hands) {
        this.messages = messages;
        this.hands = hands;
    }

    @Override
    public Set<Integer> opcodes() {
        return Set.of(Opcode.STUDENT_MESSAGE, Opcode.HAND_RAISE);
    }

    @Override
    public void handle(ClientSession session, Packet packet) throws Exception {
        if (session.computerId() == null) return; // chưa handshake
        if (packet.opcode() == Opcode.STUDENT_MESSAGE) {
            messages.onStudentMessage(session, Json.parse(packet.payload()));
        } else {
            hands.onHandRaise(session, Json.parse(packet.payload()));
        }
    }
}
