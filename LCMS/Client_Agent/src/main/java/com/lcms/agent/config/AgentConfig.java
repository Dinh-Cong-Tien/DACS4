package com.lcms.agent.config;

import java.io.IOException;
import java.io.InputStream;
import java.util.Map;

/** Cấu hình Agent. Thứ tự ưu tiên: -Dlcms.* > biến môi trường LCMS_* > application.yml. */
public final class AgentConfig {
    public final String serverHost;
    public final int serverPort;
    public final String deviceCode;
    public final String agentId;
    public final String secret;
    public final String version;
    public final long reconnectInitialMs;
    public final long reconnectMaxMs;
    /** fullscreen (kiosk thật) hoặc window (cửa sổ nhỏ - dùng khi demo trên cùng một máy với Dashboard). */
    public final boolean fullscreenUi;
    /** Giả lập số liệu CPU/RAM (demo nhiều Agent trên cùng một máy). */
    public final boolean simulateMetrics;
    /** > 0: sau N giây CPU giả lập tăng vọt ~40 giây để kích hoạt cảnh báo khi demo. */
    public final int simSpikeAfterSec;

    private AgentConfig(Map<String, String> y) {
        this.serverHost = pick(y, "server.host", "127.0.0.1");
        this.serverPort = Integer.parseInt(pick(y, "server.port", "9090"));
        String defaultCode = "PC-01";
        try {
            String host = java.net.InetAddress.getLocalHost().getHostName();
            if (host != null && !host.isBlank()) {
                defaultCode = host.trim().replaceAll("[^a-zA-Z0-9_-]", "-");
            }
        } catch (Exception ignored) { }
        this.deviceCode = pick(y, "agent.device-code", defaultCode);
        this.agentId = pick(y, "agent.agent-id", "agent-" + this.deviceCode);
        this.secret = pick(y, "agent.secret", "lcms-secret-" + this.deviceCode);
        this.version = pick(y, "agent.version", "1.0.0");
        this.reconnectInitialMs = Long.parseLong(pick(y, "reconnect.initial-delay-ms", "1000"));
        this.reconnectMaxMs = Long.parseLong(pick(y, "reconnect.max-delay-ms", "30000"));
        this.fullscreenUi = !"window".equalsIgnoreCase(pick(y, "ui.mode", "fullscreen"));
        this.simulateMetrics = Boolean.parseBoolean(pick(y, "simulate.metrics", "false"));
        this.simSpikeAfterSec = Integer.parseInt(pick(y, "simulate.spike-after-seconds", "0"));
    }

    public static AgentConfig load() {
        Map<String, String> yaml = Map.of();
        try (InputStream in = AgentConfig.class.getResourceAsStream("/application.yml")) {
            if (in != null) yaml = SimpleYaml.parse(in);
        } catch (IOException e) {
            System.err.println("Không đọc được application.yml: " + e.getMessage());
        }
        return new AgentConfig(yaml);
    }

    private static String pick(Map<String, String> yaml, String key, String def) {
        String prop = System.getProperty("lcms." + key);
        if (prop != null && !prop.isBlank()) return prop;
        String env = System.getenv("LCMS_" + key.toUpperCase().replace('.', '_').replace('-', '_'));
        if (env != null && !env.isBlank()) return env;
        String v = yaml.get(key);
        return v != null && !v.isBlank() ? v : def;
    }
}
