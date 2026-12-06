package vn.edu.vku.labmaster.controller;

import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import vn.edu.vku.labmaster.dto.MessageDtos.*;
import vn.edu.vku.labmaster.entity.Computer;
import vn.edu.vku.labmaster.security.AuthUser;
import vn.edu.vku.labmaster.security.RoomAccessService;
import vn.edu.vku.labmaster.service.CommandService;
import vn.edu.vku.labmaster.service.HandService;
import vn.edu.vku.labmaster.service.MessageService;

import java.util.List;

/**
 * v1.11 – Tin nhắn 2 chiều & Giơ tay (docs/03 Mục 16.1–16.4). Mọi endpoint: ADMIN hoặc TEACHER được phân công phòng
 * (phòng / máy không tồn tại → 404, không được phân công → 403 ROOM_FORBIDDEN).
 */
@RestController
@RequestMapping("/api/v1")
public class MessageController {

    private final RoomAccessService access;
    private final MessageService messages;
    private final HandService hands;
    private final CommandService commands;

    public MessageController(RoomAccessService access, MessageService messages, HandService hands, CommandService commands) {
        this.access = access;
        this.messages = messages;
        this.hands = hands;
        this.commands = commands;
    }

    /** 16.1 – cũ → mới, {@code limit} 1–500 tin mới nhất trước mốc {@code before} (id). */
    @GetMapping("/rooms/{roomId}/messages")
    public List<MessageDto> list(@PathVariable Integer roomId,
                                 @RequestParam(required = false) Integer computerId,
                                 @RequestParam(required = false) Integer sessionId,
                                 @RequestParam(required = false) Long before,
                                 @RequestParam(required = false) Integer limit,
                                 @AuthenticationPrincipal AuthUser user) {
        access.requireRoom(user, roomId);
        return messages.list(roomId, computerId, sessionId, before, limit);
    }

    /** 16.2 – {"computerId":12} hoặc {} (cả phòng) → {"updated": n}. */
    @PostMapping("/rooms/{roomId}/messages/read")
    public MarkReadResult markRead(@PathVariable Integer roomId, @RequestBody(required = false) MarkReadRequest req,
                                   @AuthenticationPrincipal AuthUser user) {
        RoomAccessService.requireTeaching(user); // v1.14 TEACHING: ADMIN chỉ đọc
        access.requireRoom(user, roomId);
        return new MarkReadResult(messages.markRead(roomId, req == null ? null : req.computerId()));
    }

    /** 16.3 – trả lời 1 máy (như SEND_MESSAGE; offline → 409 COMPUTER_OFFLINE; audit SEND_MESSAGE). */
    @PostMapping("/computers/{id}/messages")
    public SendMessageResult send(@PathVariable Integer id, @RequestBody(required = false) SendMessageRequest req,
                                  @AuthenticationPrincipal AuthUser user) {
        RoomAccessService.requireTeaching(user); // v1.14 TEACHING: ADMIN chỉ đọc
        Computer c = access.requireComputer(user, id);
        return new SendMessageResult(commands.sendMessage(c, req == null ? null : req.body(),
                req == null ? null : req.level(), req == null ? null : req.replyTo(), user));
    }

    /** 16.4 – hàng chờ giơ tay đang mở của phòng, cũ → mới. */
    @GetMapping("/rooms/{roomId}/hands")
    public List<HandDto> hands(@PathVariable Integer roomId, @AuthenticationPrincipal AuthUser user) {
        access.requireRoom(user, roomId);
        return hands.list(roomId);
    }

    /** 16.4 – giảng viên hạ tay 1 máy → 204 (máy không giơ tay cũng 204 – idempotent). */
    @PostMapping("/computers/{id}/hand/lower")
    public ResponseEntity<Void> lower(@PathVariable Integer id, @AuthenticationPrincipal AuthUser user) {
        RoomAccessService.requireTeaching(user); // v1.14 TEACHING: ADMIN chỉ đọc
        Computer c = access.requireComputer(user, id);
        hands.lowerByTeacher(c, user);
        return ResponseEntity.noContent().build();
    }

    /** 16.4 – hạ hết hàng chờ của phòng → 204. */
    @PostMapping("/rooms/{roomId}/hands/lower-all")
    public ResponseEntity<Void> lowerAll(@PathVariable Integer roomId, @AuthenticationPrincipal AuthUser user) {
        RoomAccessService.requireTeaching(user); // v1.14 TEACHING: ADMIN chỉ đọc
        access.requireRoom(user, roomId);
        hands.lowerAll(roomId, user);
        return ResponseEntity.noContent().build();
    }
}
