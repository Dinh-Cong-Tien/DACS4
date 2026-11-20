package vn.edu.vku.labmaster.tcp.handler;

import com.fasterxml.jackson.databind.JsonNode;
import org.springframework.stereotype.Component;
import vn.edu.vku.labmaster.service.ExamService;
import vn.edu.vku.labmaster.tcp.ClientSession;
import vn.edu.vku.labmaster.tcp.Json;
import vn.edu.vku.labmaster.tcp.Opcode;
import vn.edu.vku.labmaster.tcp.Packet;
import vn.edu.vku.labmaster.tcp.PacketHandler;

import java.util.Set;

/** EXAM_VIOLATION (0x0021), SUBMIT_EXAM (0x0022). Exception được PacketDispatcher bắt, không làm chết luồng đọc. */
@Component
public class ExamHandler implements PacketHandler {

    private final ExamService exams;

    public ExamHandler(ExamService exams) {
        this.exams = exams;
    }

    @Override
    public Set<Integer> opcodes() {
        return Set.of(Opcode.EXAM_VIOLATION, Opcode.SUBMIT_EXAM);
    }

    @Override
    public void handle(ClientSession session, Packet packet) throws Exception {
        JsonNode body = Json.parse(packet.payload());
        if (packet.opcode() == Opcode.SUBMIT_EXAM) exams.onSubmit(session, body);
        else exams.onViolation(session, body);
    }
}
