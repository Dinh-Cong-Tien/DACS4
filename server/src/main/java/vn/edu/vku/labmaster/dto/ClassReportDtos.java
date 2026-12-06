package vn.edu.vku.labmaster.dto;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

/**
 * Hồ sơ chuyên cần, thống kê lớp, thời gian dùng ứng dụng (v1.13 – docs/03 Mục 18). status của ô ∈ PRESENT | LATE |
 * ABSENT | EXCUSED (người chỉ chờ duyệt / bị từ chối = ABSENT). rate = (PRESENT + LATE) / (số buổi − EXCUSED), null khi
 * mẫu số 0.
 */
public final class ClassReportDtos {

    private ClassReportDtos() {}

    // ------------------------------------------------------------------ 18.1 bảng chuyên cần

    public record SessionRef(Integer id, String title, LocalDateTime startedAt, LocalDateTime endedAt) {}

    public record CellDto(String status, boolean overridden, String note) {}

    /** cells: khóa = id buổi (chuỗi). */
    public record StudentAttendance(String studentCode, String fullName, Map<String, CellDto> cells, int present, int late,
                                    int absent, int excused, Double rate, boolean atRisk) {}

    /** avgRate = trung bình các rate khác null (null nếu không có). */
    public record AttendanceSummary(int sessions, int students, Double avgRate, int atRisk) {}

    public record ClassAttendance(Integer classId, String className, List<SessionRef> sessions,
                                  List<StudentAttendance> students, AttendanceSummary summary) {}

    // ------------------------------------------------------------------ 18.2 sửa tay

    /** status null = xóa ghi đè (trở lại tự động). */
    public record RosterAttendanceRequest(String studentCode, String status, String note) {}

    public record RosterCellDto(String studentCode, Integer sessionId, String status, boolean overridden, String note) {}

    // ------------------------------------------------------------------ 18.3 hồ sơ 1 người

    public record ProfileStats(int sessions, int present, int late, int absent, int excused, Double rate, boolean atRisk,
                               Double avgScore, int workspacesSubmitted, int workspacesTotal) {}

    public record ProfileAttendance(Integer sessionId, String title, LocalDateTime startedAt, String status, boolean overridden,
                                    String note, String computerName, LocalDateTime joinedAt, LocalDateTime leftAt) {}

    public record ProfileExam(Integer examId, String title, LocalDateTime startedAt, Double score, Integer correctCount,
                              Integer totalQuestions, boolean submitted) {}

    public record ProfileWorkspace(Integer workspaceId, String title, LocalDateTime startedAt, boolean submitted,
                                   LocalDateTime submittedAt, Integer lateSeconds) {}

    public record StudentProfile(String studentCode, String fullName, boolean activated, ProfileStats stats,
                                 List<ProfileAttendance> attendance, List<ProfileExam> exams,
                                 List<ProfileWorkspace> workspaces) {}

    // ------------------------------------------------------------------ 18.4 thống kê theo buổi

    public record SessionExamStat(Integer examId, String title, long submissions, Double avgScore) {}

    /** present gồm cả trễ (như 14.5); rate = present / (rosterTotal − excused). */
    public record SessionStat(Integer id, String title, LocalDateTime startedAt, int rosterTotal, int present, int late,
                              int absent, int excused, Double rate, List<SessionExamStat> exams, long violations,
                              long appBlocks, long handRaises, long studentMessages, long usbWarnings) {}

    public record ClassStats(List<SessionStat> sessions) {}

    // ------------------------------------------------------------------ 18.5 thời gian dùng ứng dụng

    /** policy ∈ BLOCKED | ALLOWED | NONE (theo chính sách HIỆN TẠI của phòng). */
    public record AppUsageApp(String process, long seconds, int computers, String policy) {}

    public record AppUsageItem(String process, long seconds) {}

    public record AppUsageComputer(Integer computerId, String computerName, long totalSeconds, List<AppUsageItem> apps) {}

    public record AppUsage(Integer sessionId, long totalSeconds, List<AppUsageApp> apps, List<AppUsageComputer> computers) {}
}
