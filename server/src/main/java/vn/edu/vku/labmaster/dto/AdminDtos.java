package vn.edu.vku.labmaster.dto;

import java.time.LocalDateTime;
import java.util.List;

/** DTO quản trị (docs/03 Mục 7). */
public final class AdminDtos {

    private AdminDtos() {}

    /** roomIds (v1.5): phòng được phân công (với ROLE_ADMIN không có tác dụng – admin luôn thấy tất cả). */
    /**
     * v1.21: lastLoginAt = lần đăng nhập gần nhất (đọc từ audit_logs action LOGIN, null = chưa đăng nhập lần nào);
     * mustChangePassword = còn dùng mật khẩu mặc định / mật khẩu do quản trị viên cấp (FT-01).
     */
    public record UserDto(Integer id, String username, String fullName, String role, LocalDateTime createdAt,
                          List<Integer> roomIds, LocalDateTime lastLoginAt, boolean mustChangePassword,
                          UserPresence presence) {
        public UserDto(Integer id, String username, String fullName, String role, LocalDateTime createdAt, List<Integer> roomIds) {
            this(id, username, fullName, role, createdAt, roomIds, null, false, null);
        }
    }

    /**
     * v1.21: tài khoản đang mở app hay không. {@code onlineSince} = kết nối sớm nhất còn mở; {@code lastSeenAt} = lúc
     * kết nối cuối cùng đóng (chỉ khi ngoại tuyến; null = chưa thấy kể từ khi Server khởi động). Cũng là payload của
     * {@code /topic/presence} (chỉ ADMIN nhận).
     */
    public record UserPresence(Integer userId, boolean online, int desktopSessions, int mobileSessions,
                               LocalDateTime onlineSince, LocalDateTime lastSeenAt) {}

    /** GET/PUT /users/{id}/rooms (v1.5). */
    public record UserRooms(Integer userId, List<Integer> roomIds) {}

    public record AssignRoomsRequest(List<Integer> roomIds) {}

    /** password tùy chọn khi sửa (để trống = giữ nguyên). */
    public record UserRequest(String username, String fullName, String password, String role) {}

    public record RoomRequest(String roomName, String ipSubnet, String description) {}

    public record RoomRow(Integer id, String roomName, String ipSubnet, String description) {}

    public record MoveRequest(Integer roomId) {}
}
