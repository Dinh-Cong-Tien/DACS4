package vn.edu.vku.labmaster.websocket;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.messaging.Message;
import org.springframework.messaging.handler.annotation.DestinationVariable;
import org.springframework.messaging.handler.annotation.MessageMapping;
import org.springframework.messaging.simp.SimpMessageHeaderAccessor;
import org.springframework.stereotype.Controller;
import vn.edu.vku.labmaster.security.RoomAccessService;
import vn.edu.vku.labmaster.security.StompAuthInterceptor;
import vn.edu.vku.labmaster.security.StompSessionUsers;
import vn.edu.vku.labmaster.service.RemoteSessionManager;
import vn.edu.vku.labmaster.tcp.ClientSession;
import vn.edu.vku.labmaster.tcp.Opcode;
import vn.edu.vku.labmaster.tcp.SessionRegistry;

import java.util.Map;
import com.fasterxml.jackson.databind.JsonNode;
import vn.edu.vku.labmaster.entity.ComputerStatus;
import vn.edu.vku.labmaster.repository.ComputerRepository;
import vn.edu.vku.labmaster.tcp.Json;

/**
 * /app/remote/{computerId}/input → chuyển NGUYÊN VĂN JSON qua TCP INPUT_EVENT (0x0013).
 * v1.5: chỉ chuyển khi (1) user của session STOMP còn tồn tại và được phân công phòng HIỆN TẠI của máy, và (2) chính
 * clientId của session này đang mở phiên remote với máy đó dưới cùng user (RemoteSessionManager). Sai → bỏ + WARN.
 * v1.12: /monitor, /clipboard, /clipboard-get (docs/03 Mục 17.4) – cùng phép kiểm như /input.
 * v1.18: /quality – chế độ chất lượng thích ứng mạng (cùng phép kiểm như /input).
 */
@Controller
public class RemoteInputController {

    private static final Logger log = LoggerFactory.getLogger(RemoteInputController.class);

    private final SessionRegistry registry;
    private final RemoteSessionManager remote;
    private final RoomAccessService access;
    private final StompSessionUsers sessionUsers;

    private final vn.edu.vku.labmaster.service.RemoteFrameFlow flow;

    public RemoteInputController(SessionRegistry registry, RemoteSessionManager remote, RoomAccessService access,
                                 StompSessionUsers sessionUsers) {
        this(registry, remote, access, sessionUsers, new vn.edu.vku.labmaster.service.RemoteFrameFlow());
    }

    @org.springframework.beans.factory.annotation.Autowired
    public RemoteInputController(SessionRegistry registry, RemoteSessionManager remote, RoomAccessService access,
                                 StompSessionUsers sessionUsers, vn.edu.vku.labmaster.service.RemoteFrameFlow flow) {
        this.registry = registry;
        this.remote = remote;
        this.access = access;
        this.sessionUsers = sessionUsers;
        this.flow = flow;
    }

    /**
     * v1.8.7 (docs/03 Mục 7.1): Admin đã nhận 1 khung SCREEN_FRAME → trả 1 "chỗ" cho luồng hình của máy này. Chỉ nhận
     * từ chính phiên đang xem máy đó (cùng clientId + user) – không ai khác làm luồng hình của người khác chạy nhanh hơn.
     */
    @MessageMapping("/remote/{computerId}/ack")
    public void ack(@DestinationVariable Integer computerId, Message<byte[]> message, SimpMessageHeaderAccessor headers) {
        Integer userId = sessionUsers.get(headers.getSessionId());
        Map<String, Object> attrs = headers.getSessionAttributes();
        Object clientId = attrs == null ? null : attrs.get(StompAuthInterceptor.CLIENT_ID_ATTR);
        Integer owner = clientId == null ? null : remote.viewerUser(clientId.toString(), computerId);
        if (owner != null && owner.equals(userId)) flow.ack(computerId, ackSeq(message.getPayload()));
    }

    /**
     * v1.19: {@code {"seq":123}} → 123; {@code {}} / rỗng / hỏng (Admin cũ) → -1 (ack FIFO như trước). Không dùng thư viện
     * JSON cho gói nhỏ gọi ~20 lần/giây: tìm khóa "seq" rồi đọc dãy chữ số. O(độ dài body ≤ 64).
     */
    public static long ackSeq(byte[] body) {
        if (body == null || body.length == 0 || body.length > 64) return -1;
        String s = new String(body, java.nio.charset.StandardCharsets.UTF_8);
        int k = s.indexOf("\"seq\"");
        if (k < 0) return -1;
        int i = s.indexOf(':', k);
        if (i < 0) return -1;
        i++;
        while (i < s.length() && Character.isWhitespace(s.charAt(i))) i++;
        long v = 0;
        int digits = 0;
        while (i < s.length() && Character.isDigit(s.charAt(i)) && digits < 18) {
            v = v * 10 + (s.charAt(i) - '0');
            i++;
            digits++;
        }
        return digits == 0 ? -1 : v;
    }

    @MessageMapping("/remote/{computerId}/input")
    public void input(@DestinationVariable Integer computerId, Message<byte[]> message, SimpMessageHeaderAccessor headers) {
        byte[] body = message.getPayload();
        if (body == null || body.length == 0 || body.length > 4096) return;
        ClientSession s = authorize(computerId, headers, "INPUT_EVENT");
        if (s != null) s.send(Opcode.INPUT_EVENT, body);
    }

    // ------------------------------------------------------------------ v1.12 (docs/03 Mục 17.4)

    public static final int MAX_CLIPBOARD = 65_536;
    public static final int MAX_MONITOR_INDEX = 15;

    private ComputerRepository computers;

    /** v1.12 (setter – giữ test cũ): kiểm máy IN_EXAM trước khi đặt clipboard. */
    @org.springframework.beans.factory.annotation.Autowired
    public void setV112(ComputerRepository computers) {
        this.computers = computers;
    }

    /** {"index":1} → REMOTE_MONITOR. index ngoài 0–15 / sai kiểu → bỏ. */
    @MessageMapping("/remote/{computerId}/monitor")
    public void monitor(@DestinationVariable Integer computerId, Message<byte[]> message, SimpMessageHeaderAccessor headers) {
        Integer index = parseMonitorIndex(message.getPayload());
        if (index == null) return;
        ClientSession s = authorize(computerId, headers, "REMOTE_MONITOR");
        if (s != null) s.sendJson(Opcode.REMOTE_MONITOR, Map.of("index", index));
    }

    /** {"text":"…"} (≤ 65 536 ký tự) → CLIPBOARD_SET; máy đang thi (IN_EXAM) → bỏ qua. */
    @MessageMapping("/remote/{computerId}/clipboard")
    public void clipboard(@DestinationVariable Integer computerId, Message<byte[]> message, SimpMessageHeaderAccessor headers) {
        String text = parseClipboardText(message.getPayload());
        if (text == null) {
            log.warn("CLIPBOARD_SET bị bỏ: body sai hoặc dài quá {} ký tự (máy #{})", MAX_CLIPBOARD, computerId);
            return;
        }
        ClientSession s = authorize(computerId, headers, "CLIPBOARD_SET");
        if (s == null) return;
        if (computers != null && computers.findById(computerId)
                .map(c -> c.getStatus() == ComputerStatus.IN_EXAM).orElse(false)) {
            log.info("CLIPBOARD_SET tới máy #{} đang thi → bỏ qua", computerId);
            return;
        }
        s.sendJson(Opcode.CLIPBOARD_SET, Map.of("text", text));
    }

    /** {} → CLIPBOARD_GET với requestId do Server sinh; Agent trả CLIPBOARD_DATA → /topic/remote/{id}/info. */
    @MessageMapping("/remote/{computerId}/clipboard-get")
    public void clipboardGet(@DestinationVariable Integer computerId, SimpMessageHeaderAccessor headers) {
        ClientSession s = authorize(computerId, headers, "CLIPBOARD_GET");
        if (s != null) s.sendJson(Opcode.CLIPBOARD_GET, Map.of("requestId", remote.newClipboardRequest(computerId)));
    }

    // ------------------------------------------------------------------ v1.18 (docs/03 Mục 17.4)

    private vn.edu.vku.labmaster.service.RemoteQualityController quality;

    /** v1.18 (setter – giữ test cũ): chế độ chất lượng Điều khiển từ xa. */
    @org.springframework.beans.factory.annotation.Autowired
    public void setV118(vn.edu.vku.labmaster.service.RemoteQualityController quality) {
        this.quality = quality;
    }

    /**
     * {"mode":"AUTO|HIGH|BALANCED|LOW"} → đặt chế độ, gửi REMOTE_QUALITY, phát QUALITY ngay. Phân quyền như /input.
     * Mode sai → bỏ + WARN. Không ghi audit / activity (thao tác hiển thị).
     */
    @MessageMapping("/remote/{computerId}/quality")
    public void quality(@DestinationVariable Integer computerId, Message<byte[]> message, SimpMessageHeaderAccessor headers) {
        vn.edu.vku.labmaster.service.RemoteQualityController.Mode mode = parseQualityMode(message.getPayload());
        if (mode == null) {
            log.warn("REMOTE_QUALITY bị bỏ: chế độ không hợp lệ (máy #{})", computerId);
            return;
        }
        ClientSession s = authorize(computerId, headers, "REMOTE_QUALITY");
        if (s != null && quality != null) quality.setMode(s, mode);
    }

    /** @return chế độ hợp lệ, null nếu body sai. */
    public static vn.edu.vku.labmaster.service.RemoteQualityController.Mode parseQualityMode(byte[] body) {
        JsonNode n = parse(body, 1024);
        if (n == null || !n.path("mode").isTextual()) return null;
        return vn.edu.vku.labmaster.service.RemoteQualityController.Mode.parse(n.get("mode").asText());
    }

    /** @return index 0–15, null nếu body sai. */
    public static Integer parseMonitorIndex(byte[] body) {
        JsonNode n = parse(body, 1024);
        if (n == null || !n.path("index").isIntegralNumber()) return null;
        int i = n.get("index").asInt(-1);
        return i >= 0 && i <= MAX_MONITOR_INDEX ? i : null;
    }

    /** @return text (có thể rỗng), null nếu body sai hoặc text &gt; 65 536 ký tự. */
    public static String parseClipboardText(byte[] body) {
        JsonNode n = parse(body, 512 * 1024);
        if (n == null || !n.path("text").isTextual()) return null;
        String t = n.get("text").asText();
        return t.length() > MAX_CLIPBOARD ? null : t;
    }

    private static JsonNode parse(byte[] body, int maxBytes) {
        if (body == null || body.length == 0 || body.length > maxBytes) return null;
        try {
            JsonNode n = Json.parse(body);
            return n != null && n.isObject() ? n : null;
        } catch (Exception e) {
            return null;
        }
    }

    /**
     * Kiểm như /input: (1) user của session STOMP còn tồn tại và được phân công phòng HIỆN TẠI của máy; (2) chính
     * clientId của session này đang mở phiên remote với máy dưới cùng user. @return phiên TCP của máy, null nếu từ chối
     * (máy offline → null, không log).
     */
    private ClientSession authorize(Integer computerId, SimpMessageHeaderAccessor headers, String what) {
        Integer userId = sessionUsers.get(headers.getSessionId());
        Map<String, Object> attrs = headers.getSessionAttributes();
        Object clientId = attrs == null ? null : attrs.get(StompAuthInterceptor.CLIENT_ID_ATTR);
        ClientSession s = registry.get(computerId);
        if (s == null) return null; // máy offline
        if (userId == null || !access.canAccessRoom(userId, s.roomId())) {
            log.warn("{} bị từ chối: user {} không được phân công phòng {} của máy #{}", what, userId, s.roomId(), computerId);
            return null;
        }
        Integer owner = clientId == null ? null : remote.viewerUser(clientId.toString(), computerId);
        if (owner == null || !owner.equals(userId)) {
            log.warn("{} bị từ chối: user {} (client {}) không mở phiên remote với máy #{}", what, userId, clientId, computerId);
            return null;
        }
        return s;
    }
}
