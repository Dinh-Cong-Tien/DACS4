package vn.edu.vku.labmaster.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;
import vn.edu.vku.labmaster.dto.AdminDtos.UserPresence;
import vn.edu.vku.labmaster.websocket.ComputerStatusPublisher;

import java.time.Clock;
import java.time.LocalDateTime;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * v1.21 – Tài khoản nào đang mở app (Admin trên máy tính / app điện thoại) và đã ngoại tuyến bao lâu.
 *
 * <p>"Trực tuyến" = có ít nhất 1 kết nối STOMP đã xác thực của tài khoản. Kết nối đến/đi được báo từ
 * {@code WsEventListener}; mất mạng được phát hiện nhờ heart-beat STOMP 10 s nên trạng thái lệch tối đa ~30 s.
 * Loại thiết bị suy từ User-Agent lúc bắt tay WebSocket (Electron / trình duyệt máy tính → máy tính, còn lại → điện thoại).
 * Mọi thay đổi được đẩy lên {@value #TOPIC} (không gắn header phòng → bộ lọc chiều ra chỉ giao cho ADMIN).
 * Dữ liệu chỉ nằm trong bộ nhớ: khởi động lại Server thì "ngoại tuyến từ lúc" của các tài khoản bị quên.</p>
 */
@Component
public class PresenceService {

    private static final Logger log = LoggerFactory.getLogger(PresenceService.class);

    public static final String TOPIC = "/topic/presence";
    /** Thuộc tính session WebSocket do ClientInfoHandshakeInterceptor ghi lúc bắt tay. */
    public static final String USER_AGENT_ATTR = "lm.userAgent";

    public enum Device { DESKTOP, MOBILE }

    private record Conn(int userId, Device device, LocalDateTime since) {}

    private final ConcurrentHashMap<String, Conn> sessions = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<Integer, LocalDateTime> lastSeen = new ConcurrentHashMap<>();
    private final Clock clock;
    private ComputerStatusPublisher publisher;

    public PresenceService() {
        this(Clock.systemDefaultZone());
    }

    PresenceService(Clock clock) {
        this.clock = clock;
    }

    @Autowired(required = false)
    public void setPublisher(ComputerStatusPublisher publisher) {
        this.publisher = publisher;
    }

    /** Kết nối STOMP đã xác thực của {@code userId}. Gọi lại với cùng session → bỏ qua. */
    public void connected(String sessionId, Integer userId, String userAgent) {
        if (sessionId == null || userId == null) return;
        Conn prev = sessions.putIfAbsent(sessionId, new Conn(userId, deviceOf(userAgent), LocalDateTime.now(clock)));
        if (prev == null) publish(userId);
    }

    /** Kết nối đóng (đăng xuất, tắt app, mất mạng quá hạn heart-beat). */
    public void disconnected(String sessionId) {
        if (sessionId == null) return;
        Conn c = sessions.remove(sessionId);
        if (c == null) return;
        if (sessions.values().stream().noneMatch(o -> o.userId() == c.userId())) {
            lastSeen.put(c.userId(), LocalDateTime.now(clock));
        }
        publish(c.userId());
    }

    public UserPresence of(Integer userId) {
        int desktop = 0, mobile = 0;
        LocalDateTime since = null;
        for (Conn c : sessions.values()) {
            if (c.userId() != userId) continue;
            if (c.device() == Device.DESKTOP) desktop++; else mobile++;
            if (since == null || c.since().isBefore(since)) since = c.since();
        }
        boolean online = desktop + mobile > 0;
        return new UserPresence(userId, online, desktop, mobile, since, online ? null : lastSeen.get(userId));
    }

    /** Ảnh chụp cho mọi tài khoản đang trực tuyến hoặc đã từng trực tuyến kể từ khi Server khởi động. */
    public Map<Integer, UserPresence> snapshot() {
        Map<Integer, UserPresence> out = new HashMap<>();
        for (Conn c : sessions.values()) out.computeIfAbsent(c.userId(), this::of);
        for (Integer id : lastSeen.keySet()) out.computeIfAbsent(id, this::of);
        return out;
    }

    static Device deviceOf(String userAgent) {
        if (userAgent == null) return Device.MOBILE;
        String ua = userAgent.toLowerCase(Locale.ROOT);
        if (ua.contains("electron")) return Device.DESKTOP;
        boolean mobileUa = ua.contains("android") || ua.contains("iphone") || ua.contains("ipad") || ua.contains("mobile");
        boolean desktopUa = ua.contains("windows nt") || ua.contains("macintosh") || ua.contains("x11");
        return desktopUa && !mobileUa ? Device.DESKTOP : Device.MOBILE;
    }

    private void publish(int userId) {
        if (publisher == null) return;
        try {
            publisher.send(TOPIC, null, of(userId)); // không gắn phòng → chỉ ADMIN nhận
        } catch (RuntimeException e) {
            log.debug("Không đẩy được trạng thái trực tuyến của user {}: {}", userId, e.toString());
        }
    }
}
