package vn.edu.vku.labmaster.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import vn.edu.vku.labmaster.tcp.ClientSession;
import vn.edu.vku.labmaster.tcp.Opcode;
import vn.edu.vku.labmaster.websocket.ComputerStatusPublisher;

import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.LongSupplier;

/**
 * v1.18 – Điều khiển từ xa thích ứng mạng (docs/05, docs/03 Mục 7.1 + 17.4, ADR-021). Mỗi ~2 s có hình, đọc thống kê
 * cửa sổ của {@link RemoteFrameFlow} (RTT Server → Admin → ack, khung bỏ) và quyết định mức chất lượng 0–4 (bảng mức ở
 * docs/01 {@code REMOTE_QUALITY}) mà Agent phải áp dụng:
 * <ul>
 *   <li>q = RTT trung bình − RTT nhỏ nhất 20 s (độ trễ xếp hàng do thiếu băng thông). Không có mẫu RTT (Admin cũ) →
 *       không tự đổi mức.</li>
 *   <li>Xấu: q ≥ 150 ms, hoặc bỏ ≥ 50% khung và q ≥ 60 ms → hạ 1 mức. Tốt: q ≤ 40 ms và bỏ ≤ 20% → sau 3 cửa sổ tốt liên
 *       tiếp (8 nếu mức đích vừa bị hạ trong 60 s – chống dao động) → nâng 1 mức.</li>
 *   <li>Chế độ HIGH / BALANCED / LOW cố định mức 0 / 2 / 4. Chế độ nhớ theo máy tới khi Server khởi động lại; hết người
 *       xem → quên mọi thứ khác (phiên mới bắt đầu ở mức 0 / mức của chế độ).</li>
 * </ul>
 * Không có luồng riêng: đánh giá do khung SCREEN_FRAME tới ({@code RemoteDesktopHandler}). Gửi REMOTE_QUALITY / phát sự
 * kiện QUALITY NGOÀI khóa trạng thái (ClientSession tự giữ khóa ghi – Single Writer).
 */
@Service
public class RemoteQualityController {

    private static final Logger log = LoggerFactory.getLogger(RemoteQualityController.class);

    public static final int MAX_LEVEL = 4;
    public static final long WINDOW_MS = 2000;
    static final long BAD_QUEUE_MS = 150;
    static final double BAD_DROP_RATIO = 0.5;
    static final long BAD_DROP_QUEUE_MS = 60;
    static final long GOOD_QUEUE_MS = 40;
    static final double GOOD_DROP_RATIO = 0.2;
    static final int STEP_UP_WINDOWS = 3;
    static final int STEP_UP_WINDOWS_AFTER_FAIL = 8;
    static final long FAIL_MEMORY_MS = 60_000;
    private static final long NEVER = Long.MIN_VALUE;

    /** Chế độ giảng viên chọn; {@code fixedLevel} = -1 với AUTO. */
    public enum Mode {
        AUTO(-1), HIGH(0), BALANCED(2), LOW(4);

        public final int fixedLevel;

        Mode(int fixedLevel) {
            this.fixedLevel = fixedLevel;
        }

        int startLevel() {
            return fixedLevel < 0 ? 0 : fixedLevel;
        }

        /** Tên chế độ (phân biệt hoa thường như docs) → Mode, null nếu không hợp lệ. */
        public static Mode parse(String s) {
            if (s == null) return null;
            for (Mode m : values()) if (m.name().equals(s)) return m;
            return null;
        }
    }

    private static final class State {
        int level;
        int goodWindows;
        long windowStart = NEVER;
        final long[] failedAt = new long[MAX_LEVEL + 1];
        Integer agentLevel, width, height;
        Map<String, Object> lastMetrics; // số đo cửa sổ gần nhất (để sự kiện đổi chế độ không làm mất huy hiệu)

        State(int level) {
            this.level = level;
            Arrays.fill(failedAt, NEVER);
        }
    }

    private final ConcurrentHashMap<Integer, Mode> modes = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<Integer, State> states = new ConcurrentHashMap<>();
    private final RemoteFrameFlow flow;
    private final ComputerStatusPublisher publisher;
    private final LongSupplier clock;

    @Autowired
    public RemoteQualityController(RemoteFrameFlow flow, ComputerStatusPublisher publisher) {
        this(flow, publisher, System::currentTimeMillis);
    }

    RemoteQualityController(RemoteFrameFlow flow, ComputerStatusPublisher publisher, LongSupplier clock) {
        this.flow = flow;
        this.publisher = publisher;
        this.clock = clock;
    }

    public static String topic(Integer computerId) {
        return "/topic/remote/" + computerId + "/info";
    }

    public static Map<String, Object> payload(Mode mode, int level) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("mode", mode.name());
        m.put("level", level);
        return m;
    }

    public Mode mode(Integer computerId) {
        return modes.getOrDefault(computerId, Mode.AUTO);
    }

    /** Mức Server đang yêu cầu (phiên chưa có → mức bắt đầu của chế độ). */
    public int level(Integer computerId) {
        State s = states.get(computerId);
        if (s == null) return mode(computerId).startLevel();
        synchronized (s) {
            return s.level;
        }
    }

    private State state(Integer computerId) {
        return states.computeIfAbsent(computerId, k -> new State(mode(k).startLevel()));
    }

    /**
     * Ngay sau START_REMOTE do phiên xem mới (addViewer) / StateRestorer gửi lại khi máy kết nối lại → gửi REMOTE_QUALITY
     * trạng thái hiện tại (phiên mới: mức 0 / mức của chế độ) và phát QUALITY (Admin biết Server hỗ trợ).
     */
    public void onStartRemote(ClientSession session) {
        if (session == null || session.computerId() == null) return;
        Integer id = session.computerId();
        State s = state(id);
        Mode mode = mode(id);
        int level;
        Map<String, Object> event;
        synchronized (s) {
            level = s.level;
            s.windowStart = NEVER; // cửa sổ mới bắt đầu ở khung kế tiếp
            event = event(id, mode, s, s.lastMetrics);
        }
        sendQuality(session, mode, level);
        publisher.send(topic(id), session.roomId(), event);
    }

    /** Giảng viên chọn chế độ ({@code /app/remote/{id}/quality}, đã phân quyền). */
    public void setMode(ClientSession session, Mode mode) {
        if (session == null || session.computerId() == null || mode == null) return;
        Integer id = session.computerId();
        modes.put(id, mode);
        State s = state(id);
        int level;
        Map<String, Object> event;
        synchronized (s) {
            s.level = mode.startLevel(); // AUTO → bắt đầu lại từ nét nhất rồi tự giảm
            s.goodWindows = 0;
            s.windowStart = NEVER;
            level = s.level;
            event = event(id, mode, s, s.lastMetrics);
        }
        log.info("Remote quality máy #{}: chế độ {} → mức {}", id, mode, level);
        sendQuality(session, mode, level);
        publisher.send(topic(id), session.roomId(), event);
    }

    /** Khung SCREEN_FRAME tới (đã forward hoặc bỏ) khi máy có người xem: đủ ≥ 2 s từ đầu cửa sổ → đánh giá. */
    public void onFrame(ClientSession session) {
        if (session == null || session.computerId() == null) return;
        Integer id = session.computerId();
        State s = state(id);
        Mode mode = mode(id);
        long now = clock.getAsLong();
        boolean changed = false;
        int oldLevel, level;
        Map<String, Object> event;
        synchronized (s) {
            if (s.windowStart == NEVER) { // cửa sổ đầu tiên của phiên / sau đổi chế độ: bỏ số liệu cũ
                s.windowStart = now;
                flow.snapshot(id);
                return;
            }
            long elapsed = now - s.windowStart;
            if (elapsed < WINDOW_MS) return;
            RemoteFrameFlow.WindowStats w = flow.snapshot(id);
            s.windowStart = now;
            oldLevel = s.level;
            Long queueMs = null;
            if (w.hasRtt()) { // q = độ trễ xếp hàng do băng thông
                long min = w.minRtt20s() >= 0 ? w.minRtt20s() : w.rttMin();
                queueMs = Math.max(0, Math.round(w.avgRtt() - min));
            }
            if (mode != Mode.AUTO) {
                s.level = mode.fixedLevel;
                s.goodWindows = 0;
            } else if (queueMs != null) {
                long attempts = w.forwarded() + w.dropped();
                evaluate(s, queueMs, attempts == 0 ? 0 : (double) w.dropped() / attempts, now);
            } // không có mẫu RTT (Admin cũ / chưa ack) → không tự đổi mức, giữ goodWindows
            s.lastMetrics = metrics(w, queueMs, elapsed);
            level = s.level;
            changed = level != oldLevel;
            event = event(id, mode, s, s.lastMetrics);
        }
        if (changed) {
            log.info("Remote quality máy #{}: mức {} → {} ({}, rtt {} ms, xếp hàng {} ms, bỏ {}%)", id, oldLevel, level,
                    mode, event.get("rttMs"), event.get("queueMs"), event.get("droppedPct"));
            sendQuality(session, mode, level);
        }
        publisher.send(topic(id), session.roomId(), event);
    }

    /** Luật AUTO (contract §5.2) – gọi trong khóa {@code s}. */
    private static void evaluate(State s, long q, double dropRatio, long now) {
        boolean bad = q >= BAD_QUEUE_MS || (dropRatio >= BAD_DROP_RATIO && q >= BAD_DROP_QUEUE_MS);
        boolean good = q <= GOOD_QUEUE_MS && dropRatio <= GOOD_DROP_RATIO;
        if (bad) {
            if (s.level < MAX_LEVEL) {
                s.failedAt[s.level] = now;
                s.level++;
            }
            s.goodWindows = 0;
        } else if (good) {
            s.goodWindows = Math.min(s.goodWindows + 1, STEP_UP_WINDOWS_AFTER_FAIL);
            if (s.level > 0) {
                int target = s.level - 1;
                boolean recentlyFailed = s.failedAt[target] != NEVER && now - s.failedAt[target] < FAIL_MEMORY_MS;
                int need = recentlyFailed ? STEP_UP_WINDOWS_AFTER_FAIL : STEP_UP_WINDOWS;
                if (s.goodWindows >= need) {
                    s.level = target;
                    s.goodWindows = 0;
                }
            }
        } else {
            s.goodWindows = 0;
        }
    }

    /** REMOTE_INFO.quality đã kiểm (RemoteInfoHandler) → nhớ mức / khung Agent đang áp dụng cho sự kiện QUALITY. */
    public void onAgentQuality(Integer computerId, Map<String, Object> quality) {
        if (computerId == null || quality == null) return;
        State s = state(computerId);
        synchronized (s) {
            s.agentLevel = (Integer) quality.get("level");
            s.width = (Integer) quality.get("width");
            s.height = (Integer) quality.get("height");
        }
    }

    /** Hết người xem: quên trạng thái (trừ chế độ) + trạng thái luồng hình. */
    public void reset(Integer computerId) {
        if (computerId == null) return;
        states.remove(computerId);
        flow.reset(computerId);
    }

    private void sendQuality(ClientSession session, Mode mode, int level) {
        if (session.isClosed()) return;
        session.sendJson(Opcode.REMOTE_QUALITY, payload(mode, level));
    }

    private static Map<String, Object> metrics(RemoteFrameFlow.WindowStats w, Long queueMs, long elapsedMs) {
        double secs = Math.max(1, elapsedMs) / 1000.0;
        long attempts = w.forwarded() + w.dropped();
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("rttMs", w.hasRtt() ? Math.round(w.avgRtt()) : null);
        m.put("queueMs", queueMs);
        m.put("deliveredFps", Math.round(w.forwarded() / secs * 10) / 10.0);
        m.put("droppedPct", attempts == 0 ? 0 : Math.round(100.0 * w.dropped() / attempts));
        m.put("kbps", Math.round(w.bytesForwarded() / 1024.0 / secs));
        return m;
    }

    private Map<String, Object> event(Integer id, Mode mode, State s, Map<String, Object> metrics) {
        Map<String, Object> e = new LinkedHashMap<>();
        e.put("type", "QUALITY");
        e.put("computerId", id);
        e.put("mode", mode.name());
        e.put("level", s.level);
        e.put("agentLevel", s.agentLevel);
        e.put("width", s.width);
        e.put("height", s.height);
        e.put("rttMs", metrics == null ? null : metrics.get("rttMs"));
        e.put("queueMs", metrics == null ? null : metrics.get("queueMs"));
        e.put("deliveredFps", metrics == null ? null : metrics.get("deliveredFps"));
        e.put("droppedPct", metrics == null ? null : metrics.get("droppedPct"));
        e.put("kbps", metrics == null ? null : metrics.get("kbps"));
        e.put("window", flow.window(id));
        return e;
    }
}
