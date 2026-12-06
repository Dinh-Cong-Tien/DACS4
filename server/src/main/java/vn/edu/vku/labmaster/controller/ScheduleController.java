package vn.edu.vku.labmaster.controller;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import vn.edu.vku.labmaster.dto.ScheduleDtos.ScheduleDto;
import vn.edu.vku.labmaster.dto.ScheduleDtos.ScheduleRequest;
import vn.edu.vku.labmaster.entity.Schedule;
import vn.edu.vku.labmaster.security.AuthUser;
import vn.edu.vku.labmaster.security.RoomAccessService;
import vn.edu.vku.labmaster.service.ScheduleService;

import java.util.List;

/**
 * Hẹn giờ tự động (v1.6 – F3, docs/03 Mục 12). Quyền theo phòng của lịch; tạo / sửa / xóa / chạy ngay lịch SHUTDOWN chỉ
 * ADMIN (403 FORBIDDEN); v1.14: tạo / sửa / chạy ngay lịch GIẢNG DẠY ({@code ScheduleAction.isTeaching}) chỉ TEACHER,
 * ADMIN vẫn xem và xóa được (ScheduleService).
 */
@RestController
@RequestMapping("/api/v1/schedules")
public class ScheduleController {

    private final ScheduleService schedules;
    private final RoomAccessService access;

    public ScheduleController(ScheduleService schedules, RoomAccessService access) {
        this.schedules = schedules;
        this.access = access;
    }

    /** roomId tùy chọn: có → phòng đó (kiểm phân công); không → mọi lịch của các phòng được phân công. */
    @GetMapping
    public List<ScheduleDto> list(@RequestParam(required = false) Integer roomId, @AuthenticationPrincipal AuthUser user) {
        if (roomId != null) {
            access.requireRoom(user, roomId);
            return schedules.list(roomId, null);
        }
        return schedules.list(null, access.accessibleRoomIds(user));
    }

    @PostMapping
    public ResponseEntity<ScheduleDto> create(@RequestBody(required = false) ScheduleRequest req, @AuthenticationPrincipal AuthUser user) {
        return ResponseEntity.status(HttpStatus.CREATED).body(schedules.create(req, user)); // kiểm phòng trong service
    }

    @PutMapping("/{id}")
    public ScheduleDto update(@PathVariable Integer id, @RequestBody(required = false) ScheduleRequest req,
                              @AuthenticationPrincipal AuthUser user) {
        requireScheduleRoom(id, user);
        return schedules.update(id, req, user);
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> delete(@PathVariable Integer id, @AuthenticationPrincipal AuthUser user) {
        requireScheduleRoom(id, user);
        schedules.delete(id, user);
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/{id}/run-now")
    public ScheduleDto runNow(@PathVariable Integer id, @AuthenticationPrincipal AuthUser user) {
        requireScheduleRoom(id, user);
        return schedules.runNow(id, user);
    }

    private void requireScheduleRoom(Integer id, AuthUser user) {
        Schedule s = schedules.require(id);
        access.checkRoom(user, s.getRoomId());
    }
}
