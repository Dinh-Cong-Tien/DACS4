package vn.edu.vku.labmaster.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.databind.JsonNode;
import vn.edu.vku.labmaster.entity.ComputerStatus;

import java.time.LocalDateTime;
import java.util.List;

/** DTO phòng máy / máy trạm / lệnh (docs/03 Mục 2). */
public final class ComputerDtos {

    private ComputerDtos() {}

    /** teacherUsernames (v1.5): chỉ trả cho ADMIN; null (bị bỏ khỏi JSON) với giáo viên. */
    /** layoutRows/layoutCols (v1.6): kích thước sơ đồ phòng. */
    public record RoomDto(Integer id, String roomName, String ipSubnet, String description,
                          long computerCount, long onlineCount,
                          @JsonInclude(JsonInclude.Include.NON_NULL) List<String> teacherUsernames,
                          int layoutRows, int layoutCols) {}

    public record MetricsDto(double cpuPercent, double ramPercent, double diskPercent) {}

    /** v1.6: seatRow/seatCol = chỗ ngồi 0-based (null = chưa xếp); windowsUser = tài khoản Windows lần handshake gần nhất. */
    public record ComputerDto(Integer id, Integer roomId, String computerName, String ipAddress, String macAddress,
                              ComputerStatus status, JsonNode specs, String agentVersion, LocalDateTime lastHeartbeat,
                              MetricsDto latestMetrics, Integer seatRow, Integer seatCol, String windowsUser,
                              LocalDateTime autoUnlockAt, PendingPowerDto pendingPower, Boolean lockRequested,
                              ActivityDtos.ActiveAppDto activeApp, Integer idleSeconds,
                              @JsonInclude(JsonInclude.Include.NON_NULL) List<ActivityDtos.ActiveAppDto> openApps) {
        /** v1.12 (chưa có openApps – v1.22: mọi cửa sổ đang mở). */
        public ComputerDto(Integer id, Integer roomId, String computerName, String ipAddress, String macAddress,
                           ComputerStatus status, JsonNode specs, String agentVersion, LocalDateTime lastHeartbeat,
                           MetricsDto latestMetrics, Integer seatRow, Integer seatCol, String windowsUser,
                           LocalDateTime autoUnlockAt, PendingPowerDto pendingPower, Boolean lockRequested,
                           ActivityDtos.ActiveAppDto activeApp, Integer idleSeconds) {
            this(id, roomId, computerName, ipAddress, macAddress, status, specs, agentVersion, lastHeartbeat, latestMetrics,
                    seatRow, seatCol, windowsUser, autoUnlockAt, pendingPower, lockRequested, activeApp, idleSeconds, null);
        }

        /** v1.8.4 (chưa có activeApp / idleSeconds – v1.12, docs/03 Mục 17.1). */
        public ComputerDto(Integer id, Integer roomId, String computerName, String ipAddress, String macAddress,
                           ComputerStatus status, JsonNode specs, String agentVersion, LocalDateTime lastHeartbeat,
                           MetricsDto latestMetrics, Integer seatRow, Integer seatCol, String windowsUser,
                           LocalDateTime autoUnlockAt, PendingPowerDto pendingPower, Boolean lockRequested) {
            this(id, roomId, computerName, ipAddress, macAddress, status, specs, agentVersion, lastHeartbeat, latestMetrics,
                    seatRow, seatCol, windowsUser, autoUnlockAt, pendingPower, lockRequested, null, null);
        }

        /** Trước v1.7 (không có hẹn mở khóa / lệnh nguồn chờ). */
        public ComputerDto(Integer id, Integer roomId, String computerName, String ipAddress, String macAddress,
                           ComputerStatus status, JsonNode specs, String agentVersion, LocalDateTime lastHeartbeat,
                           MetricsDto latestMetrics, Integer seatRow, Integer seatCol, String windowsUser) {
            this(id, roomId, computerName, ipAddress, macAddress, status, specs, agentVersion, lastHeartbeat, latestMetrics,
                    seatRow, seatCol, windowsUser, null, null, null, null, null);
        }

        /** v1.7 (chưa có {@code lockRequested} – v1.8.4: ý định khóa, để thẻ máy ngoại tuyến hiện "Sẽ khóa khi bật"). */
        public ComputerDto(Integer id, Integer roomId, String computerName, String ipAddress, String macAddress,
                           ComputerStatus status, JsonNode specs, String agentVersion, LocalDateTime lastHeartbeat,
                           MetricsDto latestMetrics, Integer seatRow, Integer seatCol, String windowsUser,
                           LocalDateTime autoUnlockAt, PendingPowerDto pendingPower) {
            this(id, roomId, computerName, ipAddress, macAddress, status, specs, agentVersion, lastHeartbeat, latestMetrics,
                    seatRow, seatCol, windowsUser, autoUnlockAt, pendingPower, null, null, null);
        }
    }

    /** v1.7: lệnh khởi động lại / tắt máy đang đếm ngược trên máy. action ∈ REBOOT, SHUTDOWN. */
    public record PendingPowerDto(String action, LocalDateTime executeAt) {}

    /**
     * durationSeconds: thời gian hiện tin nhắn (SEND_MESSAGE). v1.7: durationMinutes – khóa có thời hạn (LOCK_SCREEN,
     * 1–240); delaySeconds – đếm ngược trước khi khởi động lại / tắt máy (REBOOT / SHUTDOWN, 0–600, mặc định 5);
     * level – mức tin nhắn INFO / WARNING / URGENT (SEND_MESSAGE, mặc định INFO).
     */
    public record CommandRequest(List<Integer> targetComputerIds, String command, String message, Integer durationSeconds,
                                 Integer durationMinutes, Integer delaySeconds, String level) {
        public CommandRequest(List<Integer> targetComputerIds, String command, String message) {
            this(targetComputerIds, command, message, null, null, null, null);
        }

        public CommandRequest(List<Integer> targetComputerIds, String command, String message, Integer durationSeconds) {
            this(targetComputerIds, command, message, durationSeconds, null, null, null);
        }
    }

    /** skippedOnline (v1.3): máy đang online nên không gửi Wake-on-LAN; luôn có mặt (rỗng với lệnh khác). */
    /**
     * v1.7: autoUnlockAt – thời điểm tự mở khóa (LOCK_SCREEN có durationMinutes); executeAt – thời điểm máy tắt /
     * khởi động lại (REBOOT / SHUTDOWN); messageId – mã tin nhắn để theo dõi "đã xem" (SEND_MESSAGE).
     */
    public record CommandResult(boolean success, List<Integer> dispatched, List<Integer> skippedOffline,
                                List<Integer> skippedInExam, String message, List<Integer> skippedOnline,
                                LocalDateTime autoUnlockAt, LocalDateTime executeAt, String messageId) {
        public CommandResult(boolean success, List<Integer> dispatched, List<Integer> skippedOffline,
                             List<Integer> skippedInExam, String message) {
            this(success, dispatched, skippedOffline, skippedInExam, message, List.of(), null, null, null);
        }

        public CommandResult(boolean success, List<Integer> dispatched, List<Integer> skippedOffline,
                             List<Integer> skippedInExam, String message, List<Integer> skippedOnline) {
            this(success, dispatched, skippedOffline, skippedInExam, message, skippedOnline, null, null, null);
        }
    }

    /** Lịch sử hiệu năng (v1.3 – docs/03 Mục 2.8). Giá trị null nếu bucket không có dữ liệu của chỉ số đó. */
    public record MetricPoint(LocalDateTime t, Double cpu, Double ram, Double disk, Double cpuMax, Double ramMax) {}

    public record MetricHistory(Integer computerId, String range, int bucketSeconds, List<MetricPoint> points) {}

    /**
     * v1.7: cpuPercent (% cả máy, đo 0,5 s; null nếu Agent không đo được), windowTitle (cửa sổ chính, null nếu chạy nền),
     * isProtected (Agent từ chối kết thúc – cùng danh sách với kiểm soát ứng dụng). Agent cũ: null / false.
     */
    public record ProcessInfo(long pid, String processName, double memoryMb, Double cpuPercent, String windowTitle,
                              boolean isProtected) {
        public ProcessInfo(long pid, String processName, double memoryMb) {
            this(pid, processName, memoryMb, null, null, false);
        }
    }

    public record KillResult(boolean success, String message) {}
}
