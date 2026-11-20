package vn.edu.vku.labmaster.dto;

import java.time.LocalDateTime;
import java.util.List;

/** DTO quản trị (docs/03 Mục 7). */
public final class AdminDtos {

    private AdminDtos() {}

    /** roomIds (v1.5): phòng được phân công (với ROLE_ADMIN không có tác dụng – admin luôn thấy tất cả). */
    public record UserDto(Integer id, String username, String fullName, String role, LocalDateTime createdAt,
                          List<Integer> roomIds) {}

    /** GET/PUT /users/{id}/rooms (v1.5). */
    public record UserRooms(Integer userId, List<Integer> roomIds) {}

    public record AssignRoomsRequest(List<Integer> roomIds) {}

    /** password tùy chọn khi sửa (để trống = giữ nguyên). */
    public record UserRequest(String username, String fullName, String password, String role) {}

    public record RoomRequest(String roomName, String ipSubnet, String description) {}

    public record RoomRow(Integer id, String roomName, String ipSubnet, String description) {}

    public record MoveRequest(Integer roomId) {}
}
