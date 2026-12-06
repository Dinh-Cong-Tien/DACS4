package vn.edu.vku.labmaster.service;

import org.springframework.stereotype.Service;
import vn.edu.vku.labmaster.dto.ClassReportDtos.AppUsage;
import vn.edu.vku.labmaster.entity.ClassSession;
import vn.edu.vku.labmaster.repository.AppUsageRepository;
import vn.edu.vku.labmaster.repository.ComputerRepository;

import java.time.LocalDateTime;
import java.util.*;

/**
 * Thời gian dùng ứng dụng trong buổi (v1.13 – docs/03 18.5): đọc app_usage của buổi (1 câu), tên máy (1 câu), chính
 * sách hiện tại của phòng rồi gộp bằng {@link AppUsageReport} (thuần).
 */
@Service
public class AppUsageReportService {

    private final AppUsageRepository usage;
    private final ComputerRepository computers;
    private final AppPolicyService policies;

    public AppUsageReportService(AppUsageRepository usage, ComputerRepository computers, AppPolicyService policies) {
        this.usage = usage;
        this.computers = computers;
        this.policies = policies;
    }

    /** to = endedAt của buổi, hoặc hiện tại nếu buổi đang mở. */
    public AppUsage forSession(ClassSession s, LocalDateTime to) {
        LocalDateTime from = s.getStartedAt();
        List<AppUsageReport.Segment> segs = usage.findForSession(s.getId(), s.getRoomId(), from, to).stream()
                .map(a -> new AppUsageReport.Segment(a.getComputerId(), a.getProcessName(), a.getStartedAt(), a.getEndedAt(),
                        a.getSeconds() == null ? 0 : a.getSeconds()))
                .toList();
        Set<Integer> ids = new HashSet<>();
        segs.forEach(x -> ids.add(x.computerId()));
        Map<Integer, String> names = new HashMap<>();
        if (!ids.isEmpty()) computers.findAllById(ids).forEach(c -> names.put(c.getId(), c.getComputerName()));
        return AppUsageReport.build(s.getId(), from, to, segs, names, policies.roomPolicy(s.getRoomId()).orElse(null));
    }
}
