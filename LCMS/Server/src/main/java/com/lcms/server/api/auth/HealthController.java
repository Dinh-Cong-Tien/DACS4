package com.lcms.server.api.auth;

import com.lcms.server.tcp.TcpServer;
import com.lcms.server.tcp.connection.ConnectionManager;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Công khai - dùng cho healthcheck (Docker/giám sát). Không trả dữ liệu nhạy cảm. */
@RestController
@RequestMapping("/api/health")
public class HealthController {
    private final ConnectionManager connections;
    private final TcpServer tcp;

    public HealthController(ConnectionManager connections, TcpServer tcp) {
        this.connections = connections;
        this.tcp = tcp;
    }

    @GetMapping
    public Map<String, Object> health() {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("status", "UP");
        m.put("time", Instant.now());
        m.put("tcpPort", tcp.port());
        m.put("connectedAgents", connections.size());
        return m;
    }
}
