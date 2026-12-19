package vn.edu.vku.labmaster.service;

import org.springframework.stereotype.Service;
import vn.edu.vku.labmaster.entity.SystemMetric;
import vn.edu.vku.labmaster.repository.SystemMetricRepository;
import vn.edu.vku.labmaster.tcp.ClientSession;
import vn.edu.vku.labmaster.websocket.ComputerStatusPublisher;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDateTime;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/** Giữ mẫu metrics 2s mới nhất trong bộ nhớ, đẩy realtime, ghi DB 30s/máy (docs/02 Mục 6). */
@Service
public class MetricService {

    public static final long DB_SAMPLE_INTERVAL_MS = 30_000;

    public record Latest(double cpuPercent, double ramPercent, double diskPercent) {}

    private final ConcurrentHashMap<Integer, Latest> latest = new ConcurrentHashMap<>();
    private final SystemMetricRepository repo;
    private final ComputerStatusPublisher publisher;
    private final AlertService alerts;

    private ActivityTracker activity;

    /** v1.12 (setter – giữ test cũ): ứng dụng đang dùng + thời gian rảnh (docs/03 Mục 17.1). */
    @org.springframework.beans.factory.annotation.Autowired
    public void setV112(ActivityTracker activity) {
        this.activity = activity;
    }

    public MetricService(SystemMetricRepository repo, ComputerStatusPublisher publisher, AlertService alerts) {
        this.repo = repo;
        this.publisher = publisher;
        this.alerts = alerts;
    }

    public void record(ClientSession session, double cpu, double ram, double disk) {
        record(session, cpu, ram, disk, null);
    }

    /**
     * v1.7 – {@code METRICS_REPORT.broadcast} (docs/01 §3): máy đang được chiếu báo chất lượng nhận hình. Chỉ giữ các
     * trường đã kiểm tra (fps 0–100, lossPercent 0–100, lastFrameAgeMs ≥ 0, state ∈ OK / DEGRADED / NO_SIGNAL);
     * sai → null (bỏ, không ảnh hưởng số liệu CPU/RAM).
     */
    public static Map<String, Object> parseBroadcast(com.fasterxml.jackson.databind.JsonNode b) {
        if (b == null || !b.isObject()) return null;
        String state = b.path("state").asText("");
        if (!java.util.Set.of("OK", "DEGRADED", "NO_SIGNAL").contains(state)) return null;
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("fps", clamp(b.path("fps").asDouble(0)));
        m.put("lossPercent", clamp(b.path("lossPercent").asDouble(0)));
        m.put("lastFrameAgeMs", b.path("lastFrameAgeMs").isNumber() ? Math.max(0, b.get("lastFrameAgeMs").asLong()) : null);
        m.put("state", state);
        return m;
    }

    public void record(ClientSession session, double cpu, double ram, double disk, Map<String, Object> broadcast) {
        record(session, cpu, ram, disk, broadcast, null, null);
    }

    /**
     * v1.12: {@code activeApp} / {@code idleSeconds} đã kiểm tra (null = không biết / không có cửa sổ) → ActivityTracker
     * (chỉ bộ nhớ + hàng đợi, không chặn luồng đọc) và thêm vào sự kiện {@code /topic/computers/metrics}.
     */
    public void record(ClientSession session, double cpu, double ram, double disk, Map<String, Object> broadcast,
                       vn.edu.vku.labmaster.dto.ActivityDtos.ActiveAppDto activeApp, Integer idleSeconds) {
        record(session, cpu, ram, disk, broadcast, activeApp, idleSeconds, null);
    }

    /** v1.22: thêm {@code openApps} – mọi cửa sổ đang mở trên màn hình (null = Agent cũ, không gửi trong sự kiện). */
    public void record(ClientSession session, double cpu, double ram, double disk, Map<String, Object> broadcast,
                       vn.edu.vku.labmaster.dto.ActivityDtos.ActiveAppDto activeApp, Integer idleSeconds,
                       java.util.List<vn.edu.vku.labmaster.dto.ActivityDtos.ActiveAppDto> openApps) {
        Integer id = session.computerId();
        // Gói đến "trễ" của phiên đã bị dọn (OfflineScanner / bị phiên mới thay thế): bỏ qua, nếu không sẽ ghi lại
        // latest (vừa forget) và có thể mở cảnh báo cho máy đã OFFLINE.
        if (id == null || session.isClosed()) return;
        Latest m = new Latest(clamp(cpu), clamp(ram), clamp(disk));
        latest.put(id, m);
        if (activity != null) {
            activity.onSample(id, session.roomId(), activeApp, idleSeconds);
            activity.onOpenApps(id, openApps);
        }

        Map<String, Object> ev = new LinkedHashMap<>();
        ev.put("computerId", id);
        ev.put("cpuPercent", m.cpuPercent());
        ev.put("ramPercent", m.ramPercent());
        ev.put("diskPercent", m.diskPercent());
        if (broadcast != null) ev.put("broadcast", broadcast);
        ev.put("activeApp", activeApp);     // v1.12 (null = không biết / không có cửa sổ)
        ev.put("idleSeconds", idleSeconds); // v1.12
        if (openApps != null) ev.put("openApps", openApps); // v1.22
        ev.put("timestamp", LocalDateTime.now());
        publisher.send("/topic/computers/metrics", session.roomId(), ev);
        // v1.3: cảnh báo vượt ngưỡng; kiểm tra phiên còn sống lần nữa TRONG khóa của AlertService (đua với onDisconnect)
        alerts.onMetrics(id, m.cpuPercent(), m.ramPercent(), m.diskPercent(), () -> !session.isClosed());

        long now = System.currentTimeMillis();
        if (now - session.lastMetricDbWriteMs() >= DB_SAMPLE_INTERVAL_MS) {
            session.setLastMetricDbWriteMs(now);
            repo.save(new SystemMetric(id, bd(m.cpuPercent()), bd(m.ramPercent()), bd(m.diskPercent())));
        }
    }

    public Latest latest(Integer computerId) {
        return latest.get(computerId);
    }

    public void forget(Integer computerId) {
        latest.remove(computerId);
    }

    private static double clamp(double v) {
        if (Double.isNaN(v)) return 0;
        double c = Math.max(0, Math.min(100, v));
        return Math.round(c * 10) / 10.0;
    }

    private static BigDecimal bd(double v) {
        return BigDecimal.valueOf(v).setScale(2, RoundingMode.HALF_UP);
    }
}
