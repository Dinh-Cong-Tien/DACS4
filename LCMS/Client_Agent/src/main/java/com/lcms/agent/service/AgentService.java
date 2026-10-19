package com.lcms.agent.service;

import com.lcms.agent.authentication.Authenticator;
import com.lcms.agent.broadcast.BroadcastViewer;
import com.lcms.agent.config.AgentConfig;
import com.lcms.agent.control.RemoteController;
import com.lcms.agent.heartbeat.HeartbeatSender;
import com.lcms.agent.lifecycle.AgentState;
import com.lcms.agent.lifecycle.LifecycleManager;
import com.lcms.agent.lockdown.LockdownManager;
import com.lcms.agent.monitoring.MetricCollector;
import com.lcms.agent.monitoring.SystemInfo;
import com.lcms.agent.network.connection.Message;
import com.lcms.agent.network.connection.ServerConnection;
import com.lcms.agent.network.reconnect.ReconnectPolicy;
import com.lcms.agent.process.ProcessCollector;
import com.lcms.agent.registration.Registrar;
import com.lcms.agent.screen.ScreenStreamer;
import java.io.IOException;
import java.net.SocketTimeoutException;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

/**
 * Vòng đời Agent: CONNECTING → AUTHENTICATING → REGISTERING → READY → RUNNING; lỗi → ERROR → RECONNECTING.
 * Một Agent giữ đúng một connection tới Server.
 */
public final class AgentService {
    private final AgentConfig cfg;
    private final LifecycleManager lifecycle = new LifecycleManager();
    private final Authenticator auth;
    private final Registrar registrar;
    private final LockdownManager lockdown;
    private final ScreenStreamer screen = new ScreenStreamer();
    private final RemoteController control = new RemoteController();
    private final BroadcastViewer broadcast;
    private final CommandDispatcher dispatcher;
    private final HeartbeatSender heartbeat;
    private final MetricCollector metrics;
    private final ProcessCollector processes = new ProcessCollector();
    private final ReconnectPolicy reconnect;
    private volatile String activeHost;
    private volatile int activePort;
    private volatile boolean running = true;
    private volatile boolean connected;
    private volatile ServerConnection current;
    private ScheduledExecutorService failsafeTimer;

    public AgentService(AgentConfig cfg) {
        this.cfg = cfg;
        this.metrics = new MetricCollector(cfg.simulateMetrics ? new com.lcms.agent.monitoring.MetricSimulator(cfg.deviceCode, cfg.simSpikeAfterSec) : null);
        int slot = Math.abs(cfg.deviceCode.hashCode()) % 8;
        this.lockdown = new LockdownManager(cfg.fullscreenUi, slot);
        this.broadcast = new BroadcastViewer(cfg.fullscreenUi, slot);
        this.dispatcher = new CommandDispatcher(screen, control, lockdown, broadcast);
        this.heartbeat = new HeartbeatSender(lifecycle, lockdown);
        this.auth = new Authenticator(cfg.secret);
        this.registrar = new Registrar(cfg.version);
        this.reconnect = new ReconnectPolicy(cfg.reconnectInitialMs, cfg.reconnectMaxMs);
        this.activeHost = cfg.serverHost;
        this.activePort = cfg.serverPort;
    }

    public LifecycleManager lifecycle() { return lifecycle; }

    public void stop() {
        running = false;
        ServerConnection c = current;
        if (c != null) {
            try { c.send("DISCONNECT", null, Map.of("reason", "Agent shutdown")); } catch (IOException ignored) { }
            c.close();
        }
        lockdown.unlock("Agent dừng");
        dispatcher.onDisconnected();
        if (failsafeTimer != null) failsafeTimer.shutdownNow();
        lifecycle.set(AgentState.STOPPED);
    }

    /** Chạy cho đến khi stop(). Chặn luồng gọi. */
    public void run() {
        failsafeTimer = Executors.newSingleThreadScheduledExecutor(r -> { Thread t = new Thread(r, "failsafe"); t.setDaemon(true); return t; });
        failsafeTimer.scheduleAtFixedRate(() -> lockdown.checkFailsafe(connected), 1, 1, TimeUnit.SECONDS);
        System.out.println("[agent] " + cfg.agentId + " (" + cfg.deviceCode + ") -> " + cfg.serverHost + ":" + cfg.serverPort);

        while (running) {
            try {
                session();
            } catch (Exception e) {
                if (!running) break;
                lifecycle.set(AgentState.ERROR);
                System.err.println("[agent] lỗi kết nối: " + e.getMessage());
            } finally {
                connected = false;
                dispatcher.onDisconnected();
                ServerConnection c = current;
                if (c != null) c.close();
                current = null;
            }
            if (!running) break;
            lifecycle.set(AgentState.RECONNECTING);
            long delay = reconnect.nextDelayMs();
            System.out.println("[agent] kết nối lại sau " + delay + " ms");
            try { Thread.sleep(delay); } catch (InterruptedException e) { return; }
        }
    }

    private void session() throws Exception {
        lifecycle.set(AgentState.CONNECTING);
        ServerConnection conn = new ServerConnection(cfg.deviceCode);
        current = conn;

        if ("auto".equalsIgnoreCase(activeHost)) {
            System.out.println("[agent] Đang tìm kiếm Server qua UDP Broadcast (LAN)...");
            var discovered = com.lcms.agent.lan.UdpDiscoveryClient.discover(3000);
            if (discovered != null) {
                activeHost = discovered.host();
                activePort = discovered.port();
                System.out.println("[agent] Đã tìm thấy Server: " + activeHost + ":" + activePort);
            } else {
                throw new IOException("Không tìm thấy LCMS Server qua UDP Broadcast trong mạng LAN");
            }
        }

        try {
            conn.connect(activeHost, activePort, 4000);
        } catch (IOException e) {
            // Nếu kết nối cấu hình thất bại, thử tìm kiếm Server qua UDP Discovery trong LAN
            var disc = com.lcms.agent.lan.UdpDiscoveryClient.discover(2000);
            if (disc != null && (!disc.host().equals(activeHost) || disc.port() != activePort)) {
                System.out.println("[agent] Phát hiện Server tại " + disc.host() + ":" + disc.port() + " qua LAN. Đang kết nối lại...");
                activeHost = disc.host();
                activePort = disc.port();
                conn.connect(activeHost, activePort, 4000);
            } else {
                throw e;
            }
        }

        dispatcher.bind(conn);

        // --- AUTHENTICATING ---
        lifecycle.set(AgentState.AUTHENTICATING);
        conn.setReadTimeout(10_000);
        conn.send("HELLO", null, map("agentVersion", cfg.version, "agentId", cfg.agentId));
        Message hello = conn.read();
        if (hello == null || !"HELLO".equals(hello.type)) throw new IOException("Server không trả HELLO");
        String nonce = hello.str("nonce", "");
        conn.send("AUTH", null, map("agentId", cfg.agentId, "proof", auth.proof(nonce)));
        Message resp = conn.read();
        if (resp == null || !"AUTH_RESPONSE".equals(resp.type)) throw new IOException("Server không trả AUTH_RESPONSE");
        if (!resp.bool("success", false)) throw new IOException("Xác thực thất bại: " + resp.str("message", ""));
        int hbSec = (int) resp.num("heartbeatSeconds", 5);
        int metricSec = (int) resp.num("metricSeconds", 5);
        int processSec = (int) resp.num("processSeconds", 15);
        lockdown.configure((int) resp.num("failsafeSeconds", 60), (int) resp.num("maxLockMinutes", 240));

        // --- REGISTERING ---
        lifecycle.set(AgentState.REGISTERING);
        conn.send("REGISTER", null, registrar.registerPayload());
        Message ack = conn.read();
        if (ack == null || !"ACK".equals(ack.type)) throw new IOException("Server không ACK REGISTER");

        // --- READY / RUNNING ---
        lifecycle.set(AgentState.READY);
        connected = true;
        reconnect.reset();
        lockdown.touchServerContact();
        conn.setReadTimeout(Math.max(10, hbSec * 3) * 1000);
        ScheduledExecutorService timers = Executors.newScheduledThreadPool(3, r -> { Thread t = new Thread(r, "agent-timer"); t.setDaemon(true); return t; });
        try {
            timers.scheduleAtFixedRate(() -> safe(() -> heartbeat.send(conn)), 0, hbSec, TimeUnit.SECONDS);
            timers.scheduleAtFixedRate(() -> safe(() -> conn.send("METRIC", null, metrics.collect())), 1, metricSec, TimeUnit.SECONDS);
            timers.scheduleAtFixedRate(() -> safe(() -> conn.send("PROCESS_LIST", null, map("processes", processes.collect()))), 3, processSec, TimeUnit.SECONDS);
            lifecycle.set(AgentState.RUNNING);

            while (running) {
                Message m;
                try {
                    m = conn.read();
                } catch (SocketTimeoutException e) {
                    throw new IOException("Server không phản hồi (timeout)");
                }
                if (m == null) throw new IOException("Server đóng kết nối");
                lockdown.touchServerContact();
                dispatcher.dispatch(conn, m);
                if (conn.isClosed()) throw new IOException("Kết nối bị đóng");
            }
        } finally {
            timers.shutdownNow();
        }
    }

    private void safe(IoTask t) {
        try { t.run(); } catch (Exception e) { /* kết nối sẽ được phát hiện ở vòng đọc */ }
    }

    private interface IoTask { void run() throws Exception; }

    private static Map<String, Object> map(Object... kv) {
        Map<String, Object> m = new LinkedHashMap<>();
        for (int i = 0; i < kv.length; i += 2) m.put((String) kv[i], kv[i + 1]);
        return m;
    }

    /** Dùng cho test/diagnostic. */
    public Map<String, Object> debugInfo() { return SystemInfo.collect(cfg.version); }
}
