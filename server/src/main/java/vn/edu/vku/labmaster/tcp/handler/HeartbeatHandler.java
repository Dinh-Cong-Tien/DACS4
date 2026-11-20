package vn.edu.vku.labmaster.tcp.handler;

import org.springframework.stereotype.Component;
import vn.edu.vku.labmaster.service.ClassSessionService;
import vn.edu.vku.labmaster.service.ComputerService;
import vn.edu.vku.labmaster.tcp.ClientSession;
import vn.edu.vku.labmaster.tcp.Opcode;
import vn.edu.vku.labmaster.tcp.Packet;
import vn.edu.vku.labmaster.tcp.PacketHandler;

import java.util.Set;

/** PING → PONG; last_heartbeat ghi DB tối đa 1 lần / 10s / máy. */
@Component
public class HeartbeatHandler implements PacketHandler {

    private final ComputerService computers;
    private final ClassSessionService classSessions;

    public HeartbeatHandler(ComputerService computers, ClassSessionService classSessions) {
        this.computers = computers;
        this.classSessions = classSessions;
    }

    @Override
    public Set<Integer> opcodes() {
        return Set.of(Opcode.PING);
    }

    @Override
    public void handle(ClientSession session, Packet packet) {
        session.send(Opcode.PONG);
        computers.heartbeat(session);
        classSessions.onHeartbeat(session); // v1.6: last_seen của interval điểm danh (throttle 60 s)
    }
}
