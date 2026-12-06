package vn.edu.vku.labmaster.tcp.handler;

import com.fasterxml.jackson.databind.JsonNode;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import vn.edu.vku.labmaster.entity.ActivitySeverity;
import vn.edu.vku.labmaster.entity.ActivityType;
import vn.edu.vku.labmaster.service.ActivityLog;
import vn.edu.vku.labmaster.service.ComputerEventService;
import vn.edu.vku.labmaster.service.PerKeyRateLimiter;
import vn.edu.vku.labmaster.tcp.ClientSession;
import vn.edu.vku.labmaster.tcp.Json;
import vn.edu.vku.labmaster.tcp.Opcode;
import vn.edu.vku.labmaster.tcp.Packet;
import vn.edu.vku.labmaster.tcp.PacketHandler;
import vn.edu.vku.labmaster.websocket.ComputerStatusPublisher;

import java.time.LocalDateTime;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * USB_EVENT (0x00A0, v1.12 – docs/01): Agent báo cắm / rút thiết bị USB đã phân loại. Kiểm {@code action} /
 * {@code deviceClass} (sai → WARN + bỏ), ghi {@code activity_events} USB_IN / USB_OUT (detail = "lớp · tên") và đẩy
 * {@code /topic/computers/events} {@code type: "USB"} (docs/03 Mục 17.3).
 *
 * <p>Mức độ (docs/02): cắm STORAGE / PHONE / BLUETOOTH → WARN, NETWORK → CRIT, lớp khác → INFO. <b>Rút</b> thiết bị
 * luôn INFO (không làm Admin bật thông báo khi sinh viên rút USB ra). Chống Agent lỗi làm ngập DB: tối đa
 * {@value #MAX_PER_MINUTE} gói / máy / phút.
 */
@Component
public class UsbEventHandler implements PacketHandler {

    private static final Logger log = LoggerFactory.getLogger(UsbEventHandler.class);

    public static final Set<String> ACTIONS = Set.of("INSERT", "REMOVE");
    public static final Set<String> DEVICE_CLASSES =
            Set.of("HID", "STORAGE", "PHONE", "NETWORK", "AUDIO", "CAMERA", "BLUETOOTH", "OTHER");
    public static final String DETAIL_SEPARATOR = " · ";
    static final int MAX_PER_MINUTE = 30;
    private static final Pattern HEX4 = Pattern.compile("^[0-9A-Fa-f]{4}$");

    /** Gói đã kiểm tra. vid / pid / instanceId có thể null. */
    public record UsbEvent(String action, String deviceClass, String name, String vid, String pid, String instanceId) {}

    private final ActivityLog activity;
    private final ComputerStatusPublisher publisher;
    private final PerKeyRateLimiter limiter = new PerKeyRateLimiter(MAX_PER_MINUTE, 60_000, System::currentTimeMillis);

    public UsbEventHandler(ActivityLog activity, ComputerStatusPublisher publisher) {
        this.activity = activity;
        this.publisher = publisher;
    }

    @Override
    public Set<Integer> opcodes() {
        return Set.of(Opcode.USB_EVENT);
    }

    @Override
    public void handle(ClientSession session, Packet packet) throws Exception {
        Integer id = session.computerId();
        if (id == null || session.isClosed()) return;
        UsbEvent e = parse(Json.parse(packet.payload()));
        if (e == null) {
            log.warn("USB_EVENT không hợp lệ từ {} – bỏ qua", session.describe());
            return;
        }
        if (!limiter.tryAcquire(id)) {
            log.debug("USB_EVENT từ {} vượt {} gói/phút – bỏ qua", session.describe(), MAX_PER_MINUTE);
            return;
        }
        ActivitySeverity sev = severity(e.action(), e.deviceClass());
        boolean insert = "INSERT".equals(e.action());
        activity.record(session, insert ? ActivityType.USB_IN : ActivityType.USB_OUT, sev, detail(e.deviceClass(), e.name()));

        LocalDateTime at = activity.now();
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("type", "USB");
        m.put("computerId", id);
        m.put("roomId", session.roomId());
        m.put("computerName", session.computerName());
        m.put("timestamp", at);
        m.put("action", e.action());
        m.put("deviceClass", e.deviceClass());
        m.put("name", e.name());
        m.put("severity", sev.name());
        m.put("at", at);
        publisher.send(ComputerEventService.TOPIC, session.roomId(), m);
        if (sev != ActivitySeverity.INFO) {
            log.info("USB {} {} trên {}: {}", e.action(), e.deviceClass(), session.describe(), e.name());
        }
    }

    /** Kiểm & chuẩn hóa payload; action / deviceClass sai → null. name rỗng → "(không rõ tên)". */
    public static UsbEvent parse(JsonNode n) {
        if (n == null || !n.isObject()) return null;
        String action = n.path("action").asText("").trim().toUpperCase(Locale.ROOT);
        String cls = n.path("deviceClass").asText("").trim().toUpperCase(Locale.ROOT);
        if (!ACTIONS.contains(action) || !DEVICE_CLASSES.contains(cls)) return null;
        String name = text(n, "name", 120);
        if (name == null) name = "(không rõ tên)";
        String vid = hex4(n, "vid");
        String pid = hex4(n, "pid");
        return new UsbEvent(action, cls, name, vid, pid, text(n, "instanceId", 200));
    }

    /** docs/02: cắm STORAGE / PHONE / BLUETOOTH → WARN; NETWORK → CRIT; còn lại và mọi lần rút → INFO. */
    public static ActivitySeverity severity(String action, String deviceClass) {
        if (!"INSERT".equals(action) || deviceClass == null) return ActivitySeverity.INFO;
        return switch (deviceClass) {
            case "NETWORK" -> ActivitySeverity.CRIT;
            case "STORAGE", "PHONE", "BLUETOOTH" -> ActivitySeverity.WARN;
            default -> ActivitySeverity.INFO;
        };
    }

    /** detail của activity_events: "STORAGE · SanDisk Cruzer Blade". */
    public static String detail(String deviceClass, String name) {
        return deviceClass + DETAIL_SEPARATOR + name;
    }

    private static String text(JsonNode n, String field, int max) {
        JsonNode v = n.get(field);
        if (v == null || !v.isTextual()) return null;
        StringBuilder b = new StringBuilder();
        v.asText().codePoints().filter(cp -> !Character.isISOControl(cp)).forEach(b::appendCodePoint);
        String t = b.toString().strip();
        if (t.isEmpty()) return null;
        return t.length() > max ? t.substring(0, max) : t;
    }

    private static String hex4(JsonNode n, String field) {
        JsonNode v = n.get(field);
        if (v == null || !v.isTextual() || !HEX4.matcher(v.asText()).matches()) return null;
        return v.asText().toUpperCase(Locale.ROOT);
    }
}
