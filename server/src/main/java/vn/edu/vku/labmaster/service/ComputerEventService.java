package vn.edu.vku.labmaster.service;

import com.fasterxml.jackson.databind.JsonNode;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import vn.edu.vku.labmaster.entity.Computer;
import vn.edu.vku.labmaster.websocket.ComputerStatusPublisher;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * v1.7 – sự kiện riêng từng máy đẩy lên {@code /topic/computers/events} (docs/03 Mục 6), gắn header phòng như mọi topic
 * khác nên giáo viên chỉ nhận sự kiện của phòng được phân công. Payload chung:
 * {@code {type, computerId, roomId, computerName, timestamp, ...}}; {@code type} ∈ {@code FAILSAFE},
 * {@code MESSAGE_READ}, {@code POWER_SCHEDULED}, {@code POWER_CANCELLED}.
 */
@Service
public class ComputerEventService {

    public static final String TOPIC = "/topic/computers/events";
    private static final Logger log = LoggerFactory.getLogger(ComputerEventService.class);
    private static final Set<String> FAILSAFE_STATES = Set.of("EXAM", "LOCKED", "BROADCAST");

    private final ComputerStatusPublisher publisher;
    private final AuditService audit;

    public ComputerEventService(ComputerStatusPublisher publisher, AuditService audit) {
        this.publisher = publisher;
        this.audit = audit;
    }

    /** Báo cáo Fail-safe Agent gửi kèm HANDSHAKE_REQ (docs/01 §3 {@code failSafe}, docs/07 §1c) sau khi đã kiểm tra. */
    public record FailSafeReport(String at, double silenceSeconds, List<String> states, int count) {

        /** Chi tiết audit gọn, ví dụ {@code silence=17.3s, states=LOCKED+BROADCAST, count=2, at=2026-11-20T09:30:15}. */
        public String auditDetails(boolean relocked) {
            return String.format(java.util.Locale.ROOT, "silence=%.1fs, states=%s, count=%d%s%s", silenceSeconds,
                    states.isEmpty() ? "UNKNOWN" : String.join("+", states), count,
                    at == null ? "" : ", at=" + at, relocked ? ", RELOCKED" : "");
        }
    }

    /**
     * Phân tích phòng thủ trường {@code failSafe} (Agent cũ không gửi → null). Sai kiểu / ngoài khoảng → kẹp hoặc bỏ:
     * silenceSeconds 0–86 400, count 1–1 000, states chỉ giữ EXAM / LOCKED / BROADCAST, at ≤ 40 ký tự.
     */
    public static FailSafeReport parseFailSafe(JsonNode node) {
        if (node == null || !node.isObject()) return null;
        double silence = node.path("silenceSeconds").isNumber() ? node.get("silenceSeconds").asDouble() : 0;
        if (!Double.isFinite(silence)) silence = 0;
        silence = Math.max(0, Math.min(86_400, silence));
        int count = node.path("count").canConvertToInt() ? node.get("count").asInt() : 1;
        count = Math.max(1, Math.min(1_000, count));
        List<String> states = new ArrayList<>();
        for (JsonNode s : node.path("states")) {
            String v = s.asText("");
            if (FAILSAFE_STATES.contains(v) && !states.contains(v)) states.add(v);
        }
        String at = node.path("at").isTextual() ? node.get("at").asText().trim() : null;
        if (at != null && (at.isEmpty() || at.length() > 40)) at = null;
        return new FailSafeReport(at, Math.round(silence * 10) / 10.0, List.copyOf(states), count);
    }

    /**
     * Ghi nhật ký FAILSAFE_UNLOCK (người thực hiện = hệ thống) và báo giáo viên đang xem phòng. {@code relocked} = máy
     * còn {@code lock_requested} nên StateRestorer vừa khóa lại.
     */
    public void failSafe(Computer c, FailSafeReport r, boolean relocked) {
        audit.log(null, c.getId(), "FAILSAFE_UNLOCK", r.auditDetails(relocked));
        Map<String, Object> extra = new LinkedHashMap<>();
        extra.put("silenceSeconds", r.silenceSeconds());
        extra.put("states", r.states());
        extra.put("count", r.count());
        extra.put("at", r.at());
        extra.put("relocked", relocked);
        publish("FAILSAFE", c, extra);
        log.warn("{} báo Fail-safe đã tự mở khóa {} lần (mất kết nối {}s, trạng thái {}){}", c.getComputerName(),
                r.count(), r.silenceSeconds(), r.states(), relocked ? " → đã khóa lại" : "");
    }

    /** Đẩy 1 sự kiện {@code type} của máy {@code c} (các trường chung + {@code extra}). */
    public void publish(String type, Computer c, Map<String, Object> extra) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("type", type);
        m.put("computerId", c.getId());
        m.put("roomId", c.getRoomId());
        m.put("computerName", c.getComputerName());
        m.put("timestamp", LocalDateTime.now());
        if (extra != null) m.putAll(extra);
        publisher.send(TOPIC, c.getRoomId(), m);
    }
}
