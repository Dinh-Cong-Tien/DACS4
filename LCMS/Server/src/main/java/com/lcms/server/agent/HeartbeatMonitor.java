package com.lcms.server.agent;

import com.lcms.server.config.SystemSettings;
import com.lcms.server.tcp.connection.ClientConnection;
import com.lcms.server.tcp.connection.ConnectionManager;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/** Phát hiện Agent im lặng: quá timeout → TIMEOUT; quá thêm 5 giây → đóng connection → OFFLINE. */
@Component
public class HeartbeatMonitor {
    private static final Logger log = LoggerFactory.getLogger(HeartbeatMonitor.class);
    private static final long GRACE_MS = 5_000;
    private final ConnectionManager connections;
    private final AgentService agents;
    private final SystemSettings settings;

    public HeartbeatMonitor(ConnectionManager connections, AgentService agents, SystemSettings settings) {
        this.connections = connections;
        this.agents = agents;
        this.settings = settings;
    }

    @Scheduled(fixedDelay = 2000, initialDelay = 5000)
    public void check() {
        try {
            long timeoutMs = settings.getInt("heartbeat.timeout.seconds", 15) * 1000L;
            long now = System.currentTimeMillis();
            for (ClientConnection c : connections.all()) {
                if (c.deviceId() == null || c.isClosed()) continue;
                long age = now - c.lastHeartbeatMs();
                if (age > timeoutMs) agents.markTimeout(c);
                if (age > timeoutMs + GRACE_MS) c.close();
            }
        } catch (Exception e) {
            log.warn("HeartbeatMonitor lỗi: {}", e.getMessage());
        }
    }
}
