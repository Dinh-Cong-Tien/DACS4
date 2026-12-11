package vn.edu.vku.labmaster.tcp.handler;

import org.springframework.stereotype.Component;
import vn.edu.vku.labmaster.service.RemoteFrameFlow;
import vn.edu.vku.labmaster.service.RemoteQualityController;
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
    private final RemoteFrameFlow flow;

    public RemoteDesktopHandler(RemoteSessionManager remote, ComputerStatusPublisher publisher) {
        this(remote, publisher, new RemoteFrameFlow());
    }

    @org.springframework.beans.factory.annotation.Autowired
    public RemoteDesktopHandler(RemoteSessionManager remote, ComputerStatusPublisher publisher, RemoteFrameFlow flow) {
        this.remote = remote;
        this.publisher = publisher;
        this.flow = flow;
    }

    private RemoteQualityController quality;

    /** v1.18 (setter – giữ test cũ): mức chất lượng thích ứng mạng, đánh giá theo khung tới (docs/05). */
    @org.springframework.beans.factory.annotation.Autowired
    public void setV118(RemoteQualityController quality) {
        this.quality = quality;
    }

    @Override
    public Set<Integer> opcodes() {
        return Set.of(Opcode.SCREEN_FRAME);
    }

    @Override
    public void handle(ClientSession session, Packet packet) {
        Integer id = session.computerId();
        if (packet.payload().length == 0) return;
        if (!remote.hasViewers(id)) { // không còn ai xem → bỏ frame, quên trạng thái luồng
            if (quality != null) quality.reset(id); // v1.18: quên cả mức chất lượng (trừ chế độ) – gồm flow.reset
            else flow.reset(id);
            return;
        }
        long seq = session.nextFrameSeq(); // v1.19: seq cấp TRƯỚC khi quyết định (khung bỏ để lại khoảng trống seq – vô hại)
        boolean forward = flow.tryForward(id, packet.payload().length, seq);
        if (quality != null) quality.onFrame(session); // v1.18: đủ 2 s → đánh giá cửa sổ, đổi mức → REMOTE_QUALITY
        if (!forward) return; // v1.8.7: đường tới Admin còn khung chưa tới → bỏ khung, giữ độ trễ thấp
        Map<String, Object> frame = new LinkedHashMap<>();
        frame.put("computerId", id);
        frame.put("seq", seq);
        frame.put("jpegBase64", Base64.getEncoder().encodeToString(packet.payload()));
        publisher.send("/topic/remote/" + id, session.roomId(), frame); // phòng hiện tại (đổi phòng → bind lại)
    }
}
