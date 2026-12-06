package vn.edu.vku.labmaster.controller;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import vn.edu.vku.labmaster.dto.AppPolicyDtos.AppBlockDto;
import vn.edu.vku.labmaster.dto.AppPolicyDtos.ExceptionsRequest;
import vn.edu.vku.labmaster.dto.AppPolicyDtos.PolicyDto;
import vn.edu.vku.labmaster.dto.AppPolicyDtos.PolicyRequest;
import vn.edu.vku.labmaster.dto.LayoutDtos.Layout;
import vn.edu.vku.labmaster.dto.LayoutDtos.LayoutRequest;
import vn.edu.vku.labmaster.dto.SessionDtos.AttendanceEditRequest;
import vn.edu.vku.labmaster.dto.SessionDtos.Report;
import vn.edu.vku.labmaster.dto.SessionDtos.SessionDto;
import vn.edu.vku.labmaster.dto.SessionDtos.StartSessionRequest;
import vn.edu.vku.labmaster.entity.ClassSession;
import vn.edu.vku.labmaster.security.AuthUser;
import vn.edu.vku.labmaster.security.RoomAccessService;
import vn.edu.vku.labmaster.service.AppPolicyService;
import vn.edu.vku.labmaster.service.ClassSessionService;
import vn.edu.vku.labmaster.service.LayoutService;
import vn.edu.vku.labmaster.service.StudentClassService;

import java.util.List;

/**
 * v1.6 – sơ đồ phòng (F2), buổi học + báo cáo (F4), chế độ tập trung (F5). Mọi endpoint: ADMIN hoặc TEACHER được phân
 * công phòng (404 phòng không tồn tại → 403 ROOM_FORBIDDEN), docs/03 Mục 9–11.
 */
@RestController
@RequestMapping("/api/v1")
public class RoomFeatureController {

    private final RoomAccessService access;
    private final LayoutService layouts;
    private final ClassSessionService sessions;
    private final AppPolicyService policies;
    private final StudentClassService classes;

    public RoomFeatureController(RoomAccessService access, LayoutService layouts, ClassSessionService sessions,
                                 AppPolicyService policies, StudentClassService classes) {
        this.classes = classes;
        this.access = access;
        this.layouts = layouts;
        this.sessions = sessions;
        this.policies = policies;
    }

    // ---- F2: sơ đồ phòng

    @GetMapping("/rooms/{roomId}/layout")
    public Layout layout(@PathVariable Integer roomId, @AuthenticationPrincipal AuthUser user) {
        access.requireRoom(user, roomId);
        return layouts.get(roomId);
    }

    @PutMapping("/rooms/{roomId}/layout")
    public Layout putLayout(@PathVariable Integer roomId, @RequestBody(required = false) LayoutRequest req,
                            @AuthenticationPrincipal AuthUser user) {
        access.requireRoom(user, roomId);
        return layouts.put(roomId, req, user.id());
    }

    // ---- F4: buổi học

    @PostMapping("/rooms/{roomId}/sessions")
    public ResponseEntity<SessionDto> startSession(@PathVariable Integer roomId,
                                                   @RequestBody(required = false) StartSessionRequest req,
                                                   @AuthenticationPrincipal AuthUser user) {
        RoomAccessService.requireTeaching(user); // v1.14 TEACHING: ADMIN chỉ đọc
        access.requireRoom(user, roomId);
        Integer classId = req == null ? null : req.classId();
        if (classId != null) classes.require(user, classId); // v1.8: lớp không tồn tại / của người khác → 404
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(sessions.start(roomId, req == null ? null : req.title(), classId, user.id(), null));
    }

    @GetMapping("/rooms/{roomId}/sessions")
    public List<SessionDto> listSessions(@PathVariable Integer roomId, @RequestParam(defaultValue = "20") int limit,
                                         @AuthenticationPrincipal AuthUser user) {
        access.requireRoom(user, roomId);
        return sessions.list(roomId, limit);
    }

    /** 200 + buổi đang mở; 204 nếu phòng không có buổi nào đang mở. */
    @GetMapping("/rooms/{roomId}/sessions/active")
    public ResponseEntity<SessionDto> activeSession(@PathVariable Integer roomId, @AuthenticationPrincipal AuthUser user) {
        access.requireRoom(user, roomId);
        return sessions.active(roomId).map(ResponseEntity::ok).orElseGet(() -> ResponseEntity.noContent().build());
    }

    @PostMapping("/sessions/{id}/end")
    public SessionDto endSession(@PathVariable Integer id, @AuthenticationPrincipal AuthUser user) {
        RoomAccessService.requireTeaching(user); // v1.14 TEACHING: ADMIN chỉ đọc
        requireSessionRoom(id, user);
        return sessions.end(id, user.id(), null);
    }

    @GetMapping("/sessions/{id}/report")
    public Report report(@PathVariable Integer id, @AuthenticationPrincipal AuthUser user) {
        requireSessionRoom(id, user);
        return sessions.report(id);
    }

    /** v1.7: sửa tay 1 dòng điểm danh (vd. Vắng có phép) – trả báo cáo mới. */
    @PutMapping("/sessions/{id}/attendance")
    public Report editAttendance(@PathVariable Integer id, @RequestBody(required = false) AttendanceEditRequest req,
                                 @AuthenticationPrincipal AuthUser user) {
        RoomAccessService.requireTeaching(user); // v1.14 TEACHING: ADMIN chỉ đọc
        requireSessionRoom(id, user);
        return sessions.editAttendance(id, req, user.id());
    }

    /** Buổi không tồn tại → 404; phòng của buổi không được phân công → 403. */
    private void requireSessionRoom(Integer id, AuthUser user) {
        ClassSession s = sessions.require(id);
        access.checkRoom(user, s.getRoomId());
    }

    // ---- F5: chế độ tập trung

    @GetMapping("/rooms/{roomId}/app-policy")
    public PolicyDto policy(@PathVariable Integer roomId, @AuthenticationPrincipal AuthUser user) {
        access.requireRoom(user, roomId);
        return policies.get(roomId);
    }

    @PutMapping("/rooms/{roomId}/app-policy")
    public PolicyDto putPolicy(@PathVariable Integer roomId, @RequestBody(required = false) PolicyRequest req,
                               @AuthenticationPrincipal AuthUser user) {
        RoomAccessService.requireTeaching(user); // v1.14 TEACHING: ADMIN chỉ đọc
        access.requireRoom(user, roomId);
        return policies.update(roomId, req, user.id(), null);
    }

    /** v1.13 (docs/03 18.6): thay thế toàn bộ ngoại lệ theo máy của phòng → DTO 10.1. */
    @PutMapping("/rooms/{roomId}/app-policy/exceptions")
    public PolicyDto putExceptions(@PathVariable Integer roomId, @RequestBody(required = false) ExceptionsRequest req,
                                   @AuthenticationPrincipal AuthUser user) {
        RoomAccessService.requireTeaching(user); // v1.14 TEACHING: ADMIN chỉ đọc
        access.requireRoom(user, roomId);
        return policies.updateExceptions(roomId, req, user.id());
    }

    @GetMapping("/rooms/{roomId}/app-blocks")
    public List<AppBlockDto> appBlocks(@PathVariable Integer roomId, @RequestParam(defaultValue = "100") int limit,
                                       @AuthenticationPrincipal AuthUser user) {
        access.requireRoom(user, roomId);
        return policies.blocks(roomId, limit);
    }
}
