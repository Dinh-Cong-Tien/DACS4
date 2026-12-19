package vn.edu.vku.labmaster.tcp.handler;

import com.fasterxml.jackson.databind.JsonNode;
import org.springframework.stereotype.Component;
import vn.edu.vku.labmaster.service.ActivityTracker;
import vn.edu.vku.labmaster.service.MetricService;
import vn.edu.vku.labmaster.tcp.ClientSession;
import vn.edu.vku.labmaster.tcp.Json;
import vn.edu.vku.labmaster.tcp.Opcode;
import vn.edu.vku.labmaster.tcp.Packet;
import vn.edu.vku.labmaster.tcp.PacketHandler;

import java.util.Set;

/** METRICS_REPORT (0x0003): {"cpu","ram","disk"} – % đã dùng; v1.7 broadcast; v1.12 activeApp, idleSeconds; v1.22 openApps. */
@Component
public class MetricHandler implements PacketHandler {

    private final MetricService metrics;

    public MetricHandler(MetricService metrics) {
        this.metrics = metrics;
    }

    @Override
    public Set<Integer> opcodes() {
        return Set.of(Opcode.METRICS_REPORT);
    }

    @Override
    public void handle(ClientSession session, Packet packet) throws Exception {
        JsonNode m = Json.parse(packet.payload());
        metrics.record(session, m.path("cpu").asDouble(0), m.path("ram").asDouble(0), m.path("disk").asDouble(0),
                MetricService.parseBroadcast(m.get("broadcast")), // v1.7: chất lượng nhận trình chiếu (có thể null)
                ActivityTracker.parseActiveApp(m.get("activeApp")),    // v1.12: cửa sổ phía trước (null = không có / Agent cũ)
                ActivityTracker.parseIdleSeconds(m.get("idleSeconds")),  // v1.12: giây rảnh (null = không biết)
                ActivityTracker.parseOpenApps(m.get("openApps")));       // v1.22: mọi cửa sổ đang mở (null = Agent cũ)
    }
}
