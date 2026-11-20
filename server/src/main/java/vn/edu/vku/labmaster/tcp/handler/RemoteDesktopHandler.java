package vn.edu.vku.labmaster.tcp.handler;

import org.springframework.stereotype.Component;
import vn.edu.vku.labmaster.service.RemoteSessionManager;
import vn.edu.vku.labmaster.tcp.ClientSession;
import vn.edu.vku.labmaster.tcp.Opcode;
import vn.edu.vku.labmaster.tcp.Packet;
import vn.edu.vku.labmaster.tcp.PacketHandler;
import vn.edu.vku.labmaster.websocket.ComputerStatusPublisher;

import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;

/** SCREEN_FRAME (0x0012): JPEG → Base64 → /topic/remote/{computerId} (ADR-010). */
@Component
public class RemoteDesktopHandler implements PacketHandler {

    private final RemoteSessionManager remote;
    private final ComputerStatusPublisher publisher;

    public RemoteDesktopHandler(RemoteSessionManager remote, ComputerStatusPublisher publisher) {
        this.remote = remote;
        this.publisher = publisher;
    }

    @Override
    public Set<Integer> opcodes() {
        return Set.of(Opcode.SCREEN_FRAME);
    }

    @Override
    public void handle(ClientSession session, Packet packet) {
        Integer id = session.computerId();
        if (packet.payload().length == 0 || !remote.hasViewers(id)) return; // không còn ai xem → bỏ frame
        Map<String, Object> frame = new LinkedHashMap<>();
        frame.put("computerId", id);
        frame.put("seq", session.nextFrameSeq());
        frame.put("jpegBase64", Base64.getEncoder().encodeToString(packet.payload()));
        publisher.send("/topic/remote/" + id, session.roomId(), frame); // phòng hiện tại (đổi phòng → bind lại)
    }
}
