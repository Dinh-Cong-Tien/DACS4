package vn.edu.vku.labmaster.tcp.handler;

import org.springframework.stereotype.Component;
import vn.edu.vku.labmaster.service.AppPolicyService;
import vn.edu.vku.labmaster.tcp.ClientSession;
import vn.edu.vku.labmaster.tcp.Json;
import vn.edu.vku.labmaster.tcp.Opcode;
import vn.edu.vku.labmaster.tcp.Packet;
import vn.edu.vku.labmaster.tcp.PacketHandler;

import java.util.Set;

/** APP_BLOCKED (0x0061, v1.6): Agent báo vừa tắt / tắt thất bại một ứng dụng bị cấm. JSON lỗi → PacketDispatcher bỏ qua. */
@Component
public class AppBlockedHandler implements PacketHandler {

    private final AppPolicyService policies;

    public AppBlockedHandler(AppPolicyService policies) {
        this.policies = policies;
    }

    @Override
    public Set<Integer> opcodes() {
        return Set.of(Opcode.APP_BLOCKED);
    }

    @Override
    public void handle(ClientSession session, Packet packet) throws Exception {
        policies.onBlocked(session, Json.parse(packet.payload()));
    }
}
