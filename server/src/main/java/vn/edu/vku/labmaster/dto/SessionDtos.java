package vn.edu.vku.labmaster.dto;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;

/** Buổi học, điểm danh và báo cáo cuối buổi (v1.6 – F4, docs/03 Mục 11). */
public final class SessionDtos {

    private SessionDtos() {}

    public record StartSessionRequest(String title) {}

    /**
     * Một buổi học. {@code endedAt == null} = đang mở. durationMinutes tính tới endedAt (hoặc hiện tại nếu đang mở).
     * presentCount = số máy có ít nhất 1 bản ghi điểm danh (gồm cả trễ); onlineCount = số máy đang online trong buổi;
     * totalComputers = số máy hiện thuộc phòng.
     */
    public record SessionDto(Integer id, Integer roomId, String roomName, String title, LocalDateTime startedAt,
                             LocalDateTime endedAt, String startedByUsername, String endedByUsername, long durationMinutes,
                             long presentCount, long onlineCount, long totalComputers) {}

    /** Thống kê đầu báo cáo. present gồm cả late; absent = máy của phòng không có bản ghi nào. */
    public record Summary(long totalComputers, long present, long absent, long late, long alerts, long violations,
                          long appBlocks, long commands) {}

    /** status ∈ PRESENT | LATE | ABSENT. ABSENT: windowsUser/firstSeen/lastSeen = null. seat dạng "B3" (hàng chữ, cột từ 1). */
    public record AttendanceRow(Integer computerId, String computerName, String ipAddress, String seat, String windowsUser,
                                String status, LocalDateTime firstSeen, LocalDateTime lastSeen, long onlineMinutes,
                                boolean online) {}

    /** value = đỉnh % (peak_percent); status ∈ OPEN | RESOLVED. */
    public record AlertRow(LocalDateTime time, String computerName, String metric, BigDecimal value, String status) {}

    public record ViolationRow(LocalDateTime time, String computerName, String examTitle, String type, String detail) {}

    public record AppBlockRow(LocalDateTime time, String computerName, String processName, String windowTitle, String action) {}

    /** target = tên máy, hoặc "Cả phòng" với thao tác cấp phòng. */
    public record CommandRow(LocalDateTime time, String username, String action, String target, String details) {}

    public record Report(SessionDto session, Summary summary, List<AttendanceRow> attendance, List<AlertRow> alerts,
                         List<ViolationRow> violations, List<AppBlockRow> appBlocks, List<CommandRow> commands) {}
}
