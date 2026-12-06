package vn.edu.vku.labmaster.controller;

import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import vn.edu.vku.labmaster.dto.ClassReportDtos.*;
import vn.edu.vku.labmaster.entity.ClassSession;
import vn.edu.vku.labmaster.security.AuthUser;
import vn.edu.vku.labmaster.security.RoomAccessService;
import vn.edu.vku.labmaster.service.AppUsageReportService;
import vn.edu.vku.labmaster.service.ClassReportService;
import vn.edu.vku.labmaster.service.ClassSessionService;

import java.time.LocalDateTime;

/**
 * v1.13 – hồ sơ chuyên cần, thống kê lớp, thời gian dùng ứng dụng (docs/03 Mục 18.1–18.5). 18.1–18.4: chủ lớp hoặc ADMIN
 * (lớp của người khác → 404); 18.5: ROOM (buổi không tồn tại → 404, phòng không được phân công → 403).
 */
@RestController
@RequestMapping("/api/v1")
public class ClassReportController {

    private final ClassReportService reports;
    private final AppUsageReportService appUsage;
    private final ClassSessionService sessions;
    private final RoomAccessService access;

    public ClassReportController(ClassReportService reports, AppUsageReportService appUsage, ClassSessionService sessions,
                                 RoomAccessService access) {
        this.reports = reports;
        this.appUsage = appUsage;
        this.sessions = sessions;
        this.access = access;
    }

    @GetMapping("/classes/{id}/attendance")
    public ClassAttendance attendance(@PathVariable Integer id, @RequestParam(defaultValue = "50") int limit,
                                      @AuthenticationPrincipal AuthUser user) {
        return reports.attendance(id, limit, user);
    }

    @PutMapping("/sessions/{sessionId}/roster-attendance")
    public RosterCellDto editRosterAttendance(@PathVariable Integer sessionId,
                                              @RequestBody(required = false) RosterAttendanceRequest req,
                                              @AuthenticationPrincipal AuthUser user) {
        RoomAccessService.requireTeaching(user); // v1.14 TEACHING: ADMIN chỉ đọc
        return reports.editRosterAttendance(sessionId, req, user);
    }

    @GetMapping("/classes/{id}/students/{studentCode}/profile")
    public StudentProfile profile(@PathVariable Integer id, @PathVariable String studentCode,
                                  @AuthenticationPrincipal AuthUser user) {
        return reports.profile(id, studentCode, user);
    }

    @GetMapping("/classes/{id}/stats")
    public ClassStats stats(@PathVariable Integer id, @RequestParam(defaultValue = "50") int limit,
                            @AuthenticationPrincipal AuthUser user) {
        return reports.stats(id, limit, user);
    }

    @GetMapping("/sessions/{id}/app-usage")
    public AppUsage appUsage(@PathVariable Integer id, @AuthenticationPrincipal AuthUser user) {
        ClassSession s = sessions.require(id);
        access.checkRoom(user, s.getRoomId());
        return appUsage.forSession(s, s.getEndedAt() != null ? s.getEndedAt() : LocalDateTime.now());
    }
}
