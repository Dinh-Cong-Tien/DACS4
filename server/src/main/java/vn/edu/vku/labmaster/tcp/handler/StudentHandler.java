package vn.edu.vku.labmaster.tcp.handler;

import com.fasterxml.jackson.databind.JsonNode;
import org.springframework.stereotype.Component;
import vn.edu.vku.labmaster.service.ParticipantService;
import vn.edu.vku.labmaster.tcp.ClientSession;
import vn.edu.vku.labmaster.tcp.Json;
import vn.edu.vku.labmaster.tcp.Opcode;
import vn.edu.vku.labmaster.tcp.Packet;
import vn.edu.vku.labmaster.tcp.PacketHandler;

import java.io.IOException;
import java.util.Set;

/**
 * STUDENT_JOIN (0x0080) / STUDENT_LEAVE (0x0082) – v1.8. Server luôn trả lời bằng STUDENT_STATUS (0x0081), kể cả khi
 * payload JOIN sai (kèm error). Không bao giờ log payload JOIN (chứa PIN).
 */
@Component
public class StudentHandler implements PacketHandler {

    private final ParticipantService participants;

    public StudentHandler(ParticipantService participants) {
        this.participants = participants;
    }

    @Override
    public Set<Integer> opcodes() {
        return Set.of(Opcode.STUDENT_JOIN, Opcode.STUDENT_LEAVE);
    }

    @Override
    public void handle(ClientSession session, Packet packet) {
        if (packet.opcode() == Opcode.STUDENT_LEAVE) {
            participants.onLeave(session);
            return;
        }
        JsonNode n;
        try {
            n = Json.parse(packet.payload());
        } catch (IOException e) {
            participants.onBadJoin(session);
            return;
        }
        participants.onJoin(session, n);
    }
}
