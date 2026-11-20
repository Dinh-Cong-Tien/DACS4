package vn.edu.vku.labmaster.tcp.handler;

import org.springframework.stereotype.Component;
import vn.edu.vku.labmaster.service.ThumbnailService;
import vn.edu.vku.labmaster.tcp.ClientSession;
import vn.edu.vku.labmaster.tcp.Opcode;
import vn.edu.vku.labmaster.tcp.Packet;
import vn.edu.vku.labmaster.tcp.PacketHandler;

import java.util.Set;

/** THUMBNAIL_FRAME (0x0016): ảnh màn hình thu nhỏ → /topic/rooms/{roomId}/thumbnails (docs/01, v1.2). */
@Component
public class ThumbnailHandler implements PacketHandler {

    private final ThumbnailService thumbnails;

    public ThumbnailHandler(ThumbnailService thumbnails) {
        this.thumbnails = thumbnails;
    }

    @Override
    public Set<Integer> opcodes() {
        return Set.of(Opcode.THUMBNAIL_FRAME);
    }

    @Override
    public void handle(ClientSession session, Packet packet) {
        thumbnails.onFrame(session, packet.payload());
    }
}
