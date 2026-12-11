package vn.edu.vku.labmaster.tcp.handler;

import org.springframework.stereotype.Component;
import vn.edu.vku.labmaster.service.ClassroomActionService;
import vn.edu.vku.labmaster.tcp.ClientSession;
import vn.edu.vku.labmaster.tcp.Json;
import vn.edu.vku.labmaster.tcp.Opcode;
import vn.edu.vku.labmaster.tcp.Packet;
import vn.edu.vku.labmaster.tcp.PacketHandler;

import java.util.Set;

/** v1.19 – LAUNCH_RESULT (0x003B) / FILE_STATUS (0x003D): Agent báo kết quả → sự kiện trên /topic/computers/events. */
@Component
public class ClassroomActionHandler implements PacketHandler {

    private final ClassroomActionService actions;

    public ClassroomActionHandler(ClassroomActionService actions) {
        this.actions = actions;
    }

    @Override
    public Set<Integer> opcodes() {
        return Set.of(Opcode.LAUNCH_RESULT, Opcode.FILE_STATUS);
    }

    @Override
    public void handle(ClientSession session, Packet packet) throws Exception {
        if (session.computerId() == null) return;
        if (packet.opcode() == Opcode.LAUNCH_RESULT) {
            actions.onLaunchResult(session.computerId(), Json.parse(packet.payload()));
        } else {
            actions.onFileStatus(session.computerId(), Json.parse(packet.payload()));
        }
    }
}
