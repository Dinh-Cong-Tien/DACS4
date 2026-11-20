package vn.edu.vku.labmaster.controller;

import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import vn.edu.vku.labmaster.dto.ComputerDtos.ComputerDto;
import vn.edu.vku.labmaster.dto.ComputerDtos.RoomDto;
import vn.edu.vku.labmaster.security.AuthUser;
import vn.edu.vku.labmaster.security.RoomAccessService;
import vn.edu.vku.labmaster.service.ComputerService;
import vn.edu.vku.labmaster.service.ThumbnailService;

import java.util.List;
import java.util.Map;

/** Phòng máy (docs/03 Mục 2). v1.5: mọi endpoint theo phòng kiểm phân công (RoomAccessService). */
@RestController
@RequestMapping("/api/v1/rooms")
public class RoomController {

    private final ComputerService computers;
    private final ThumbnailService thumbnails;
    private final RoomAccessService access;

    public RoomController(ComputerService computers, ThumbnailService thumbnails, RoomAccessService access) {
        this.computers = computers;
        this.thumbnails = thumbnails;
        this.access = access;
    }

    /** Chỉ phòng được phân công (ADMIN: tất cả, kèm teacherUsernames). */
    @GetMapping
    public List<RoomDto> rooms(@AuthenticationPrincipal AuthUser user) {
        return computers.rooms(user);
    }

    @GetMapping("/{roomId}/computers")
    public List<ComputerDto> computers(@PathVariable Integer roomId, @AuthenticationPrincipal AuthUser user) {
        access.requireRoom(user, roomId);
        return computers.computersInRoom(roomId);
    }

    // ---- Lưới giám sát màn hình (docs/03 Mục 2.7, v1.2)

    @GetMapping("/{roomId}/thumbnails")
    public List<Map<String, Object>> thumbnails(@PathVariable Integer roomId, @AuthenticationPrincipal AuthUser user) {
        access.requireRoom(user, roomId);
        return thumbnails.snapshot(roomId);
    }

    @PostMapping("/{roomId}/thumbnails/start")
    public ResponseEntity<Void> thumbnailsStart(@PathVariable Integer roomId,
                                                @RequestHeader(value = "X-Client-Id", required = false) String clientId,
                                                @AuthenticationPrincipal AuthUser user) {
        String cid = BroadcastController.requireClientId(clientId, user);
        access.requireRoom(user, roomId);
        thumbnails.start(roomId, cid, user.id());
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/{roomId}/thumbnails/stop")
    public ResponseEntity<Void> thumbnailsStop(@PathVariable Integer roomId,
                                               @RequestHeader(value = "X-Client-Id", required = false) String clientId,
                                               @AuthenticationPrincipal AuthUser user) {
        String cid = BroadcastController.requireClientId(clientId, user);
        access.requireRoom(user, roomId);
        thumbnails.stop(roomId, cid);
        return ResponseEntity.noContent().build();
    }
}
