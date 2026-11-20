package vn.edu.vku.labmaster.service;

import jakarta.annotation.PostConstruct;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import vn.edu.vku.labmaster.dto.AlertDtos.AlertDto;
import vn.edu.vku.labmaster.dto.AlertDtos.AlertEvent;
import vn.edu.vku.labmaster.dto.AlertDtos.AlertRuleDto;
import vn.edu.vku.labmaster.dto.AlertDtos.AlertRuleUpdate;
import vn.edu.vku.labmaster.dto.ApiException;
import vn.edu.vku.labmaster.entity.AlertMetric;
import vn.edu.vku.labmaster.entity.AlertRule;
import vn.edu.vku.labmaster.entity.AlertStatus;
import vn.edu.vku.labmaster.entity.Computer;
import vn.edu.vku.labmaster.entity.ResourceAlert;
import vn.edu.vku.labmaster.entity.User;
import vn.edu.vku.labmaster.repository.AlertRuleRepository;
import vn.edu.vku.labmaster.repository.ComputerRepository;
import vn.edu.vku.labmaster.repository.ResourceAlertRepository;
import vn.edu.vku.labmaster.repository.UserRepository;
import vn.edu.vku.labmaster.security.AuthUser;
import vn.edu.vku.labmaster.websocket.ComputerStatusPublisher;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDateTime;
import java.util.*;
import java.util.function.BooleanSupplier;
import java.util.function.Function;
import java.util.function.LongSupplier;
import java.util.stream.Collectors;

/**
 * Cảnh báo tài nguyên (v1.3 – docs/05 Mục 7). {@link MetricService#record} gọi {@link #onMetrics} mỗi báo cáo 2s;
 * quy tắc được cache trong bộ nhớ, nạp lại khi ADMIN sửa. Mọi thao tác trên {@link AlertTracker} + ghi DB chạy trong
 * cùng 1 khóa (chỉ ghi DB khi chuyển trạng thái → rất ít) để OPEN/RESOLVE/ngắt kết nối không chen nhau.
 */
@Service
public class AlertService {

    private static final Logger log = LoggerFactory.getLogger(AlertService.class);
    public static final String TOPIC = "/topic/alerts";
    public static final int MAX_LIMIT = 500;

    private final AlertRuleRepository rulesRepo;
    private final ResourceAlertRepository alerts;
    private final ComputerRepository computers;
    private final UserRepository users;
    private final ComputerStatusPublisher publisher;
    private final AuditService audit;
    private final LongSupplier clock;

    private final AlertTracker tracker = new AlertTracker();
    private final Object lock = new Object();
    private volatile Map<AlertMetric, AlertTracker.Rule> rules;

    @Autowired
    public AlertService(AlertRuleRepository rulesRepo, ResourceAlertRepository alerts, ComputerRepository computers,
                        UserRepository users, ComputerStatusPublisher publisher, AuditService audit) {
        this(rulesRepo, alerts, computers, users, publisher, audit, System::currentTimeMillis);
    }

    /** Cho test: đồng hồ giả. */
    AlertService(AlertRuleRepository rulesRepo, ResourceAlertRepository alerts, ComputerRepository computers,
                 UserRepository users, ComputerStatusPublisher publisher, AuditService audit, LongSupplier clock) {
        this.rulesRepo = rulesRepo;
        this.alerts = alerts;
        this.computers = computers;
        this.users = users;
        this.publisher = publisher;
        this.audit = audit;
        this.clock = clock;
    }

    /**
     * Khởi động – chạy khi tạo bean, TRƯỚC các ApplicationRunner (TCP chưa nhận Agent): trạng thái bộ nhớ đã mất
     * nên mọi cảnh báo OPEN cũ → RESOLVED (resolved_at = now). Lỗi DB chỉ ghi log, không chặn khởi động.
     */
    @PostConstruct
    void onStartup() {
        try {
            int n = alerts.resolveAllOpen(LocalDateTime.now());
            if (n > 0) log.info("Đóng {} cảnh báo tài nguyên còn OPEN từ lần chạy trước", n);
        } catch (Exception e) {
            log.error("Không đóng được cảnh báo OPEN khi khởi động: {}", e.toString());
        }
        try {
            reloadRules();
        } catch (Exception e) {
            log.error("Không nạp được alert_rules: {}", e.toString());
        }
    }

    // ------------------------------------------------------------------ đánh giá metrics

    /** Như {@link #onMetrics(Integer, double, double, double, BooleanSupplier)} với phiên luôn còn sống (test). */
    public void onMetrics(Integer computerId, double cpu, double ram, double disk) {
        onMetrics(computerId, cpu, ram, disk, () -> true);
    }

    /**
     * Gọi từ luồng TCP mỗi METRICS_REPORT. Không bao giờ ném lỗi ra ngoài (không làm chết luồng đọc).
     *
     * @param sessionAlive kiểm tra LẠI bên trong khóa: phiên đã bị đóng (OfflineScanner / mất kết nối / bị thay thế)
     *                     trong lúc luồng đọc còn đang xử lý gói này → bỏ qua. Nếu không, {@link #onDisconnect} chạy
     *                     trước rồi mẫu "trễ" này lại mở cảnh báo mới (DISK duration 0) cho máy đã OFFLINE → OPEN mãi.
     */
    public void onMetrics(Integer computerId, double cpu, double ram, double disk, BooleanSupplier sessionAlive) {
        if (computerId == null) return;
        long now = clock.getAsLong();
        synchronized (lock) {
            if (!sessionAlive.getAsBoolean()) return;
            // Đọc quy tắc TRONG khóa: updateRule (tắt quy tắc) nạp lại + đóng cảnh báo cũng trong khóa này, nên luồng
            // metrics không thể dùng bản quy tắc cũ (còn bật) để mở lại cảnh báo vừa bị đóng.
            Map<AlertMetric, AlertTracker.Rule> r = rules();
            evaluate(computerId, AlertMetric.CPU, r.get(AlertMetric.CPU), cpu, now);
            evaluate(computerId, AlertMetric.RAM, r.get(AlertMetric.RAM), ram, now);
            evaluate(computerId, AlertMetric.DISK, r.get(AlertMetric.DISK), disk, now);
        }
    }

    private void evaluate(int computerId, AlertMetric metric, AlertTracker.Rule rule, double value, long now) {
        try {
            AlertTracker.Decision d = tracker.observe(computerId, metric, rule, value, now);
            switch (d.kind()) {
                case OPEN -> open(computerId, metric, rule, d);
                case RESOLVE -> resolve(d);
                case NONE -> { }
            }
        } catch (Exception e) {
            log.error("Lỗi xử lý cảnh báo {} máy #{}: {}", metric, computerId, e.toString());
        }
    }

    private void open(int computerId, AlertMetric metric, AlertTracker.Rule rule, AlertTracker.Decision d) {
        ResourceAlert a;
        try {
            a = alerts.save(new ResourceAlert(computerId, metric, bd(rule.threshold()), bd(d.peak())));
        } catch (DataIntegrityViolationException dup) {
            // DB đã có cảnh báo OPEN cho (máy, chỉ số) mà bộ nhớ không biết (vd. lần đóng trước bị lỗi DB) → vi phạm
            // uq_alert_open. Nhận lại cảnh báo đó thay vì INSERT lỗi lặp lại mỗi 2 giây; không đẩy OPENED lần nữa.
            ResourceAlert existing = alerts.findOpen(computerId, metric).orElseThrow(() -> dup);
            tracker.opened(computerId, metric, existing.getId(),
                    Math.max(d.peak(), existing.getPeakPercent().doubleValue()));
            log.warn("Cảnh báo {} máy #{} đã OPEN sẵn trong DB (#{}) → tiếp tục theo dõi", metric, computerId, existing.getId());
            return;
        }
        tracker.opened(computerId, metric, a.getId(), d.peak());
        log.info("Cảnh báo {} máy #{}: {}% ≥ {}%", metric, computerId, d.peak(), rule.threshold());
        publish("OPENED", a);
    }

    /** Máy mất kết nối → đóng mọi cảnh báo OPEN của máy, xóa trạng thái. */
    public void onDisconnect(Integer computerId) {
        if (computerId == null) return;
        synchronized (lock) {
            for (AlertTracker.Decision d : tracker.clearComputer(computerId)) safeResolve(d);
        }
    }

    private void safeResolve(AlertTracker.Decision d) {
        try {
            resolve(d);
        } catch (Exception e) {
            log.error("Không đóng được cảnh báo #{}: {}", d.alertId(), e.toString());
        }
    }

    private void resolve(AlertTracker.Decision d) {
        if (alerts.resolve(d.alertId(), bd(d.peak()), LocalDateTime.now()) > 0) {
            alerts.findById(d.alertId()).ifPresent(a -> publish("RESOLVED", a));
        }
    }

    // ------------------------------------------------------------------ quy tắc

    private Map<AlertMetric, AlertTracker.Rule> rules() {
        Map<AlertMetric, AlertTracker.Rule> r = rules;
        if (r == null) {
            try {
                r = reloadRules();
            } catch (Exception e) {
                log.error("Không nạp được alert_rules: {}", e.toString());
                return Map.of();
            }
        }
        return r;
    }

    private Map<AlertMetric, AlertTracker.Rule> reloadRules() {
        Map<AlertMetric, AlertTracker.Rule> m = new EnumMap<>(AlertMetric.class);
        for (AlertRule ar : rulesRepo.findAll()) {
            m.put(ar.getMetric(), new AlertTracker.Rule(ar.getThresholdPercent().doubleValue(), ar.getDurationSeconds(), ar.isEnabled()));
        }
        rules = m;
        return m;
    }

    public List<AlertRuleDto> listRules() {
        Map<AlertMetric, AlertRule> byMetric = rulesRepo.findAll().stream()
                .collect(Collectors.toMap(AlertRule::getMetric, Function.identity()));
        List<AlertRuleDto> out = new ArrayList<>();
        for (AlertMetric m : AlertMetric.values()) { // thứ tự CPU, RAM, DISK
            AlertRule r = byMetric.get(m);
            if (r != null) out.add(toDto(r));
        }
        return out;
    }

    /** ADMIN sửa ngưỡng. Ngưỡng 50–100, thời gian 0–3600 s (sai → 400); chỉ số lạ → 404. */
    public AlertRuleDto updateRule(String metricName, AlertRuleUpdate req, AuthUser user) {
        AlertMetric metric = parseMetric(metricName);
        AlertRule r = rulesRepo.findById(metric).orElseThrow(() -> ApiException.notFound("Không có quy tắc cho " + metric));
        if (req == null) throw ApiException.badRequest("Body trống");
        double thr = req.thresholdPercent() != null ? req.thresholdPercent() : r.getThresholdPercent().doubleValue();
        int dur = req.durationSeconds() != null ? req.durationSeconds() : r.getDurationSeconds();
        boolean enabled = req.enabled() != null ? req.enabled() : r.isEnabled();
        validateRule(thr, dur);
        r.setThresholdPercent(bd(thr));
        r.setDurationSeconds(dur);
        r.setEnabled(enabled);
        rulesRepo.save(r);
        synchronized (lock) {
            reloadRules();
            if (!enabled) { // tắt quy tắc → đóng mọi cảnh báo OPEN của chỉ số đó
                for (AlertTracker.Decision d : tracker.clearMetric(metric)) safeResolve(d);
                for (ResourceAlert a : alerts.findByStatusAndMetric(AlertStatus.OPEN, metric)) {
                    safeResolve(new AlertTracker.Decision(AlertTracker.Kind.RESOLVE, metric, a.getId(), a.getPeakPercent().doubleValue()));
                }
            }
        }
        audit.log(user.id(), null, "UPDATE_ALERT_RULE",
                metric + ": threshold=" + strip(thr) + "%, duration=" + dur + "s, enabled=" + enabled);
        return toDto(r);
    }

    static AlertMetric parseMetric(String s) {
        try {
            return AlertMetric.valueOf(s == null ? "" : s.trim().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException e) {
            throw ApiException.notFound("Không có chỉ số " + s + " (CPU, RAM, DISK)");
        }
    }

    static void validateRule(double threshold, int durationSeconds) {
        if (Double.isNaN(threshold) || threshold < 50 || threshold > 100) {
            throw ApiException.badRequest("thresholdPercent phải từ 50 đến 100");
        }
        if (durationSeconds < 0 || durationSeconds > 3600) {
            throw ApiException.badRequest("durationSeconds phải từ 0 đến 3600");
        }
    }

    // ------------------------------------------------------------------ REST

    /** status: OPEN | ALL (mặc định ALL); limit kẹp về 1–500; mới nhất trước. */
    /** Không lọc theo phòng (ADMIN / nội bộ). */
    public List<AlertDto> list(String status, Integer computerId, int limit) {
        return list(status, computerId, limit, null);
    }

    /**
     * allowedRooms = null → mọi phòng (ADMIN); ngược lại chỉ cảnh báo của máy đang ở các phòng này (lọc bằng SQL
     * TRƯỚC limit – không cắt mất kết quả). Tập rỗng → [].
     */
    public List<AlertDto> list(String status, Integer computerId, int limit, Set<Integer> allowedRooms) {
        String st = status == null || status.isBlank() ? "ALL" : status.trim().toUpperCase(Locale.ROOT);
        if (!st.equals("OPEN") && !st.equals("ALL")) throw ApiException.badRequest("status phải là OPEN hoặc ALL");
        if (allowedRooms != null && allowedRooms.isEmpty()) return List.of(); // giáo viên chưa được phân công phòng nào
        PageRequest page = PageRequest.of(0, Math.max(1, Math.min(limit, MAX_LIMIT)));
        boolean open = st.equals("OPEN");
        List<ResourceAlert> rows;
        if (computerId == null && allowedRooms != null) {
            rows = open ? alerts.findOpenInRoomsNewestFirst(allowedRooms, page) : alerts.findInRoomsNewestFirst(allowedRooms, page);
        } else if (computerId == null) {
            rows = open ? alerts.findOpenNewestFirst(page) : alerts.findAllByOrderByStartedAtDescIdDesc(page);
        } else {
            rows = open ? alerts.findOpenByComputerNewestFirst(computerId, page)
                    : alerts.findByComputerIdOrderByStartedAtDescIdDesc(computerId, page);
        }
        return toDtos(rows);
    }

    /**
     * Xác nhận (idempotent: đã xác nhận → trả nguyên trạng, không đổi người xác nhận, không đẩy sự kiện).
     * Hai người bấm cùng lúc: UPDATE có điều kiện chỉ cho 1 người thắng → chỉ người đó đẩy ACKED + ghi audit.
     */
    public AlertDto acknowledge(Long id, AuthUser user) {
        return acknowledge(id, user, computerId -> { });
    }

    /** v1.5: requireComputer(alert.computerId) chạy TRƯỚC mọi thay đổi (404 / 403 ROOM_FORBIDDEN). */
    public AlertDto acknowledge(Long id, AuthUser user, java.util.function.Consumer<Integer> requireComputer) {
        ResourceAlert a = alerts.findById(id).orElseThrow(() -> ApiException.notFound("Không tìm thấy cảnh báo #" + id));
        requireComputer.accept(a.getComputerId());
        if (a.getAcknowledgedAt() != null) return toDto(a);
        boolean won = alerts.acknowledge(id, user.id(), LocalDateTime.now()) > 0;
        ResourceAlert fresh = alerts.findById(id).orElse(a);
        AlertDto dto = toDto(fresh);
        if (won) {
            publisher.send(TOPIC, dto.roomId(), new AlertEvent("ACKED", dto));
            audit.log(user.id(), fresh.getComputerId(), "ACK_ALERT", fresh.getMetric() + " #" + fresh.getId());
        }
        return dto;
    }

    // ------------------------------------------------------------------ DTO

    private void publish(String event, ResourceAlert a) {
        AlertDto dto = toDto(a);
        publisher.send(TOPIC, dto.roomId(), new AlertEvent(event, dto)); // nhãn = phòng HIỆN TẠI của máy
    }

    private AlertDto toDto(ResourceAlert a) {
        return toDtos(List.of(a)).get(0);
    }

    /** Cảnh báo còn OPEN: đỉnh = max(DB, bộ nhớ) – DB chỉ giữ giá trị lúc mở cho tới khi đóng. */
    private double livePeak(ResourceAlert a) {
        double db = a.getPeakPercent().doubleValue();
        if (a.getStatus() != AlertStatus.OPEN || a.getId() == null) return db;
        Double mem;
        synchronized (lock) {
            mem = tracker.openPeak(a.getComputerId(), a.getMetric(), a.getId());
        }
        return mem == null ? db : Math.max(db, bd(mem).doubleValue());
    }

    private List<AlertDto> toDtos(List<ResourceAlert> rows) {
        Set<Integer> cids = rows.stream().map(ResourceAlert::getComputerId).collect(Collectors.toSet());
        Set<Integer> uids = rows.stream().map(ResourceAlert::getAcknowledgedBy).filter(Objects::nonNull).collect(Collectors.toSet());
        Map<Integer, Computer> comps = computers.findAllById(cids).stream().collect(Collectors.toMap(Computer::getId, Function.identity()));
        Map<Integer, String> names = uids.isEmpty() ? Map.of()
                : users.findAllById(uids).stream().collect(Collectors.toMap(User::getId, User::getUsername));
        return rows.stream().map(a -> {
            Computer c = comps.get(a.getComputerId());
            return new AlertDto(a.getId(), a.getComputerId(), c == null ? null : c.getComputerName(),
                    c == null ? null : c.getRoomId(), a.getMetric().name(),
                    a.getThresholdPercent().doubleValue(), livePeak(a), a.getStatus().name(),
                    a.getStartedAt(), a.getResolvedAt(),
                    a.getAcknowledgedBy() == null ? null : names.getOrDefault(a.getAcknowledgedBy(), "#" + a.getAcknowledgedBy()),
                    a.getAcknowledgedAt());
        }).toList();
    }

    private static AlertRuleDto toDto(AlertRule r) {
        return new AlertRuleDto(r.getMetric().name(), r.getThresholdPercent().doubleValue(), r.getDurationSeconds(), r.isEnabled());
    }

    private static BigDecimal bd(double v) {
        return BigDecimal.valueOf(Math.max(0, Math.min(100, v))).setScale(2, RoundingMode.HALF_UP);
    }

    private static String strip(double v) {
        return BigDecimal.valueOf(v).stripTrailingZeros().toPlainString();
    }
}
