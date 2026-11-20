package vn.edu.vku.labmaster.service;

import org.springframework.stereotype.Component;

import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.util.Collection;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

/**
 * v1.7 – theo dõi "đã xem" tin nhắn (docs/01 {@code MESSAGE_ACK}). Mỗi lần gửi SEND_MESSAGE có 1 {@code messageId}
 * ngẫu nhiên; chỉ máy NẰM TRONG danh sách nhận mới được ghi nhận, mỗi máy 1 lần, trong 24 h. Giữ tối đa 500 tin gần nhất
 * (bộ nhớ có giới hạn, Agent lỗi / giả mạo không làm phình bộ nhớ).
 */
@Component
public class MessageReceipts {

    static final int MAX_MESSAGES = 500;
    static final Duration TTL = Duration.ofHours(24);
    private static final SecureRandom RNG = new SecureRandom();

    private record Sent(Set<Integer> recipients, Set<Integer> read, Instant at) {}

    private final Map<String, Sent> sent = new LinkedHashMap<>(64, 0.75f, false) {
        @Override
        protected boolean removeEldestEntry(Map.Entry<String, Sent> eldest) {
            return size() > MAX_MESSAGES;
        }
    };

    /** Đăng ký 1 tin vừa gửi tới {@code recipients}; trả messageId ("m-" + 12 hex). */
    public synchronized String register(Collection<Integer> recipients) {
        String id = "m-" + HexFormat.of().formatHex(randomBytes(6));
        sent.put(id, new Sent(Set.copyOf(recipients), ConcurrentHashMap.newKeySet(), Instant.now()));
        return id;
    }

    /**
     * Máy {@code computerId} xác nhận đã xem. @return true nếu là lần xác nhận đầu tiên hợp lệ (tin còn hạn, máy có
     * trong danh sách nhận) → phát sự kiện; false nếu trùng / lạ / hết hạn.
     */
    public synchronized boolean ack(String messageId, Integer computerId) {
        if (messageId == null || computerId == null) return false;
        Sent s = sent.get(messageId);
        if (s == null || Instant.now().isAfter(s.at().plus(TTL))) return false;
        return s.recipients().contains(computerId) && s.read().add(computerId);
    }

    /** Số máy đã xem / tổng số máy nhận (test, thống kê). */
    public synchronized int[] counts(String messageId) {
        Sent s = sent.get(messageId);
        return s == null ? new int[]{0, 0} : new int[]{s.read().size(), s.recipients().size()};
    }

    private static byte[] randomBytes(int n) {
        byte[] b = new byte[n];
        RNG.nextBytes(b);
        return b;
    }
}
