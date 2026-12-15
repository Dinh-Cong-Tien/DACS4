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

    public enum Kind { GLOBAL, ROOM, COMPUTER, EXAM, WORKSPACE }

    /** Kết quả phân tích: kind + id (null với GLOBAL). */
    public record Target(Kind kind, Integer id) {}

    /**
     * Topic toàn cục: cho SUBSCRIBE, lọc từng frame theo header phòng ở chiều ra.
     * v1.6: /topic/app-blocks (ứng dụng bị chặn), /topic/schedules (kết quả hẹn giờ).
     * v1.7: /topic/computers/events (Fail-safe, đã xem tin nhắn, lệnh tắt máy đang chờ / đã hủy).
     */
    public static final Set<String> GLOBAL_TOPICS = Set.of(
            "/topic/computers/status", "/topic/computers/metrics", "/topic/alerts", "/topic/broadcast",
            "/topic/app-blocks", "/topic/schedules", "/topic/computers/events",
            "/topic/presence"); // v1.21: không gắn header phòng → chỉ ADMIN nhận

    /**
     * Topic theo phòng: thumbnails (v1.2); v1.6: layout (sơ đồ), session (buổi học), app-policy (chế độ tập trung);
     * v1.8: participants (người vào buổi / phòng chờ).
     */
    // v1.11: messages (tin nhắn 2 chiều), hands (hàng chờ giơ tay) – cùng phạm vi phòng
    private static final Pattern ROOM = Pattern.compile(
            "^/topic/rooms/(\\d{1,9})/(thumbnails|layout|session|app-policy|participants|messages|hands)$");
    // v1.12: /topic/remote/{id}/info (màn hình / clipboard khi Điều khiển) – cùng phạm vi với /topic/remote/{id}
    private static final Pattern REMOTE = Pattern.compile("^/topic/remote/(\\d{1,9})(/info)?$");
    // v1.15: evidence (ảnh bằng chứng mới), integrity (sau xem xét / kết luận) – cùng phạm vi phòng của ca thi
    private static final Pattern EXAM =
            Pattern.compile("^/topic/exams/(\\d{1,9})/(submissions|alerts|status|evidence|integrity)$");
    // v1.10: tiến độ bài tập thực hành – phạm vi phòng của bài tập (như ca thi)
    private static final Pattern WORKSPACE = Pattern.compile("^/topic/workspaces/(\\d{1,9})/(progress|grading)$"); // v1.16: + grading
    // v1.8.7: thêm /ack – Admin báo đã nhận 1 khung hình (RemoteFrameFlow giữ độ trễ thấp)
    // v1.12: monitor (chọn màn hình), clipboard (đặt), clipboard-get (xin) – docs/03 Mục 17.4
    // v1.18: quality (chế độ chất lượng thích ứng mạng – docs/03 Mục 17.4)
    private static final Pattern REMOTE_INPUT =
            Pattern.compile("^/app/remote/(\\d{1,9})/(input|ack|monitor|clipboard|clipboard-get|quality)$");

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
        m = WORKSPACE.matcher(destination);
        if (m.matches()) return new Target(Kind.WORKSPACE, Integer.valueOf(m.group(1)));
        return null;
    }

    /** SEND chỉ được tới /app/remote/{computerId}/(input|ack|monitor|clipboard|clipboard-get|quality). @return computerId, null nếu không hợp lệ. */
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
