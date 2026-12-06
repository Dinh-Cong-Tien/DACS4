package vn.edu.vku.labmaster.tcp.handler;

import com.fasterxml.jackson.databind.JsonNode;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import vn.edu.vku.labmaster.config.LabmasterProperties;
import vn.edu.vku.labmaster.entity.Computer;
import vn.edu.vku.labmaster.service.ComputerEventService;
import vn.edu.vku.labmaster.service.ComputerService;
import vn.edu.vku.labmaster.service.RoomLocks;
import vn.edu.vku.labmaster.service.StateRestorer;
import vn.edu.vku.labmaster.tcp.ClientSession;
import vn.edu.vku.labmaster.tcp.Json;
import vn.edu.vku.labmaster.tcp.Opcode;
import vn.edu.vku.labmaster.tcp.Packet;
import vn.edu.vku.labmaster.tcp.SessionRegistry;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Pattern;

/**
 * HANDSHAKE_REQ (0x0004) – gói đầu tiên bắt buộc (docs/07 Mục 2). Không nằm trong PacketDispatcher:
 * TcpServerService gọi trực tiếp với gói đầu tiên.
 */
@Component
public class HandshakeHandler {

    private static final Logger log = LoggerFactory.getLogger(HandshakeHandler.class);
    private static final Pattern MAC = Pattern.compile("^([0-9A-F]{2}:){5}[0-9A-F]{2}$");
    public static final int HEARTBEAT_INTERVAL_MS = 3000;

    private final LabmasterProperties props;
    private final ComputerService computerService;
    private final SessionRegistry registry;
    private final RoomLocks roomLocks;
    private final StateRestorer stateRestorer;
    private final ComputerEventService events;
    private final byte[] secret;
    private vn.edu.vku.labmaster.service.ActivityLog activity;

    /** v1.12 (setter – giữ test cũ): ghi sự kiện ONLINE vào dòng thời gian của máy. */
    @org.springframework.beans.factory.annotation.Autowired
    public void setV112(vn.edu.vku.labmaster.service.ActivityLog activity) {
        this.activity = activity;
    }

    public HandshakeHandler(LabmasterProperties props, ComputerService computerService, SessionRegistry registry,
                            RoomLocks roomLocks, StateRestorer stateRestorer, ComputerEventService events) {
        this.events = events;
        this.props = props;
        this.computerService = computerService;
        this.registry = registry;
        this.roomLocks = roomLocks;
        this.stateRestorer = stateRestorer;
        if (props.agentSecret() == null || props.agentSecret().isBlank()) {
            throw new IllegalStateException("Thiếu AGENT_HANDSHAKE_SECRET (copy .env.example thành .env ở thư mục gốc)");
        }
        this.secret = props.agentSecret().getBytes(StandardCharsets.UTF_8);
    }

    /** @return true nếu được chấp thuận và phiên đã được đăng ký. */
    public boolean handshake(ClientSession session, Packet packet) {
        JsonNode req;
        try {
            req = Json.parse(packet.payload());
        } catch (Exception e) {
            return reject(session, "INVALID_PAYLOAD", "JSON sai");
        }
        String token = req.path("secretToken").asText("");
        if (!MessageDigest.isEqual(secret, token.getBytes(StandardCharsets.UTF_8))) {
            return reject(session, "INVALID_TOKEN", "token sai");
        }
        String mac = req.path("macAddress").asText("").trim().toUpperCase(Locale.ROOT).replace('-', ':');
        String name = req.path("computerName").asText("").trim();
        if (!MAC.matcher(mac).matches() || name.isEmpty()) {
            return reject(session, "INVALID_PAYLOAD", "macAddress/computerName không hợp lệ");
        }
        if (name.length() > 50) name = name.substring(0, 50);
        Integer roomId = req.hasNonNull("roomId") && req.get("roomId").canConvertToInt() ? req.get("roomId").asInt() : null;
        String version = req.hasNonNull("agentVersion") ? req.get("agentVersion").asText() : null;
        // v1.6: tài khoản Windows (điểm danh) – tùy chọn, cắt 100 ký tự, rỗng → null
        String windowsUser = req.hasNonNull("windowsUser") && req.get("windowsUser").isTextual() ? req.get("windowsUser").asText().trim() : null;
        if (windowsUser != null && windowsUser.isEmpty()) windowsUser = null;
        if (windowsUser != null && windowsUser.length() > 100) windowsUser = windowsUser.substring(0, 100);

        Computer c = computerService.upsertOnHandshake(mac, name, session.remoteIp(), roomId, version, req.get("specs"), windowsUser);
        session.bind(c.getId(), mac, c.getRoomId(), c.getComputerName());

        // Trong lock của phòng: đăng ký → HANDSHAKE_RESP → StateRestorer, để START_EXAM của start() chạy song song
        // không bao giờ đến trước HANDSHAKE_RESP và không bị ghi đè trạng thái.
        roomLocks.run(c.getRoomId(), () -> {
            ClientSession old = registry.register(session);
            if (old != null) log.info("Cùng MAC {} kết nối lại → đóng phiên cũ từ {}", mac, old.remoteIp());
            Map<String, Object> resp = new LinkedHashMap<>();
            resp.put("accepted", true);
            resp.put("computerId", c.getId());
            resp.put("heartbeatIntervalMs", HEARTBEAT_INTERVAL_MS);
            // v1.7: bộ từ hiển thị trên máy trạm (màn hình khóa, tin nhắn, thi…) – docs/01 §3
            resp.put("terms", vn.edu.vku.labmaster.service.TerminologyService.agentPayload(vn.edu.vku.labmaster.service.Terms.current()));
            if (session.sendJson(Opcode.HANDSHAKE_RESP, resp)) {
                stateRestorer.restore(session);
            }
        });
        log.info("Agent connected: {} [{}] from {}", c.getComputerName(), mac, session.remoteIp());
        if (activity != null && !session.isClosed()) {
            activity.warmSession(c.getRoomId()); // nạp sẵn buổi đang mở trước mẫu metrics đầu tiên
            activity.record(session, vn.edu.vku.labmaster.entity.ActivityType.ONLINE,
                    vn.edu.vku.labmaster.entity.ActivitySeverity.INFO, session.remoteIp());
        }
        // v1.7 (docs/07 §1c): Fail-safe đã tự mở khóa trong lúc mất Server → nhật ký + báo giáo viên.
        // relocked = máy còn lock_requested nên StateRestorer vừa gửi lại LOCK_MACHINE.
        ComputerEventService.FailSafeReport fs = ComputerEventService.parseFailSafe(req.get("failSafe"));
        if (fs != null && !session.isClosed()) events.failSafe(c, fs, c.isLockRequested());
        return !session.isClosed();
    }

    private boolean reject(ClientSession session, String reason, String detail) {
        log.warn("Từ chối handshake từ {}: {} ({})", session.remoteIp(), reason, detail);
        session.sendJson(Opcode.HANDSHAKE_RESP, Map.of("accepted", false, "reason", reason));
        return false;
    }
}
