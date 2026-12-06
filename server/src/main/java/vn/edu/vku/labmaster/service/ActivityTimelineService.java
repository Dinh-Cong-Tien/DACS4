package vn.edu.vku.labmaster.service;

import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import vn.edu.vku.labmaster.dto.ActivityDtos.AppSegment;
import vn.edu.vku.labmaster.dto.ActivityDtos.Summary;
import vn.edu.vku.labmaster.dto.ActivityDtos.Timeline;
import vn.edu.vku.labmaster.dto.ActivityDtos.TimelineEvent;
import vn.edu.vku.labmaster.dto.ActivityDtos.TopApp;
import vn.edu.vku.labmaster.dto.ActivityDtos.UsbEventDto;
import vn.edu.vku.labmaster.dto.ApiException;
import vn.edu.vku.labmaster.entity.ActivityEvent;
import vn.edu.vku.labmaster.entity.ActivityType;
import vn.edu.vku.labmaster.entity.AppUsage;
import vn.edu.vku.labmaster.entity.ClassSession;
import vn.edu.vku.labmaster.entity.Computer;
import vn.edu.vku.labmaster.repository.ActivityEventRepository;
import vn.edu.vku.labmaster.repository.AppUsageRepository;
import vn.edu.vku.labmaster.repository.ClassSessionRepository;
import vn.edu.vku.labmaster.repository.ComputerRepository;
import vn.edu.vku.labmaster.tcp.SessionRegistry;
import vn.edu.vku.labmaster.tcp.handler.UsbEventHandler;

import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.format.DateTimeParseException;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Supplier;
import java.util.stream.Collectors;

/**
 * v1.12 – Dòng thời gian 1 máy (docs/03 Mục 17.2) và thiết bị USB của phòng (17.3).
 *
 * <p><b>onlineSeconds</b> = tổng các cặp ONLINE → OFFLINE giao với khoảng (trạng thái đầu khoảng lấy từ mốc gần nhất
 * trước {@code from}; khoảng còn mở ở cuối → tới {@code to} nếu máy đang online, ngược lại tới {@code last_heartbeat}
 * nếu nằm trong khoảng). Chọn ONLINE/OFFLINE thay vì điểm danh vì điểm danh chỉ có khi đang có buổi học.
 * <b>idleSeconds</b> = tổng các cặp IDLE_START → IDLE_END (ONLINE / OFFLINE cũng khép khoảng rảnh), cùng quy tắc.
 */
@Service
public class ActivityTimelineService {

    public static final Duration MAX_WINDOW = Duration.ofDays(7);
    public static final int MAX_EVENTS = 2_000;
    public static final int MAX_APPS = 5_000;
    public static final int MAX_TOP_APPS = 10;
    static final Set<ActivityType> ONLINE_MARKS = Set.of(ActivityType.ONLINE, ActivityType.OFFLINE);
    static final Set<ActivityType> IDLE_MARKS =
            Set.of(ActivityType.IDLE_START, ActivityType.IDLE_END, ActivityType.ONLINE, ActivityType.OFFLINE);
    static final Set<ActivityType> USB_TYPES = Set.of(ActivityType.USB_IN, ActivityType.USB_OUT);

    /** Khoảng thời gian đã chuẩn hóa. */
    public record Window(LocalDateTime from, LocalDateTime to) {}

    /** Một mốc mở / đóng khoảng (ONLINE/OFFLINE, IDLE_START/IDLE_END). */
    public record Mark(LocalDateTime at, boolean open) {}

    private final ActivityEventRepository events;
    private final AppUsageRepository apps;
    private final ClassSessionRepository sessions;
    private final ComputerRepository computers;
    private final SessionRegistry registry;
    private final ActivityTracker tracker;
    private Supplier<LocalDateTime> clock = () -> LocalDateTime.now().truncatedTo(ChronoUnit.SECONDS);

    public ActivityTimelineService(ActivityEventRepository events, AppUsageRepository apps, ClassSessionRepository sessions,
                                   ComputerRepository computers, SessionRegistry registry, ActivityTracker tracker) {
        this.events = events;
        this.apps = apps;
        this.sessions = sessions;
        this.computers = computers;
        this.registry = registry;
        this.tracker = tracker;
    }

    void setClock(Supplier<LocalDateTime> clock) {
        this.clock = clock;
    }

    // ------------------------------------------------------------------ 17.2

    /** Khoảng của buổi học (để controller kiểm quyền phòng của buổi trước khi gọi {@link #timeline}). */
    public ClassSession requireSession(Integer sessionId) {
        return sessions.findById(sessionId).orElseThrow(() -> ApiException.notFound("Không tìm thấy buổi #" + sessionId));
    }

    public Timeline timeline(Computer c, String fromRaw, String toRaw, ClassSession session) {
        LocalDateTime now = clock.get();
        Window w = session != null
                ? sessionWindow(session.getStartedAt(), session.getEndedAt(), now)
                : resolveWindow(parse(fromRaw, "from", false), parse(toRaw, "to", true), now);
        Integer id = c.getId();
        LocalDateTime from = w.from();
        LocalDateTime to = w.to();

        // events: lấy 2 000 dòng MỚI nhất rồi đảo lại cũ → mới
        List<ActivityEvent> recent = new ArrayList<>(events.findInWindowDesc(id, from, to, PageRequest.of(0, MAX_EVENTS)));
        Collections.reverse(recent);
        List<TimelineEvent> evs = recent.stream()
                .map(e -> new TimelineEvent(e.getType().name(), e.getSeverity().name(), e.getDetail(), e.getOccurredAt()))
                .toList();

        // apps: các đoạn đã ghi + đoạn đang mở (tính tới bây giờ), cắt theo khoảng
        List<AppSegment> raw = new ArrayList<>();
        for (AppUsage a : apps.findOverlapping(id, from, to, PageRequest.of(0, MAX_APPS))) {
            raw.add(new AppSegment(a.getProcessName(), a.getWindowTitle(), a.getStartedAt(), a.getEndedAt(), a.getSeconds()));
        }
        ActivityTracker.OpenSegment open = registry.isOnline(id) ? tracker.openSegment(id) : null;
        if (open != null) {
            LocalDateTime end = now.isAfter(open.lastSeenAt()) ? now : open.lastSeenAt();
            raw.add(new AppSegment(open.process(), open.title(), open.startedAt(), end, 0));
        }
        List<AppSegment> clipped = clipApps(raw, from, to);

        // tổng thời gian online / rảnh
        LocalDateTime openEnd = openEnd(registry.isOnline(id), c.getLastHeartbeat(), from, to);
        long online = pairedSeconds(initialOpen(id, ONLINE_MARKS, from, ActivityType.ONLINE),
                marks(id, ONLINE_MARKS, from, to, ActivityType.ONLINE), from, to, openEnd);
        long idle = pairedSeconds(initialOpen(id, IDLE_MARKS, from, ActivityType.IDLE_START),
                marks(id, IDLE_MARKS, from, to, ActivityType.IDLE_START), from, to, openEnd);

        Summary summary = new Summary(online, idle, topApps(clipped),
                events.countInWindow(id, ActivityType.USB_IN, from, to),
                events.countInWindow(id, ActivityType.VIOLATION, from, to));
        return new Timeline(id, c.getComputerName(), from, to, evs, clipped, summary);
    }

    private boolean initialOpen(Integer id, Set<ActivityType> types, LocalDateTime from, ActivityType openType) {
        List<ActivityEvent> last = events.findLastBefore(id, types, from, PageRequest.of(0, 1));
        return !last.isEmpty() && last.get(0).getType() == openType;
    }

    private List<Mark> marks(Integer id, Set<ActivityType> types, LocalDateTime from, LocalDateTime to, ActivityType openType) {
        return events.findMarks(id, types, from, to).stream()
                .map(e -> new Mark(e.getOccurredAt(), e.getType() == openType)).toList();
    }

    // ------------------------------------------------------------------ 17.3

    public List<UsbEventDto> usbEvents(Integer roomId, Integer limit) {
        int n = limit == null ? 100 : Math.max(1, Math.min(500, limit));
        List<ActivityEvent> rows = events.findRoomEvents(roomId, USB_TYPES, PageRequest.of(0, n));
        Map<Integer, String> names = new HashMap<>();
        computers.findAllById(rows.stream().map(ActivityEvent::getComputerId).collect(Collectors.toSet()))
                .forEach(c -> names.put(c.getId(), c.getComputerName()));
        List<UsbEventDto> out = new ArrayList<>(rows.size());
        for (ActivityEvent e : rows) {
            String[] cn = splitDetail(e.getDetail());
            out.add(new UsbEventDto(e.getComputerId(), names.get(e.getComputerId()),
                    e.getType() == ActivityType.USB_IN ? "INSERT" : "REMOVE", cn[0], cn[1], e.getSeverity().name(),
                    e.getOccurredAt()));
        }
        return out;
    }

    /** "STORAGE · SanDisk" → [STORAGE, SanDisk]; không có dấu phân cách → [OTHER, detail]. */
    static String[] splitDetail(String detail) {
        if (detail == null) return new String[]{"OTHER", null};
        int i = detail.indexOf(UsbEventHandler.DETAIL_SEPARATOR);
        if (i < 0) return new String[]{"OTHER", detail};
        return new String[]{detail.substring(0, i), detail.substring(i + UsbEventHandler.DETAIL_SEPARATOR.length())};
    }

    // ------------------------------------------------------------------ tính toán thuần (unit test)

    /**
     * Mặc định hôm nay 00:00 → bây giờ. Chỉ có {@code to} → từ 00:00 của ngày {@code to}. {@code to} sau bây giờ → cắt về
     * bây giờ. from ≥ to hoặc khoảng &gt; 7 ngày → 400.
     */
    public static Window resolveWindow(LocalDateTime from, LocalDateTime to, LocalDateTime now) {
        LocalDateTime t = to == null || to.isAfter(now) ? now : to;
        LocalDateTime dayStart = t.toLocalDate().atStartOfDay();
        // to đúng 00:00 (vd. to=2026-11-29 → 00:00 hôm sau) → cả ngày trước đó
        LocalDateTime f = from != null ? from : (t.equals(dayStart) ? t.minusDays(1) : dayStart);
        if (!f.isBefore(t)) throw ApiException.badRequest("from phải trước to");
        if (Duration.between(f, t).compareTo(MAX_WINDOW) > 0) {
            throw ApiException.badRequest("Khoảng thời gian tối đa 7 ngày");
        }
        return new Window(f, t);
    }

    /** Khoảng của buổi: bắt đầu → kết thúc (đang mở → bây giờ). */
    public static Window sessionWindow(LocalDateTime startedAt, LocalDateTime endedAt, LocalDateTime now) {
        LocalDateTime t = endedAt == null || endedAt.isAfter(now) ? now : endedAt;
        LocalDateTime f = startedAt.isAfter(t) ? t : startedAt;
        if (Duration.between(f, t).compareTo(MAX_WINDOW) > 0) f = t.minus(MAX_WINDOW);
        return new Window(f, t);
    }

    /** ISO date-time ("2026-11-29T07:00[:00]") hoặc ngày ("2026-11-29": from = 00:00, to = 00:00 hôm sau). */
    static LocalDateTime parse(String raw, String name, boolean isTo) {
        if (raw == null || raw.isBlank()) return null;
        String s = raw.trim();
        try {
            if (s.length() == 10) {
                LocalDate d = LocalDate.parse(s);
                return isTo ? d.plusDays(1).atStartOfDay() : d.atStartOfDay();
            }
            return LocalDateTime.parse(s);
        } catch (DateTimeParseException e) {
            throw ApiException.badRequest(name + " sai định dạng (yyyy-MM-ddTHH:mm:ss)");
        }
    }

    /** Khoảng còn mở ở cuối kết thúc ở đâu: máy online → to; offline → last_heartbeat nếu trong khoảng, ngược lại to. */
    static LocalDateTime openEnd(boolean onlineNow, LocalDateTime lastHeartbeat, LocalDateTime from, LocalDateTime to) {
        if (onlineNow || lastHeartbeat == null || lastHeartbeat.isAfter(to)) return to;
        return lastHeartbeat.isBefore(from) ? from : lastHeartbeat;
    }

    /**
     * Tổng giây của các khoảng [mở → đóng] giao với [from, to]. Mốc mở khi đang mở / đóng khi đang đóng → bỏ qua (trùng
     * lặp). Còn mở ở cuối → tới {@code openEnd} (kẹp trong khoảng).
     */
    public static long pairedSeconds(boolean initiallyOpen, List<Mark> marks, LocalDateTime from, LocalDateTime to,
                                     LocalDateTime openEnd) {
        long total = 0;
        LocalDateTime openAt = initiallyOpen ? from : null;
        List<Mark> sorted = new ArrayList<>(marks);
        sorted.sort(Comparator.comparing(Mark::at));
        for (Mark m : sorted) {
            LocalDateTime at = clamp(m.at(), from, to);
            if (m.open()) {
                if (openAt == null) openAt = at;
            } else if (openAt != null) {
                total += Math.max(0, Duration.between(openAt, at).getSeconds());
                openAt = null;
            }
        }
        if (openAt != null) {
            LocalDateTime end = clamp(openEnd == null ? to : openEnd, from, to);
            total += Math.max(0, Duration.between(openAt, end).getSeconds());
        }
        return total;
    }

    /** Cắt các đoạn theo [from, to], bỏ đoạn không giao; seconds tính lại sau khi cắt. Sắp xếp theo startedAt. */
    public static List<AppSegment> clipApps(List<AppSegment> raw, LocalDateTime from, LocalDateTime to) {
        List<AppSegment> out = new ArrayList<>();
        for (AppSegment a : raw) {
            if (a.startedAt() == null || a.endedAt() == null) continue;
            LocalDateTime s = a.startedAt().isBefore(from) ? from : a.startedAt();
            LocalDateTime e = a.endedAt().isAfter(to) ? to : a.endedAt();
            long sec = Duration.between(s, e).getSeconds();
            if (sec <= 0) continue;
            out.add(new AppSegment(a.process(), a.title(), s, e, sec));
        }
        out.sort(Comparator.comparing(AppSegment::startedAt));
        return out;
    }

    /** Tổng giây theo tiến trình (không phân biệt hoa thường, giữ cách viết gặp đầu tiên), giảm dần, tối đa 10. */
    public static List<TopApp> topApps(List<AppSegment> clipped) {
        Map<String, String> display = new LinkedHashMap<>();
        Map<String, Long> sum = new LinkedHashMap<>();
        for (AppSegment a : clipped) {
            String key = a.process().toLowerCase(java.util.Locale.ROOT);
            display.putIfAbsent(key, a.process());
            sum.merge(key, a.seconds(), Long::sum);
        }
        return sum.entrySet().stream()
                .sorted(Map.Entry.<String, Long>comparingByValue().reversed().thenComparing(Map.Entry.comparingByKey()))
                .limit(MAX_TOP_APPS)
                .map(e -> new TopApp(display.get(e.getKey()), e.getValue()))
                .toList();
    }

    private static LocalDateTime clamp(LocalDateTime t, LocalDateTime from, LocalDateTime to) {
        if (t.isBefore(from)) return from;
        return t.isAfter(to) ? to : t;
    }
}
