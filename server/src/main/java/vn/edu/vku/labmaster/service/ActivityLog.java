package vn.edu.vku.labmaster.service;

import jakarta.annotation.PostConstruct;
import jakarta.annotation.PreDestroy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import vn.edu.vku.labmaster.entity.ActivityEvent;
import vn.edu.vku.labmaster.entity.ActivitySeverity;
import vn.edu.vku.labmaster.entity.ActivityType;
import vn.edu.vku.labmaster.entity.AppUsage;
import vn.edu.vku.labmaster.entity.ClassSession;
import vn.edu.vku.labmaster.entity.Computer;
import vn.edu.vku.labmaster.repository.ActivityEventRepository;
import vn.edu.vku.labmaster.repository.AppUsageRepository;
import vn.edu.vku.labmaster.repository.ClassSessionRepository;
import vn.edu.vku.labmaster.repository.ComputerRepository;
import vn.edu.vku.labmaster.repository.UserRepository;
import vn.edu.vku.labmaster.tcp.ClientSession;

import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.function.LongSupplier;
import java.util.function.Supplier;

/**
 * v1.12 – Nhật ký hoạt động từng máy (docs/05 Mục 12): {@code activity_events} + {@code app_usage}.
 *
 * <p>Mọi lời gọi {@code record*} / {@link #appUsage} chỉ đưa 1 phần tử vào hàng đợi trong bộ nhớ (không chạm DB) → an
 * toàn khi gọi từ luồng đọc TCP, luồng STOMP, request REST hay khi đang giữ lock phòng. Một luồng nền duy nhất
 * ({@code activity-writer}) gom và ghi theo lô mỗi {@value #FLUSH_SECONDS} s. Server tắt đột ngột → mất tối đa vài giây
 * dữ liệu (chấp nhận được – docs/05 Mục 12).
 *
 * <p>{@code session_id} = buổi đang mở của phòng, tra bằng bộ đệm theo phòng (làm mới tối đa mỗi
 * {@value #SESSION_TTL_MS} ms trên luồng ghi; {@code ClassSessionService} báo ngay khi bắt đầu / kết thúc buổi).
 */
@Service
public class ActivityLog {

    private static final Logger log = LoggerFactory.getLogger(ActivityLog.class);

    public static final int FLUSH_SECONDS = 3;
    public static final long SESSION_TTL_MS = 15_000;
    public static final int MAX_DETAIL = 300;
    static final int QUEUE_CAPACITY = 50_000;

    /** Sự kiện chờ ghi. {@code roomId} null → tra phòng hiện tại của máy lúc ghi; {@code viewerUserId} → detail = tên người xem. */
    record PendingEvent(Integer computerId, Integer roomId, ActivityType type, ActivitySeverity severity, String detail,
                        LocalDateTime at, Integer viewerUserId) {}

    private record CachedSession(Integer sessionId, long loadedAtMs) {}

    private final ActivityEventRepository events;
    private final AppUsageRepository apps;
    private final ClassSessionRepository sessions;
    private final ComputerRepository computers;
    private final UserRepository users;

    private final LinkedBlockingQueue<Object> queue = new LinkedBlockingQueue<>(QUEUE_CAPACITY);
    private final ConcurrentHashMap<Integer, CachedSession> sessionCache = new ConcurrentHashMap<>();
    private final Set<Integer> refreshing = ConcurrentHashMap.newKeySet();
    private volatile ScheduledExecutorService writer;
    private volatile long lastDropWarnMs;

    private Supplier<LocalDateTime> clock = () -> LocalDateTime.now().truncatedTo(ChronoUnit.MICROS);
    private LongSupplier millis = System::currentTimeMillis;

    public ActivityLog(ActivityEventRepository events, AppUsageRepository apps, ClassSessionRepository sessions,
                       ComputerRepository computers, UserRepository users) {
        this.events = events;
        this.apps = apps;
        this.sessions = sessions;
        this.computers = computers;
        this.users = users;
    }

    /** Chỉ cho unit test. */
    void setClock(Supplier<LocalDateTime> clock, LongSupplier millis) {
        this.clock = clock;
        this.millis = millis;
    }

    @PostConstruct
    void startWriter() {
        ScheduledExecutorService ex = Executors.newSingleThreadScheduledExecutor(r -> {
            Thread t = new Thread(r, "activity-writer");
            t.setDaemon(true);
            return t;
        });
        ex.scheduleWithFixedDelay(this::safeFlush, FLUSH_SECONDS, FLUSH_SECONDS, TimeUnit.SECONDS);
        writer = ex;
    }

    @PreDestroy
    void stopWriter() {
        ScheduledExecutorService ex = writer;
        writer = null;
        if (ex != null) {
            ex.shutdown();
            try {
                ex.awaitTermination(5, TimeUnit.SECONDS);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        }
        safeFlush(); // ghi nốt phần còn lại (DataSource vẫn còn khi bean này bị hủy trước)
    }

    public LocalDateTime now() {
        return clock.get();
    }

    // ------------------------------------------------------------------ ghi (không chặn)

    public void record(ClientSession s, ActivityType type, ActivitySeverity severity, String detail) {
        if (s == null || s.computerId() == null) return;
        enqueue(new PendingEvent(s.computerId(), s.roomId(), type, severity, clip(detail), now(), null));
    }

    public void record(Computer c, ActivityType type, ActivitySeverity severity, String detail) {
        if (c == null || c.getId() == null) return;
        enqueue(new PendingEvent(c.getId(), c.getRoomId(), type, severity, clip(detail), now(), null));
    }

    /** @param roomId null → phòng hiện tại của máy (tra lúc ghi). @param at null → bây giờ. */
    public void record(Integer computerId, Integer roomId, ActivityType type, ActivitySeverity severity, String detail,
                       LocalDateTime at) {
        if (computerId == null || type == null) return;
        enqueue(new PendingEvent(computerId, roomId, type, severity, clip(detail), at == null ? now() : at, null));
    }

    /** REMOTE_START / REMOTE_STOP: detail = tên người xem (tra {@code users} trên luồng ghi, không chặn người gọi). */
    public void recordViewer(Integer computerId, Integer roomId, ActivityType type, Integer viewerUserId) {
        if (computerId == null) return;
        enqueue(new PendingEvent(computerId, roomId, type, ActivitySeverity.INFO, null, now(),
                viewerUserId == null || viewerUserId < 0 ? null : viewerUserId));
    }

    /** Đoạn ứng dụng đã đóng (ActivityTracker đã lọc ≥ 5 s). */
    public void appUsage(AppUsage row) {
        if (row != null) enqueue(row);
    }

    /** Đã hẹn 1 lần ghi sớm (tránh dồn nhiều lệnh ghi khi có nhiều sự kiện quan trọng liên tiếp). */
    private final java.util.concurrent.atomic.AtomicBoolean urgentFlushScheduled = new java.util.concurrent.atomic.AtomicBoolean();

    private void enqueue(Object item) {
        boolean urgent = item instanceof PendingEvent pe && pe.severity() != ActivitySeverity.INFO;
        if (queue.offer(item)) {
            // Sự kiện WARN/CRIT (USB, vi phạm…) ghi NGAY: giảng viên bấm thông báo mở tab Thiết bị USB / Dòng thời gian
            // thì phải thấy luôn, không chờ lô 3 giây.
            if (urgent) scheduleUrgentFlush();
        } else {
            long now = millis.getAsLong();
            if (now - lastDropWarnMs > 60_000) {
                lastDropWarnMs = now;
                log.warn("Hàng đợi nhật ký hoạt động đầy ({} phần tử) – bỏ bớt sự kiện", QUEUE_CAPACITY);
            }
        }
    }

    private void scheduleUrgentFlush() {
        ScheduledExecutorService ex = writer;
        if (ex == null || !urgentFlushScheduled.compareAndSet(false, true)) return;
        try {
            ex.execute(() -> {
                urgentFlushScheduled.set(false);
                safeFlush();
            });
        } catch (Exception e) {
            urgentFlushScheduled.set(false);
        }
    }

    int pending() {
        return queue.size();
    }

    // ------------------------------------------------------------------ buổi đang mở của phòng

    /**
     * Buổi đang mở của phòng theo bộ đệm – KHÔNG chạm DB (gọi được từ luồng đọc TCP). Hết hạn → nhờ luồng ghi làm mới,
     * tạm trả giá trị cũ (null nếu chưa có).
     */
    public Integer cachedSessionId(Integer roomId) {
        if (roomId == null) return null;
        CachedSession c = sessionCache.get(roomId);
        if (c == null || millis.getAsLong() - c.loadedAtMs() > SESSION_TTL_MS) scheduleRefresh(roomId);
        return c == null ? null : c.sessionId();
    }

    /** ClassSessionService: buổi vừa bắt đầu ({@code sessionId}) / vừa kết thúc (null). */
    public void sessionChanged(Integer roomId, Integer sessionId) {
        if (roomId != null) sessionCache.put(roomId, new CachedSession(sessionId, millis.getAsLong()));
    }

    /** Làm mới sớm bộ đệm của phòng (vd. máy vừa kết nối – trước mẫu metrics đầu tiên). */
    public void warmSession(Integer roomId) {
        if (roomId != null && !sessionCache.containsKey(roomId)) scheduleRefresh(roomId);
    }

    private void scheduleRefresh(Integer roomId) {
        ScheduledExecutorService ex = writer;
        if (ex == null || !refreshing.add(roomId)) return;
        try {
            ex.execute(() -> {
                try {
                    loadSession(roomId);
                } finally {
                    refreshing.remove(roomId);
                }
            });
        } catch (Exception e) {
            refreshing.remove(roomId);
        }
    }

    /** Đọc DB (chỉ trên luồng ghi). */
    private Integer loadSession(Integer roomId) {
        try {
            Integer sid = sessions.findFirstByRoomIdAndEndedAtIsNull(roomId).map(ClassSession::getId).orElse(null);
            sessionCache.put(roomId, new CachedSession(sid, millis.getAsLong()));
            return sid;
        } catch (Exception e) {
            log.debug("Không tra được buổi đang mở của phòng {}: {}", roomId, e.toString());
            CachedSession c = sessionCache.get(roomId);
            return c == null ? null : c.sessionId();
        }
    }

    private Integer sessionForWrite(Integer roomId) {
        if (roomId == null) return null;
        CachedSession c = sessionCache.get(roomId);
        if (c != null && millis.getAsLong() - c.loadedAtMs() <= SESSION_TTL_MS) return c.sessionId();
        return loadSession(roomId);
    }

    // ------------------------------------------------------------------ luồng ghi

    private void safeFlush() {
        try {
            flush();
        } catch (Throwable t) {
            log.warn("Ghi nhật ký hoạt động thất bại: {}", t.toString());
        }
    }

    /** Gom hàng đợi và ghi theo lô. Package-private cho unit test (gọi đồng bộ). */
    synchronized void flush() {
        List<Object> batch = new ArrayList<>();
        queue.drainTo(batch, 5_000);
        if (batch.isEmpty()) return;
        List<ActivityEvent> evs = new ArrayList<>();
        List<AppUsage> rows = new ArrayList<>();
        Map<Integer, Optional<Integer>> roomOf = new HashMap<>();
        Map<Integer, String> viewerNames = new HashMap<>();
        for (Object o : batch) {
            if (o instanceof AppUsage a) {
                rows.add(a);
            } else if (o instanceof PendingEvent p) {
                Integer roomId = p.roomId() != null ? p.roomId()
                        : roomOf.computeIfAbsent(p.computerId(), id -> computers.findById(id).map(Computer::getRoomId)).orElse(null);
                String detail = p.detail();
                if (p.viewerUserId() != null) {
                    detail = clip(viewerNames.computeIfAbsent(p.viewerUserId(), uid -> users.findById(uid)
                            .map(u -> u.getFullName() != null && !u.getFullName().isBlank() ? u.getFullName() : u.getUsername())
                            .orElse("#" + uid)));
                }
                evs.add(new ActivityEvent(p.computerId(), roomId, sessionForWrite(roomId), p.type(),
                        p.severity(), detail, p.at()));
            }
        }
        if (!evs.isEmpty()) {
            try {
                events.saveAll(evs);
            } catch (Exception e) {
                log.warn("Không ghi được {} sự kiện hoạt động: {}", evs.size(), e.toString());
            }
        }
        if (!rows.isEmpty()) {
            try {
                apps.saveAll(rows);
            } catch (Exception e) {
                log.warn("Không ghi được {} đoạn dùng ứng dụng: {}", rows.size(), e.toString());
            }
        }
    }

    static String clip(String s) {
        if (s == null) return null;
        String t = s.strip();
        if (t.isEmpty()) return null;
        return t.length() > MAX_DETAIL ? t.substring(0, MAX_DETAIL) : t;
    }
}
