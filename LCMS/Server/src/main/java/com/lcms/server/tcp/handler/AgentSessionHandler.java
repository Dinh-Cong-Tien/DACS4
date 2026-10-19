package com.lcms.server.tcp.handler;

import com.lcms.server.agent.AgentService;
import com.lcms.server.audit.AuditService;
import com.lcms.server.common.Hashes;
import com.lcms.server.config.SystemSettings;
import com.lcms.server.tcp.connection.BoundedLineReader;
import com.lcms.server.tcp.connection.ClientConnection;
import com.lcms.server.tcp.connection.ConnectionManager;
import com.lcms.server.tcp.protocol.Envelope;
import com.lcms.server.tcp.protocol.MessageType;
import com.lcms.server.tcp.protocol.ProtocolCodec;
import java.io.IOException;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.util.LinkedHashMap;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

/**
 * Vòng đời một kết nối Agent: HELLO → AUTH (challenge–response) → REGISTER → vòng nhận message.
 * Secret không bao giờ đi qua mạng: proof = HMAC-SHA256(credentialHash, nonce).
 */
@Component
public class AgentSessionHandler {
    private static final Logger log = LoggerFactory.getLogger(AgentSessionHandler.class);
    private static final int MAX_LINE_BYTES = 8 * 1024 * 1024;
    private static final String SERVER_VERSION = "1.0.0";

    private final ProtocolCodec codec;
    private final AgentService agents;
    private final ConnectionManager connections;
    private final MessageRouter router;
    private final SystemSettings settings;
    private final AuditService audit;
    private final com.lcms.server.gui.SocketLogService socketLogs;

    public AgentSessionHandler(ProtocolCodec codec, AgentService agents, ConnectionManager connections, MessageRouter router,
                               SystemSettings settings, AuditService audit, com.lcms.server.gui.SocketLogService socketLogs) {
        this.codec = codec;
        this.agents = agents;
        this.connections = connections;
        this.router = router;
        this.settings = settings;
        this.audit = audit;
        this.socketLogs = socketLogs;
    }

    public void handle(Socket socket) {
        ClientConnection conn = new ClientConnection(socket, codec);
        String reason = "connection closed";
        boolean registered = false;
        try {
            socket.setTcpNoDelay(true);
            socket.setKeepAlive(true);
            socket.setSoTimeout(10_000);
            conn.start();
            BoundedLineReader in = new BoundedLineReader(socket.getInputStream(), MAX_LINE_BYTES);

            // --- HELLO ---
            Envelope hello = read(in);
            if (!MessageType.HELLO.equals(hello.type())) throw new IOException("Mong đợi HELLO, nhận " + hello.type());
            String agentId = hello.str("agentId", "");
            String deviceCode = hello.deviceId();
            socketLogs.log("HELLO", "Nhận HELLO từ Agent: " + agentId + " (Thiết bị: " + deviceCode + ", IP: " + conn.remoteIp() + ")");
            Map<String, Object> agent = agents.findByAgentId(agentId);
            String nonce = Hashes.randomHex(16);
            conn.send(Envelope.of(MessageType.HELLO, "SERVER", null, map("serverVersion", SERVER_VERSION, "nonce", nonce)));

            // --- AUTH ---
            Envelope auth = read(in);
            if (!MessageType.AUTH.equals(auth.type())) throw new IOException("Mong đợi AUTH, nhận " + auth.type());
            String credentialHash;
            if (agent == null) {
                // Tự động kiểm tra quy ước mật khẩu mặc định cho máy mới: lcms-secret-<deviceCode>
                credentialHash = Hashes.sha256Hex("lcms-secret-" + deviceCode);
            } else {
                credentialHash = (String) agent.get("credentialHash");
            }
            String expected = Hashes.hmacSha256Hex(credentialHash, nonce);
            boolean proofOk = Hashes.constantTimeEquals(expected, auth.str("proof", ""));

            // Nếu là thiết bị mới và khớp mật khẩu quy ước -> Tự động ghi vào CSDL (Auto-Enrollment)
            if (agent == null && proofOk && deviceCode != null && !deviceCode.isBlank()) {
                agent = agents.findOrCreateAgent(agentId, deviceCode, credentialHash);
            }

            boolean deviceOk = agent != null && Boolean.TRUE.equals(agent.get("enabled"))
                    && agentId.equals(auth.str("agentId", "")) && agent.get("deviceCode").equals(deviceCode);
            if (!proofOk || !deviceOk) {
                socketLogs.log("AUTH-FAIL", "Xác thực thất bại cho Agent: " + agentId);
                conn.send(Envelope.of(MessageType.AUTH_RESPONSE, "SERVER", null, map("success", false, "message", "Xác thực thất bại")));
                audit.log(null, "agent", "AGENT_AUTH_FAILED", "AGENT", agentId, "FAILED", conn.remoteIp(),
                        agent == null ? "Agent không tồn tại" : (!proofOk ? "Sai credential" : "Thiết bị bị vô hiệu hóa hoặc sai device code"));
                reason = "auth failed";
                conn.closeAfterFlush();
                return;
            }

            long deviceId = ((Number) agent.get("deviceId")).longValue();
            deviceCode = (String) agent.get("deviceCode");
            conn.bind(deviceId, deviceCode, agentId);
            connections.register(conn);
            registered = true;
            agents.onAuthenticated(conn);
            socketLogs.log("AUTH-OK", "Xác thực thành công thiết bị: " + deviceCode);

            int hb = settings.getInt("heartbeat.interval.seconds", 5);
            conn.send(Envelope.of(MessageType.AUTH_RESPONSE, "SERVER", null, map(
                    "success", true, "message", "OK",
                    "heartbeatSeconds", hb,
                    "metricSeconds", settings.getInt("metric.interval.seconds", 5),
                    "processSeconds", settings.getInt("process.interval.seconds", 15),
                    "failsafeSeconds", settings.getInt("lockdown.failsafe.seconds", 60),
                    "maxLockMinutes", settings.getInt("lockdown.max.minutes", 240))));

            // --- REGISTER ---
            Envelope reg = read(in);
            if (!MessageType.REGISTER.equals(reg.type())) throw new IOException("Mong đợi REGISTER, nhận " + reg.type());
            agents.onRegister(conn, reg.payload());
            conn.send(Envelope.of(MessageType.ACK, deviceCode, null, Map.of()));
            socketLogs.log("REGISTER", "Máy " + deviceCode + " đã đăng ký và ONLINE (IP: " + conn.remoteIp() + ")");

            // --- RUNNING ---
            int timeoutSec = settings.getInt("heartbeat.timeout.seconds", 15);
            socket.setSoTimeout((timeoutSec + 15) * 1000);
            while (!conn.isClosed()) {
                String line = in.readLine();
                if (line == null) { reason = "agent đóng kết nối"; break; }
                if (line.isBlank()) continue;
                Envelope e = codec.decode(line);
                if (!router.route(conn, e)) { reason = "agent gửi DISCONNECT"; break; }
            }
        } catch (SocketTimeoutException e) {
            reason = "quá thời gian không nhận dữ liệu";
        } catch (Exception e) {
            reason = e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage();
            log.debug("Kết thúc kết nối {}: {}", conn.deviceCode(), reason);
        } finally {
            conn.close();
            if (registered && connections.remove(conn)) {
                socketLogs.log("DISCONNECT", "Thiết bị " + conn.deviceCode() + " ngắt kết nối: " + reason);
                agents.onDisconnected(conn, reason);
            }
        }
    }

    private Envelope read(BoundedLineReader in) throws IOException {
        String line = in.readLine();
        if (line == null) throw new IOException("Agent đóng kết nối khi đang bắt tay");
        return codec.decode(line);
    }

    private static Map<String, Object> map(Object... kv) {
        Map<String, Object> m = new LinkedHashMap<>();
        for (int i = 0; i < kv.length; i += 2) m.put((String) kv[i], kv[i + 1]);
        return m;
    }
}
