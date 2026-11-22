package vn.edu.vku.labmaster.security;

import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Danh sách trắng destination STOMP (v1.5 – docs/03 Mục 6). Phân tích CHẶT bằng regex neo hai đầu: id chỉ gồm chữ số
 * (1–9 chữ số), không ký tự đại diện ({@code * ? {}}), không ".." → SimpleBroker không thể khớp pattern sang phòng khác.
 */
public final class StompDestinations {

    private StompDestinations() {}

    public enum Kind { GLOBAL, ROOM, COMPUTER, EXAM }

    /** Kết quả phân tích: kind + id (null với GLOBAL). */
    public record Target(Kind kind, Integer id) {}

    /**
     * Topic toàn cục: cho SUBSCRIBE, lọc từng frame theo header phòng ở chiều ra.
     * v1.6: /topic/app-blocks (ứng dụng bị chặn), /topic/schedules (kết quả hẹn giờ).
     * v1.7: /topic/computers/events (Fail-safe, đã xem tin nhắn, lệnh tắt máy đang chờ / đã hủy).
     */
    public static final Set<String> GLOBAL_TOPICS = Set.of(
            "/topic/computers/status", "/topic/computers/metrics", "/topic/alerts", "/topic/broadcast",
            "/topic/app-blocks", "/topic/schedules", "/topic/computers/events");

    /**
     * Topic theo phòng: thumbnails (v1.2); v1.6: layout (sơ đồ), session (buổi học), app-policy (chế độ tập trung);
     * v1.8: participants (người vào buổi / phòng chờ).
     */
    private static final Pattern ROOM = Pattern.compile("^/topic/rooms/(\\d{1,9})/(thumbnails|layout|session|app-policy|participants)$");
    private static final Pattern REMOTE = Pattern.compile("^/topic/remote/(\\d{1,9})$");
    private static final Pattern EXAM = Pattern.compile("^/topic/exams/(\\d{1,9})/(submissions|alerts|status)$");
    private static final Pattern REMOTE_INPUT = Pattern.compile("^/app/remote/(\\d{1,9})/input$");

    /** @return null nếu destination KHÔNG thuộc danh sách trắng (→ từ chối SUBSCRIBE). */
    public static Target parseSubscribe(String destination) {
        if (destination == null) return null;
        if (GLOBAL_TOPICS.contains(destination)) return new Target(Kind.GLOBAL, null);
        Matcher m = ROOM.matcher(destination);
        if (m.matches()) return new Target(Kind.ROOM, Integer.valueOf(m.group(1)));
        m = REMOTE.matcher(destination);
        if (m.matches()) return new Target(Kind.COMPUTER, Integer.valueOf(m.group(1)));
        m = EXAM.matcher(destination);
        if (m.matches()) return new Target(Kind.EXAM, Integer.valueOf(m.group(1)));
        return null;
    }

    /** SEND chỉ được tới /app/remote/{computerId}/input. @return computerId, null nếu không hợp lệ. */
    public static Integer parseSend(String destination) {
        if (destination == null) return null;
        Matcher m = REMOTE_INPUT.matcher(destination);
        return m.matches() ? Integer.valueOf(m.group(1)) : null;
    }

    /** Giá trị header phòng → id; thiếu / sai định dạng → null. */
    public static Integer parseRoomHeader(String value) {
        if (value == null || !value.matches("\\d{1,9}")) return null;
        return Integer.valueOf(value);
    }
}
