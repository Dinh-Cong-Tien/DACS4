package vn.edu.vku.labmaster.tcp.handler;

import org.springframework.stereotype.Component;
import vn.edu.vku.labmaster.service.WorkspaceService;
import vn.edu.vku.labmaster.tcp.ClientSession;
import vn.edu.vku.labmaster.tcp.Json;
import vn.edu.vku.labmaster.tcp.Opcode;
import vn.edu.vku.labmaster.tcp.Packet;
import vn.edu.vku.labmaster.tcp.PacketHandler;

import java.util.Set;

/**
 * WORKSPACE_STATUS (0x0092) – v1.10. Agent báo đã nhận đề / lỗi nhận đề / đã nộp / nộp lỗi. Chỉ nhận khi bài tập đang
 * chạy ở đúng phòng của máy gửi (kiểm trong {@link WorkspaceService#onStatus}).
 */
@Component
public class WorkspaceHandler implements PacketHandler {

    private final WorkspaceService workspaces;

    public WorkspaceHandler(WorkspaceService workspaces) {
        this.workspaces = workspaces;
    }

    @Override
    public Set<Integer> opcodes() {
        return Set.of(Opcode.WORKSPACE_STATUS);
    }

    @Override
    public void handle(ClientSession session, Packet packet) throws Exception {
        if (session.computerId() == null) return; // chưa handshake
        workspaces.onStatus(session, Json.parse(packet.payload()));
    }
}
