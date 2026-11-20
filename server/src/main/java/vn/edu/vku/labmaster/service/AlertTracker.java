package vn.edu.vku.labmaster.service;

import vn.edu.vku.labmaster.entity.AlertMetric;

import java.util.ArrayList;
import java.util.EnumMap;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Map;

/**
 * Máy trạng thái cảnh báo tài nguyên (v1.3 – docs/05 Mục 7), thuần bộ nhớ, không phụ thuộc Spring/DB → test bằng đồng hồ giả.
 *
 * <p>Theo từng cặp (máy, chỉ số):
 * <ul>
 *   <li>giá trị ≥ ngưỡng → ghi nhớ {@code exceedSince}; khi {@code now - exceedSince ≥ duration} và chưa có cảnh báo OPEN
 *       → {@link Kind#OPEN} (đỉnh = giá trị hiện tại). Lớp gọi lưu DB rồi báo lại bằng {@link #opened}.</li>
 *   <li>đang OPEN → theo dõi đỉnh (peak) trong bộ nhớ.</li>
 *   <li>chưa OPEN và giá trị &lt; ngưỡng → xóa {@code exceedSince} (phải vượt ngưỡng <b>liên tục</b> mới mở).</li>
 *   <li>đang OPEN và giá trị &lt; ngưỡng − 5 (trễ / hysteresis, tránh bật-tắt liên tục quanh ngưỡng) → {@link Kind#RESOLVE} kèm đỉnh;
 *       nằm trong dải [ngưỡng − 5, ngưỡng) → vẫn OPEN.</li>
 * </ul>
 * Không thread-safe: lớp gọi ({@link AlertService}) đồng bộ hóa.
 */
public class AlertTracker {

    public static final double HYSTERESIS = 5.0;

    public record Rule(double threshold, int durationSeconds, boolean enabled) {}

    public enum Kind { NONE, OPEN, RESOLVE }

    /** alertId chỉ có với RESOLVE; peak: đỉnh cần lưu. */
    public record Decision(Kind kind, AlertMetric metric, Long alertId, double peak) {
        static final Decision NONE = new Decision(Kind.NONE, null, null, 0);
    }

    private static final class State {
        Long exceedSince;
        Long alertId;
        double peak;
    }

    private final Map<Integer, EnumMap<AlertMetric, State>> states = new HashMap<>();

    public Decision observe(int computerId, AlertMetric metric, Rule rule, double value, long nowMs) {
        if (rule == null || !rule.enabled()) {
            State st = get(computerId, metric, false);
            if (st != null && st.alertId == null) st.exceedSince = null;
            return Decision.NONE;
        }
        State st = get(computerId, metric, true);
        if (st.alertId != null) { // đang OPEN
            if (value < rule.threshold() - HYSTERESIS) {
                Decision d = new Decision(Kind.RESOLVE, metric, st.alertId, st.peak);
                st.alertId = null;
                st.exceedSince = null;
                st.peak = 0;
                return d;
            }
            st.peak = Math.max(st.peak, value);
            return Decision.NONE;
        }
        if (value >= rule.threshold()) {
            if (st.exceedSince == null) st.exceedSince = nowMs;
            if (nowMs - st.exceedSince >= rule.durationSeconds() * 1000L) {
                return new Decision(Kind.OPEN, metric, null, value);
            }
        } else {
            // "liên tục ≥ ngưỡng trong duration": chỉ một mẫu dưới ngưỡng là đếm lại từ đầu.
            // Hysteresis chỉ áp dụng khi ĐÓNG cảnh báo, tránh bật-tắt liên tục quanh ngưỡng.
            st.exceedSince = null;
        }
        return Decision.NONE;
    }

    /** Lớp gọi đã lưu cảnh báo OPEN thành công. */
    public void opened(int computerId, AlertMetric metric, long alertId, double peak) {
        State st = get(computerId, metric, true);
        st.alertId = alertId;
        st.peak = peak;
    }

    public boolean isOpen(int computerId, AlertMetric metric) {
        State st = get(computerId, metric, false);
        return st != null && st.alertId != null;
    }

    /**
     * Đỉnh đang theo dõi trong bộ nhớ của cảnh báo {@code alertId} (chỉ khi cảnh báo đó còn OPEN ở tracker).
     * Dùng để REST/STOMP hiện đỉnh mới nhất thay cho giá trị lúc mở (đỉnh chỉ ghi DB khi đóng).
     * @return null nếu tracker không còn giữ cảnh báo này
     */
    public Double openPeak(int computerId, AlertMetric metric, long alertId) {
        State st = get(computerId, metric, false);
        return st != null && st.alertId != null && st.alertId == alertId ? st.peak : null;
    }

    /** Máy mất kết nối: trả các cảnh báo OPEN cần đóng và xóa toàn bộ trạng thái của máy. */
    public List<Decision> clearComputer(int computerId) {
        List<Decision> out = new ArrayList<>();
        EnumMap<AlertMetric, State> m = states.remove(computerId);
        if (m != null) m.forEach((metric, st) -> {
            if (st.alertId != null) out.add(new Decision(Kind.RESOLVE, metric, st.alertId, st.peak));
        });
        return out;
    }

    /** Tắt quy tắc của 1 chỉ số: trả các cảnh báo OPEN của chỉ số đó và xóa trạng thái. */
    public List<Decision> clearMetric(AlertMetric metric) {
        List<Decision> out = new ArrayList<>();
        for (Iterator<EnumMap<AlertMetric, State>> it = states.values().iterator(); it.hasNext(); ) {
            EnumMap<AlertMetric, State> m = it.next();
            State st = m.remove(metric);
            if (st != null && st.alertId != null) out.add(new Decision(Kind.RESOLVE, metric, st.alertId, st.peak));
            if (m.isEmpty()) it.remove();
        }
        return out;
    }

    int trackedComputers() {
        return states.size();
    }

    private State get(int computerId, AlertMetric metric, boolean create) {
        EnumMap<AlertMetric, State> m = states.get(computerId);
        if (m == null) {
            if (!create) return null;
            m = new EnumMap<>(AlertMetric.class);
            states.put(computerId, m);
        }
        State st = m.get(metric);
        if (st == null && create) {
            st = new State();
            m.put(metric, st);
        }
        return st;
    }
}
