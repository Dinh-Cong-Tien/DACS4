package vn.edu.vku.labmaster.service;

import com.fasterxml.jackson.databind.JsonNode;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import vn.edu.vku.labmaster.dto.ActivityDtos.ActiveAppDto;
import vn.edu.vku.labmaster.entity.ActivitySeverity;
import vn.edu.vku.labmaster.entity.ActivityType;
import vn.edu.vku.labmaster.entity.AppUsage;

import java.time.Duration;
import java.time.LocalDateTime;
import java.util.Objects;
import java.util.concurrent.ConcurrentHashMap;

/**
 * v1.12 – Ứng dụng đang dùng & thời gian rảnh theo từng máy, trong bộ nhớ (docs/05 Mục 12, docs/02 "app_usage").
 * Nhận mẫu từ METRICS_REPORT (2 s/lần) trên luồng đọc TCP → chỉ cập nhật bộ nhớ và đẩy việc ghi DB cho
 * {@link ActivityLog} (hàng đợi, không chặn).
 *
 * <p><b>Đoạn ứng dụng:</b> đổi tiến trình (so không phân biệt hoa thường) → đóng đoạn cũ tại thời điểm mẫu mới, mở đoạn
 * mới. Đổi tiêu đề trong cùng tiến trình KHÔNG tách đoạn (giữ tiêu đề cuối). {@code activeApp = null} (không có cửa sổ /
 * màn hình khóa Windows / Agent cũ) → đóng đoạn tại thời điểm mẫu. Buổi học của phòng đổi hoặc máy đổi phòng → đóng
 * đoạn, mở đoạn mới. &gt; 10 phút không có mẫu → đóng tại mẫu cuối cùng. Máy offline → đóng tại mẫu cuối cùng. Chỉ ghi
 * đoạn ≥ 5 giây.
 *
 * <p><b>Rảnh:</b> {@code idleSeconds} &gt; 300 → {@code IDLE_START} (at = now − idleSeconds); đang rảnh mà &lt; 60 →
 * {@code IDLE_END} (at = now). Vùng 60–300 giữ nguyên trạng thái (trễ để không nhấp nháy). Máy offline khi đang rảnh →
 * {@code IDLE_END} tại mẫu cuối (cặp IDLE luôn khép kín).
 */
@Service
public class ActivityTracker {

    public static final int IDLE_START_SECONDS = 300;
    public static final int IDLE_END_SECONDS = 60;
    public static final Duration MIN_SEGMENT = Duration.ofSeconds(5);
    public static final Duration MAX_GAP = Duration.ofMinutes(10);
    public static final int MAX_PROCESS = 80;
    public static final int MAX_TITLE = 200;

    /** Đoạn ứng dụng đang mở (bản chụp – an toàn để đọc ngoài khóa). */
    public record OpenSegment(String process, String title, LocalDateTime startedAt, LocalDateTime lastSeenAt,
                              Integer roomId, Integer sessionId) {}

    /** Giá trị mới nhất (17.1). */
    public record Latest(ActiveAppDto activeApp, Integer idleSeconds, java.util.List<ActiveAppDto> openApps) {
        public Latest(ActiveAppDto activeApp, Integer idleSeconds) {
            this(activeApp, idleSeconds, null);
        }
    }

    /** v1.22: tối đa số cửa sổ đang mở giữ lại mỗi máy (Agent gửi ≤ 20). */
    public static final int MAX_OPEN_APPS = 20;

    private static final class Segment {
        String process;
        String title;
        LocalDateTime startedAt;
        LocalDateTime lastSeenAt;
        Integer roomId;
        Integer sessionId;
    }

    private static final class State {
        ActiveAppDto app;
        Integer idle;
        java.util.List<ActiveAppDto> openApps;
        LocalDateTime lastSampleAt;
        Segment seg;
        boolean idleOpen;
    }

    private final ConcurrentHashMap<Integer, State> states = new ConcurrentHashMap<>();
    private final ActivityLog activity;

    public ActivityTracker(ActivityLog activity) {
        this.activity = activity;
    }

    // ------------------------------------------------------------------ phân tích METRICS_REPORT

    /** {@code activeApp}: object {process, title}; sai kiểu / process rỗng → null. Cắt process ≤ 80, title ≤ 200. */
    public static ActiveAppDto parseActiveApp(JsonNode n) {
        if (n == null || !n.isObject()) return null;
        JsonNode p = n.get("process");
        if (p == null || !p.isTextual()) return null;
        String process = clean(p.asText(), MAX_PROCESS);
        if (process == null) return null;
        JsonNode t = n.get("title");
        String title = t != null && t.isTextual() ? clean(t.asText(), MAX_TITLE) : null;
        return new ActiveAppDto(process, title);
    }

    /**
     * v1.22 {@code openApps}: mảng {process, title} các cửa sổ đang mở trên màn hình (không chỉ cửa sổ phía trước).
     * Thiếu / sai kiểu → null (Agent cũ: không biết); phần tử hỏng bị bỏ; tối đa {@link #MAX_OPEN_APPS}.
     */
    public static java.util.List<ActiveAppDto> parseOpenApps(JsonNode n) {
        if (n == null || !n.isArray()) return null;
        java.util.List<ActiveAppDto> out = new java.util.ArrayList<>();
        for (JsonNode e : n) {
            if (out.size() >= MAX_OPEN_APPS) break;
            ActiveAppDto a = parseActiveApp(e);
            if (a != null) out.add(a);
        }
        return java.util.List.copyOf(out);
    }

    /** v1.22: lưu danh sách cửa sổ đang mở của mẫu vừa nhận (gọi sau {@link #onSample}). */
    public void onOpenApps(Integer computerId, java.util.List<ActiveAppDto> openApps) {
        if (computerId == null) return;
        State st = states.get(computerId);
        if (st == null) return;
        synchronized (st) {
            st.openApps = openApps;
        }
    }

    /** {@code idleSeconds}: số nguyên ≥ 0 (kẹp ≤ 30 ngày); thiếu / sai kiểu → null (không biết). */
    public static Integer parseIdleSeconds(JsonNode n) {
        if (n == null || !n.isNumber()) return null;
        double v = n.asDouble();
        if (!Double.isFinite(v) || v < 0) return null;
        return (int) Math.min(v, 30L * 86_400);
    }

    private static String clean(String s, int max) {
        if (s == null) return null;
        StringBuilder b = new StringBuilder(s.length());
        s.codePoints().filter(cp -> !Character.isISOControl(cp)).forEach(b::appendCodePoint);
        String t = b.toString().strip();
        if (t.isEmpty()) return null;
        if (t.length() > max) {
            int end = max;
            if (Character.isHighSurrogate(t.charAt(end - 1))) end--; // không cắt đôi cặp surrogate
            t = t.substring(0, end);
        }
        return t;
    }

    // ------------------------------------------------------------------ mẫu / ngắt kết nối

    /** Một mẫu METRICS_REPORT của máy (luồng đọc TCP). Không chạm DB. */
    public void onSample(Integer computerId, Integer roomId, ActiveAppDto app, Integer idleSeconds) {
        if (computerId == null) return;
        LocalDateTime now = activity.now();
        Integer sessionId = activity.cachedSessionId(roomId);
        State st = states.computeIfAbsent(computerId, k -> new State());
        synchronized (st) {
            st.app = app;
            st.idle = idleSeconds;
            st.lastSampleAt = now;

            Segment seg = st.seg;
            if (seg != null && Duration.between(seg.lastSeenAt, now).compareTo(MAX_GAP) > 0) {
                close(computerId, seg, seg.lastSeenAt); // quá 10 phút không có mẫu
                seg = st.seg = null;
            }
            if (app == null) {
                if (seg != null) close(computerId, seg, now);
                st.seg = null;
            } else if (seg == null) {
                st.seg = open(app, now, roomId, sessionId);
            } else if (!seg.process.equalsIgnoreCase(app.process()) || !Objects.equals(seg.sessionId, sessionId)
                    || !Objects.equals(seg.roomId, roomId)) {
                close(computerId, seg, now);
                st.seg = open(app, now, roomId, sessionId);
            } else {
                if (app.title() != null) seg.title = app.title(); // chỉ đổi tiêu đề → không tách đoạn
                seg.lastSeenAt = now;
            }

            if (idleSeconds != null) {
                if (!st.idleOpen && idleSeconds > IDLE_START_SECONDS) {
                    st.idleOpen = true;
                    activity.record(computerId, roomId, ActivityType.IDLE_START, ActivitySeverity.INFO, null,
                            now.minusSeconds(idleSeconds));
                } else if (st.idleOpen && idleSeconds < IDLE_END_SECONDS) {
                    st.idleOpen = false;
                    activity.record(computerId, roomId, ActivityType.IDLE_END, ActivitySeverity.INFO, null, now);
                }
            }
        }
    }

    /** Máy offline (ComputerService.onDisconnect): đóng đoạn đang mở + khép IDLE tại mẫu cuối, quên trạng thái. */
    public void onDisconnect(Integer computerId, Integer roomId) {
        if (computerId == null) return;
        State st = states.remove(computerId);
        if (st == null) return;
        synchronized (st) {
            if (st.seg != null) close(computerId, st.seg, st.seg.lastSeenAt);
            st.seg = null;
            if (st.idleOpen) {
                st.idleOpen = false;
                activity.record(computerId, roomId, ActivityType.IDLE_END, ActivitySeverity.INFO, null,
                        st.lastSampleAt != null ? st.lastSampleAt : activity.now());
            }
        }
    }

    /** Đóng các đoạn đã quá 10 phút không có mẫu (Agent còn kết nối nhưng ngừng gửi activeApp). */
    @Scheduled(fixedDelay = 60_000, initialDelay = 60_000)
    public void sweep() {
        LocalDateTime now = activity.now();
        states.forEach((id, st) -> {
            synchronized (st) {
                Segment seg = st.seg;
                if (seg != null && Duration.between(seg.lastSeenAt, now).compareTo(MAX_GAP) > 0) {
                    close(id, seg, seg.lastSeenAt);
                    st.seg = null;
                }
            }
        });
    }

    private static Segment open(ActiveAppDto app, LocalDateTime now, Integer roomId, Integer sessionId) {
        Segment s = new Segment();
        s.process = app.process();
        s.title = app.title();
        s.startedAt = now;
        s.lastSeenAt = now;
        s.roomId = roomId;
        s.sessionId = sessionId;
        return s;
    }

    private void close(Integer computerId, Segment seg, LocalDateTime end) {
        if (end.isBefore(seg.startedAt)) end = seg.startedAt;
        Duration d = Duration.between(seg.startedAt, end);
        if (d.compareTo(MIN_SEGMENT) < 0) return;
        activity.appUsage(new AppUsage(computerId, seg.roomId, seg.sessionId, seg.process, seg.title, seg.startedAt, end,
                (int) Math.min(Integer.MAX_VALUE, d.getSeconds())));
    }

    // ------------------------------------------------------------------ đọc

    /** Giá trị mới nhất trong bộ nhớ; null nếu chưa có mẫu (máy offline / vừa nối lại). */
    public Latest latest(Integer computerId) {
        State st = computerId == null ? null : states.get(computerId);
        if (st == null) return null;
        synchronized (st) {
            return new Latest(st.app, st.idle, st.openApps);
        }
    }

    /** Đoạn ứng dụng đang mở (timeline 17.2 tính tới bây giờ); null nếu không có. */
    public OpenSegment openSegment(Integer computerId) {
        State st = computerId == null ? null : states.get(computerId);
        if (st == null) return null;
        synchronized (st) {
            Segment s = st.seg;
            return s == null ? null : new OpenSegment(s.process, s.title, s.startedAt, s.lastSeenAt, s.roomId, s.sessionId);
        }
    }

    /** Máy đang trong trạng thái rảnh (đã ghi IDLE_START, chưa IDLE_END). */
    public boolean isIdle(Integer computerId) {
        State st = computerId == null ? null : states.get(computerId);
        if (st == null) return false;
        synchronized (st) {
            return st.idleOpen;
        }
    }
}
