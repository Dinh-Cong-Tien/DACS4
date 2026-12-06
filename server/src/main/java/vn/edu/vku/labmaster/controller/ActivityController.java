package vn.edu.vku.labmaster.controller;

import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import vn.edu.vku.labmaster.dto.ActivityDtos.Timeline;
import vn.edu.vku.labmaster.dto.ActivityDtos.UsbEventDto;
import vn.edu.vku.labmaster.entity.ClassSession;
import vn.edu.vku.labmaster.entity.Computer;
import vn.edu.vku.labmaster.security.AuthUser;
import vn.edu.vku.labmaster.security.RoomAccessService;
import vn.edu.vku.labmaster.service.ActivityTimelineService;

import java.util.List;

/** v1.12 – Giám sát chuyên sâu (docs/03 Mục 17), ROOM: chỉ phòng được phân công (ADMIN: tất cả). */
@RestController
@RequestMapping("/api/v1")
public class ActivityController {

    private final ActivityTimelineService timelines;
    private final RoomAccessService access;

    public ActivityController(ActivityTimelineService timelines, RoomAccessService access) {
        this.timelines = timelines;
        this.access = access;
    }

    /**
     * 17.2 – Dòng thời gian 1 máy. Máy không tồn tại → 404; phòng hiện tại của máy không được phân công → 403. Có
     * {@code sessionId} → khoảng của buổi (phải được phân công cả phòng của buổi); bỏ qua from/to.
     */
    @GetMapping("/computers/{id}/timeline")
    public Timeline timeline(@PathVariable Integer id, @RequestParam(required = false) String from,
                             @RequestParam(required = false) String to, @RequestParam(required = false) Integer sessionId,
                             @AuthenticationPrincipal AuthUser user) {
        Computer c = access.requireComputer(user, id);
        ClassSession session = null;
        if (sessionId != null) {
            session = timelines.requireSession(sessionId);
            access.checkRoom(user, session.getRoomId());
        }
        return timelines.timeline(c, from, to, session);
    }

    /** 17.3 – USB_IN / USB_OUT của phòng, mới nhất trước. limit 1–500 (mặc định 100). */
    @GetMapping("/rooms/{roomId}/usb-events")
    public List<UsbEventDto> usbEvents(@PathVariable Integer roomId, @RequestParam(required = false) Integer limit,
                                       @AuthenticationPrincipal AuthUser user) {
        access.requireRoom(user, roomId);
        return timelines.usbEvents(roomId, limit);
    }
}
