package vn.edu.vku.labmaster.service;

import vn.edu.vku.labmaster.dto.ClassReportDtos.AppUsage;
import vn.edu.vku.labmaster.dto.ClassReportDtos.AppUsageApp;
import vn.edu.vku.labmaster.dto.ClassReportDtos.AppUsageComputer;
import vn.edu.vku.labmaster.dto.ClassReportDtos.AppUsageItem;
import vn.edu.vku.labmaster.entity.AppPolicyMode;

import java.time.Duration;
import java.time.LocalDateTime;
import java.util.*;

/**
 * Gộp thời gian dùng ứng dụng của 1 buổi (v1.13 – docs/03 18.5, docs/05 Mục 13). Hàm thuần:
 * <ul>
 *   <li>mỗi đoạn app_usage được cắt theo [from, to] của buổi (đoạn nằm trọn trong buổi giữ nguyên {@code seconds});</li>
 *   <li>gộp theo tên tiến trình KHÔNG phân biệt hoa thường – tên hiển thị là cách viết có nhiều giây nhất;</li>
 *   <li>{@code apps} giảm dần theo giây (tối đa 50), {@code computers} theo tên máy, mỗi máy tối đa 10 ứng dụng;</li>
 *   <li>{@code policy} theo chính sách hiện tại của phòng: BLOCKED / ALLOWED / NONE (OFF hoặc chưa cấu hình).</li>
 * </ul>
 */
public final class AppUsageReport {

    public static final int MAX_APPS = 50;
    public static final int MAX_APPS_PER_COMPUTER = 10;
    public static final int TOP_APPS = 5;

    private AppUsageReport() {}

    /** 1 đoạn dùng ứng dụng (từ bảng app_usage). */
    public record Segment(Integer computerId, String processName, LocalDateTime startedAt, LocalDateTime endedAt, int seconds) {}

    /** Số giây của đoạn nằm trong [from, to]. */
    public static long clippedSeconds(Segment s, LocalDateTime from, LocalDateTime to) {
        if (s.startedAt() == null || s.endedAt() == null) return 0;
        LocalDateTime a = from != null && s.startedAt().isBefore(from) ? from : s.startedAt();
        LocalDateTime b = to != null && s.endedAt().isAfter(to) ? to : s.endedAt();
        if (!b.isAfter(a)) return 0;
        long clipped = Duration.between(a, b).getSeconds();
        boolean inside = a.equals(s.startedAt()) && b.equals(s.endedAt());
        return inside ? Math.max(0, s.seconds()) : Math.min(Math.max(0, s.seconds()), clipped);
    }

    /** BLACKLIST: có trong danh sách → BLOCKED; WHITELIST: không có → BLOCKED; OFF / chưa cấu hình → NONE. */
    public static String policyOf(String process, AppPolicyService.Normalized policy) {
        if (policy == null || policy.mode() == AppPolicyMode.OFF) return "NONE";
        String p = process == null ? "" : process.toLowerCase(Locale.ROOT);
        boolean listed = policy.processes().stream().anyMatch(x -> x.equalsIgnoreCase(p));
        if (policy.mode() == AppPolicyMode.BLACKLIST) return listed ? "BLOCKED" : "ALLOWED";
        return listed ? "ALLOWED" : "BLOCKED";
    }

    public static AppUsage build(Integer sessionId, LocalDateTime from, LocalDateTime to, List<Segment> segments,
                                 Map<Integer, String> computerNames, AppPolicyService.Normalized policy) {
        // khóa = tên chữ thường
        Map<String, Long> appSeconds = new HashMap<>();
        Map<String, Map<String, Long>> spellings = new HashMap<>();
        Map<String, Set<Integer>> appComputers = new HashMap<>();
        Map<Integer, Map<String, Long>> perComputer = new HashMap<>();
        long total = 0;
        for (Segment s : segments) {
            if (s.processName() == null || s.processName().isBlank() || s.computerId() == null) continue;
            long sec = clippedSeconds(s, from, to);
            if (sec <= 0) continue;
            String name = s.processName().trim();
            String key = name.toLowerCase(Locale.ROOT);
            total += sec;
            appSeconds.merge(key, sec, Long::sum);
            spellings.computeIfAbsent(key, k -> new LinkedHashMap<>()).merge(name, sec, Long::sum);
            appComputers.computeIfAbsent(key, k -> new HashSet<>()).add(s.computerId());
            perComputer.computeIfAbsent(s.computerId(), k -> new HashMap<>()).merge(key, sec, Long::sum);
        }
        Map<String, String> display = new HashMap<>();
        spellings.forEach((k, m) -> display.put(k, m.entrySet().stream()
                .max(Map.Entry.<String, Long>comparingByValue()).map(Map.Entry::getKey).orElse(k)));

        Comparator<Map.Entry<String, Long>> bySecondsDesc = Map.Entry.<String, Long>comparingByValue().reversed()
                .thenComparing(Map.Entry::getKey);
        List<AppUsageApp> apps = appSeconds.entrySet().stream().sorted(bySecondsDesc).limit(MAX_APPS)
                .map(e -> new AppUsageApp(display.get(e.getKey()), e.getValue(), appComputers.get(e.getKey()).size(),
                        policyOf(e.getKey(), policy)))
                .toList();

        List<AppUsageComputer> computers = new ArrayList<>();
        perComputer.forEach((cid, m) -> {
            long sum = m.values().stream().mapToLong(Long::longValue).sum();
            List<AppUsageItem> items = m.entrySet().stream().sorted(bySecondsDesc).limit(MAX_APPS_PER_COMPUTER)
                    .map(e -> new AppUsageItem(display.get(e.getKey()), e.getValue())).toList();
            String name = computerNames == null ? null : computerNames.get(cid);
            computers.add(new AppUsageComputer(cid, name == null ? "#" + cid : name, sum, items));
        });
        computers.sort(Comparator.comparing(AppUsageComputer::computerName, String.CASE_INSENSITIVE_ORDER)
                .thenComparing(AppUsageComputer::computerId));
        return new AppUsage(sessionId, total, apps, computers);
    }

    /** 5 ứng dụng nhiều nhất (báo cáo buổi – Mục 11.1 topApps). */
    public static List<AppUsageApp> top(AppUsage usage, int n) {
        return usage.apps().size() <= n ? usage.apps() : usage.apps().subList(0, n);
    }
}
