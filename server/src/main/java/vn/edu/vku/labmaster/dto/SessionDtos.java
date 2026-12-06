package vn.edu.vku.labmaster.dto;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;

/** Buổi học, điểm danh và báo cáo cuối buổi (v1.6 – F4, docs/03 Mục 11). */
public final class SessionDtos {

    private SessionDtos() {}

    /** v1.8: classId tùy chọn – lớp của buổi (không tồn tại / không được phép → 404). */
    public record StartSessionRequest(String title, Integer classId) {}

    /**
     * Một buổi học. {@code endedAt == null} = đang mở. durationMinutes tính tới endedAt (hoặc hiện tại nếu đang mở).
     * presentCount = số máy có ít nhất 1 bản ghi điểm danh (gồm cả trễ); onlineCount = số máy đang online trong buổi;
     * totalComputers = số máy hiện thuộc phòng. v1.8: classId / className (null = không gắn lớp), roomCode "K7M-2QX"
     * (null khi đã kết thúc), participantCount = số người đã được vào (ADMITTED), pendingCount = số người đang chờ
     * (PENDING, còn ở máy), rosterCount = số người trong danh sách lớp (0 nếu không gắn lớp).
     */
    public record SessionDto(Integer id, Integer roomId, String roomName, String title, LocalDateTime startedAt,
                             LocalDateTime endedAt, String startedByUsername, String endedByUsername, long durationMinutes,
                             long presentCount, long onlineCount, long totalComputers, Integer classId, String className,
                             String roomCode, long participantCount, long pendingCount, long rosterCount) {}

    /**
     * Thống kê đầu báo cáo, tính theo trạng thái <b>cuối cùng</b> (đã áp dụng sửa tay – v1.7): present = số máy có ít nhất
     * 1 dòng PRESENT/LATE (gồm cả late); late = máy có mặt mà không dòng nào PRESENT; excused = máy không có mặt nhưng có
     * dòng EXCUSED; absent = máy còn lại (chỉ tính máy có dòng trong báo cáo).
     */
    public record Summary(long totalComputers, long present, long absent, long late, long alerts, long violations,
                          long appBlocks, long commands, long excused) {}

    /**
     * status ∈ PRESENT | LATE | ABSENT | EXCUSED – trạng thái cuối cùng. ABSENT tự động: windowsUser/firstSeen/lastSeen = null.
     * seat dạng "B3" (hàng chữ, cột từ 1). v1.7: autoStatus = trạng thái hệ thống tự tính (PRESENT | LATE | ABSENT);
     * overridden = người quản lý đã sửa tay (overriddenBy / overriddenAt / note).
     */
    public record AttendanceRow(Integer computerId, String computerName, String ipAddress, String seat, String windowsUser,
                                String status, LocalDateTime firstSeen, LocalDateTime lastSeen, long onlineMinutes,
                                boolean online, String autoStatus, boolean overridden, String note, String overriddenBy,
                                LocalDateTime overriddenAt) {}

    /**
     * v1.7 – sửa tay 1 dòng điểm danh. windowsUser = tài khoản của dòng (dòng "Vắng" tự động: null / ""). status ∈ PRESENT |
     * LATE | ABSENT | EXCUSED, hoặc null / "AUTO" = bỏ sửa tay (trở lại trạng thái tự động). note ≤ 200 ký tự.
     */
    public record AttendanceEditRequest(Integer computerId, String windowsUser, String status, String note) {}

    /** value = đỉnh % (peak_percent); status ∈ OPEN | RESOLVED. */
    public record AlertRow(LocalDateTime time, String computerName, String metric, BigDecimal value, String status) {}

    public record ViolationRow(LocalDateTime time, String computerName, String examTitle, String type, String detail) {}

    public record AppBlockRow(LocalDateTime time, String computerName, String processName, String windowTitle, String action) {}

    /** target = tên máy, hoặc "Cả phòng" với thao tác cấp phòng. */
    public record CommandRow(LocalDateTime time, String username, String action, String target, String details) {}

    /** v1.13: topApps = 5 ứng dụng dùng nhiều nhất trong buổi (18.5). v1.8: roster = danh sách lớp + người vào buổi (null khi buổi không gắn lớp và không có ai vào buổi). */
    public record Report(SessionDto session, Summary summary, List<AttendanceRow> attendance, List<AlertRow> alerts,
                         List<ViolationRow> violations, List<AppBlockRow> appBlocks, List<CommandRow> commands,
                         RosterDtos.Roster roster, MessageDtos.Communication communication,
                         List<ClassReportDtos.AppUsageApp> topApps) {}
}
