package vn.edu.vku.labmaster.controller;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import vn.edu.vku.labmaster.dto.AdminDtos.*;
import vn.edu.vku.labmaster.security.AuthUser;
import vn.edu.vku.labmaster.service.AdminService;

import java.util.List;

/** Quản trị tài khoản / phòng máy / máy trạm – chỉ ROLE_ADMIN (docs/03 Mục 7). */
@RestController
@RequestMapping("/api/v1")
@PreAuthorize("hasRole('ADMIN')")
public class AdminController {

    private final AdminService admin;

    public AdminController(AdminService admin) {
        this.admin = admin;
    }

    @GetMapping("/users")
    public List<UserDto> users() {
        return admin.users();
    }

    @PostMapping("/users")
    public ResponseEntity<UserDto> createUser(@RequestBody UserRequest req, @AuthenticationPrincipal AuthUser u) {
        return ResponseEntity.status(HttpStatus.CREATED).body(admin.createUser(req, u));
    }

    @PutMapping("/users/{id}")
    public UserDto updateUser(@PathVariable Integer id, @RequestBody UserRequest req, @AuthenticationPrincipal AuthUser u) {
        return admin.updateUser(id, req, u);
    }

    @DeleteMapping("/users/{id}")
    public ResponseEntity<Void> deleteUser(@PathVariable Integer id, @AuthenticationPrincipal AuthUser u) {
        admin.deleteUser(id, u);
        return ResponseEntity.noContent().build();
    }

    /** v1.5: phòng được phân công của 1 tài khoản. */
    @GetMapping("/users/{id}/rooms")
    public UserRooms userRooms(@PathVariable Integer id) {
        return admin.userRooms(id);
    }

    /** v1.5: THAY THẾ TOÀN BỘ phân công phòng (id không tồn tại → 400, trùng lặp bỏ qua). */
    @PutMapping("/users/{id}/rooms")
    public UserRooms assignRooms(@PathVariable Integer id, @RequestBody(required = false) AssignRoomsRequest req,
                                 @AuthenticationPrincipal AuthUser u) {
        return admin.assignRooms(id, req == null ? null : req.roomIds(), u);
    }

    @PostMapping("/rooms")
    public ResponseEntity<RoomRow> createRoom(@RequestBody RoomRequest req, @AuthenticationPrincipal AuthUser u) {
        return ResponseEntity.status(HttpStatus.CREATED).body(admin.createRoom(req, u));
    }

    @PutMapping("/rooms/{id}")
    public RoomRow updateRoom(@PathVariable Integer id, @RequestBody RoomRequest req, @AuthenticationPrincipal AuthUser u) {
        return admin.updateRoom(id, req, u);
    }

    @DeleteMapping("/rooms/{id}")
    public ResponseEntity<Void> deleteRoom(@PathVariable Integer id, @AuthenticationPrincipal AuthUser u) {
        admin.deleteRoom(id, u);
        return ResponseEntity.noContent().build();
    }

    @PutMapping("/computers/{id}/room")
    public ResponseEntity<Void> move(@PathVariable Integer id, @RequestBody MoveRequest req, @AuthenticationPrincipal AuthUser u) {
        admin.moveComputer(id, req == null ? null : req.roomId(), u);
        return ResponseEntity.noContent().build();
    }

    @DeleteMapping("/computers/{id}")
    public ResponseEntity<Void> deleteComputer(@PathVariable Integer id, @AuthenticationPrincipal AuthUser u) {
        admin.deleteComputer(id, u);
        return ResponseEntity.noContent().build();
    }
}
