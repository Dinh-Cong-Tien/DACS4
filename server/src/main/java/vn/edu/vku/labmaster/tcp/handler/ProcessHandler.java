package vn.edu.vku.labmaster.tcp.handler;

import com.fasterxml.jackson.databind.JsonNode;
import org.springframework.stereotype.Component;
import vn.edu.vku.labmaster.tcp.ClientSession;
import vn.edu.vku.labmaster.tcp.Json;
import vn.edu.vku.labmaster.tcp.Opcode;
import vn.edu.vku.labmaster.tcp.Packet;
import vn.edu.vku.labmaster.tcp.PacketHandler;
import vn.edu.vku.labmaster.tcp.PendingRequests;

import java.util.Set;

/** PROCESS_LIST (0x0041), KILL_RESULT (0x0043) → hoàn tất CompletableFuture theo requestId. */
@Component
public class ProcessHandler implements PacketHandler {

    private final PendingRequests pending;

    public ProcessHandler(PendingRequests pending) {
        this.pending = pending;
    }

    @Override
    public Set<Integer> opcodes() {
        return Set.of(Opcode.PROCESS_LIST, Opcode.KILL_RESULT);
    }

    @Override
    public void handle(ClientSession session, Packet packet) throws Exception {
        JsonNode body = Json.parse(packet.payload());
        pending.complete(body.path("requestId").asText(null), session.computerId(), body);
    }
}
