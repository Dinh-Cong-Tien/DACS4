package vn.edu.vku.labmaster.service;

import com.fasterxml.jackson.databind.JsonNode;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import vn.edu.vku.labmaster.dto.MessageDtos.HandDto;
import vn.edu.vku.labmaster.entity.ClassSession;
import vn.edu.vku.labmaster.entity.Computer;
import vn.edu.vku.labmaster.entity.ComputerStatus;
import vn.edu.vku.labmaster.entity.HandRaise;
import vn.edu.vku.labmaster.entity.User;
import vn.edu.vku.labmaster.repository.ClassSessionRepository;
import vn.edu.vku.labmaster.repository.ComputerRepository;
import vn.edu.vku.labmaster.repository.HandRaiseRepository;
import vn.edu.vku.labmaster.repository.UserRepository;
import vn.edu.vku.labmaster.security.AuthUser;
import vn.edu.vku.labmaster.tcp.ClientSession;
import vn.edu.vku.labmaster.tcp.Opcode;
import vn.edu.vku.labmaster.tcp.SessionRegistry;
import vn.edu.vku.labmaster.websocket.ComputerStatusPublisher;

import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.function.Supplier;
import java.util.stream.Collectors;

/**
 * v1.11 – Giơ tay (docs/01 0x0038 / 0x0039, docs/03 Mục 16.4, docs/05 Mục 11).
 *
 * <p>Mọi thay đổi hàng chờ của một phòng chạy trong {@link RoomLocks} của phòng đó → thứ tự nhất quán. Hàng chờ = các
 * lần giơ tay đang mở của phòng sắp theo (raised_at, id); {@code position} = chỉ số + 1. Sau MỖI thay đổi: máy vừa hạ tay
 * nhận HAND_STATE {@code raised=false} (lý do), MỌI máy còn giơ tay của phòng nhận HAND_STATE {@code raised=true} với
 * position mới, và /topic/rooms/{roomId}/hands nhận {@code RAISED} / {@code LOWERED}.
 *
 * <p>Các hook {@code on*} được gọi khi ĐANG giữ lock phòng (ComputerService.onDisconnect, ClassSessionService.endAt,
 * ExamService.start, StateRestorer, AdminService.moveComputer) – lock là ReentrantLock nên gọi lồng vẫn an toàn.
 */
@Service
public class HandService {

    private static final Logger log = LoggerFactory.getLogger(HandService.class);
    public static final int MAX_NOTE = 100;
    /** Lý do chỉ dùng trong HAND_STATE (không lưu DB): đồng bộ khi kết nối lại / đổi phòng. */
    public static final String SYNC = "SYNC";

    private final HandRaiseRepository hands;
    private final ComputerRepository computers;
    private final ClassSessionRepository sessions;
    private final StudentIdentity identity;
    private final SessionRegistry registry;
    private final RoomLocks roomLocks;
    private final ComputerStatusPublisher publisher;
    private final UserRepository users;
    private Supplier<LocalDateTime> clock = LocalDateTime::now;

    private ActivityLog activity;

    /** v1.12 (setter – giữ test cũ): HAND_RAISE (lần giơ tay mới) vào dòng thời gian của máy (docs/05 Mục 12). */
    @org.springframework.beans.factory.annotation.Autowired
    public void setV112(ActivityLog activity) {
        this.activity = activity;
    }

    public HandService(HandRaiseRepository hands, ComputerRepository computers, ClassSessionRepository sessions,
                       StudentIdentity identity, SessionRegistry registry, RoomLocks roomLocks,
                       ComputerStatusPublisher publisher, UserRepository users) {
        this.hands = hands;
        this.computers = computers;
        this.sessions = sessions;
        this.identity = identity;
        this.registry = registry;
        this.roomLocks = roomLocks;
        this.publisher = publisher;
        this.users = users;
    }

    void setClock(Supplier<LocalDateTime> clock) {
        this.clock = clock;
    }

    private LocalDateTime now() {
        return clock.get().truncatedTo(ChronoUnit.MICROS);
    }

    // ------------------------------------------------------------------ TCP: HAND_RAISE (0x0038)

    /**
     * raised=true → giơ tay (đang giơ → chỉ cập nhật note nếu có trường note, không đổi thứ tự); false → tự hạ (SELF).
     * Luôn trả HAND_STATE cho máy gửi. Máy IN_EXAM → bỏ qua.
     */
    public void onHandRaise(ClientSession s, JsonNode n) {
        Integer cid = s.computerId();
        if (cid == null || s.roomId() == null) return;
        roomLocks.run(s.roomId(), () -> {
            Computer c = computers.findById(cid).orElse(null);
            if (c == null) return;
            if (c.getStatus() == ComputerStatus.IN_EXAM) {
                log.debug("HAND_RAISE từ {} đang thi → bỏ qua", c.getComputerName());
                return;
            }
            boolean raised = n.path("raised").asBoolean(false);
            boolean hasNote = n.has("note");
            String note = n.path("note").isTextual() ? StudentIdentity.clip(n.get("note").asText(), MAX_NOTE) : null;
            Optional<HandRaise> open = hands.findFirstByComputerIdAndLoweredAtIsNull(cid);
            if (raised) {
                if (open.isPresent()) {
                    HandRaise h = open.get();
                    if (hasNote) {
                        h.setNote(note);
                        hands.save(h);
                    }
                    List<HandRaise> q = queue(h.getRoomId());
                    int pos = positionOf(q, cid);
                    sendState(s, true, pos, null, null);
                    publishRaised(h, c, pos);
                    return;
                }
                Integer sid = sessions.findFirstByRoomIdAndEndedAtIsNull(c.getRoomId()).map(ClassSession::getId).orElse(null);
                StudentIdentity.Who who = identity.resolve(sid, c, null, null);
                HandRaise h = new HandRaise(c.getRoomId(), cid, sid, now());
                h.setNote(note);
                h.setStudentCode(who.code());
                h.setStudentName(who.name());
                h = hands.save(h);
                if (activity != null) activity.record(c, vn.edu.vku.labmaster.entity.ActivityType.HAND_RAISE, vn.edu.vku.labmaster.entity.ActivitySeverity.INFO, note);
                List<HandRaise> q = broadcastPositions(c.getRoomId());
                publishRaised(h, c, positionOf(q, cid));
            } else {
                if (open.isPresent()) {
                    lower(open.get(), HandRaise.SELF, null, null, HandRaise.SELF);
                } else {
                    sendState(s, false, 0, null, HandRaise.SELF);
                }
            }
        });
    }

    // ------------------------------------------------------------------ REST

    /** 16.4: hàng chờ đang mở của phòng, cũ → mới. */
    public List<HandDto> list(Integer roomId) {
        List<HandRaise> q = queue(roomId);
        Map<Integer, String> names = new HashMap<>();
        Set<Integer> ids = q.stream().map(HandRaise::getComputerId).collect(Collectors.toSet());
        if (!ids.isEmpty()) computers.findAllById(ids).forEach(c -> names.put(c.getId(), c.getComputerName()));
        List<HandDto> out = new ArrayList<>(q.size());
        for (int i = 0; i < q.size(); i++) out.add(toDto(q.get(i), names.get(q.get(i).getComputerId()), i + 1));
        return out;
    }

    /** 16.4: giảng viên hạ tay 1 máy (TEACHER). Máy không giơ tay → không làm gì. @return true nếu đã hạ. */
    public boolean lowerByTeacher(Computer c, AuthUser user) {
        String by = teacherName(user);
        return roomLocks.call(c.getRoomId(), () -> {
            Optional<HandRaise> open = hands.findFirstByComputerIdAndLoweredAtIsNull(c.getId());
            if (open.isEmpty()) return false;
            lower(open.get(), HandRaise.TEACHER, user == null ? null : user.id(), by, HandRaise.TEACHER);
            return true;
        });
    }

    /** 16.4: hạ hết hàng chờ của phòng (TEACHER). @return số máy đã hạ. */
    public int lowerAll(Integer roomId, AuthUser user) {
        String by = teacherName(user);
        return roomLocks.call(roomId, () -> lowerAllInRoom(roomId, HandRaise.TEACHER, user == null ? null : user.id(), by,
                HandRaise.TEACHER, now()));
    }

    // ------------------------------------------------------------------ hook (đang giữ lock phòng)

    /** Buổi học kết thúc (ClassSessionService.endAt): hạ hết, lý do SESSION_END, lowered_at = giờ kết thúc. */
    public void onSessionEnded(Integer roomId, LocalDateTime at) {
        try {
            lowerAllInRoom(roomId, HandRaise.SESSION_END, null, null, HandRaise.SESSION_END, at.truncatedTo(ChronoUnit.MICROS));
        } catch (Exception e) {
            log.warn("Không hạ được tay khi kết thúc buổi phòng {}: {}", roomId, e.toString());
        }
    }

    /** Máy bị đánh dấu OFFLINE (ComputerService.onDisconnect): hạ tay lý do OFFLINE, cập nhật thứ tự các máy còn lại. */
    public void onComputerOffline(Integer computerId) {
        try {
            hands.findFirstByComputerIdAndLoweredAtIsNull(computerId)
                    .ifPresent(h -> lower(h, HandRaise.OFFLINE, null, null, null));
        } catch (Exception e) {
            log.warn("Không hạ được tay máy #{} khi offline: {}", computerId, e.toString());
        }
    }

    /** Máy vào thi (ExamService.start): hạ tay lý do SELF (Kiosk không có nút giơ tay). */
    public void onExamStarted(Integer computerId) {
        try {
            hands.findFirstByComputerIdAndLoweredAtIsNull(computerId)
                    .ifPresent(h -> lower(h, HandRaise.SELF, null, null, HandRaise.SELF));
        } catch (Exception e) {
            log.warn("Không hạ được tay máy #{} khi vào thi: {}", computerId, e.toString());
        }
    }

    /**
     * Máy bị chuyển sang phòng khác (AdminService.moveComputer, lock phòng CŨ): hàng chờ thuộc phòng nên hạ tay
     * (TEACHER, lowered_by = người chuyển); máy nhận HAND_STATE SYNC (không hiện "Giảng viên đã thấy").
     */
    public void onComputerLeftRoom(Integer computerId, Integer actorId) {
        try {
            hands.findFirstByComputerIdAndLoweredAtIsNull(computerId)
                    .ifPresent(h -> lower(h, HandRaise.TEACHER, actorId, null, SYNC));
        } catch (Exception e) {
            log.warn("Không hạ được tay máy #{} khi đổi phòng: {}", computerId, e.toString());
        }
    }

    /** StateRestorer: máy vừa kết nối lại nhận HAND_STATE SYNC (trạng thái + thứ tự hiện tại). */
    public void syncOnRestore(ClientSession s) {
        if (s.computerId() == null) return;
        Optional<HandRaise> open = hands.findFirstByComputerIdAndLoweredAtIsNull(s.computerId());
        if (open.isPresent()) {
            int pos = positionOf(queue(open.get().getRoomId()), s.computerId());
            sendState(s, true, pos, null, SYNC);
        } else {
            sendState(s, false, 0, null, SYNC);
        }
    }

    // ------------------------------------------------------------------ lõi

    private int lowerAllInRoom(Integer roomId, String reason, Integer byId, String byName, String stateReason, LocalDateTime at) {
        List<HandRaise> q = queue(roomId);
        for (HandRaise h : q) {
            h.lower(at, reason, byId);
            hands.save(h);
            sendTo(h.getComputerId(), false, 0, byName, stateReason);
            publishLowered(roomId, h.getComputerId(), reason);
        }
        return q.size();
    }

    /**
     * Hạ 1 lần giơ tay: lưu, gửi HAND_STATE raised=false cho máy đó ({@code stateReason} null → không gửi, vd. máy đã
     * offline), đẩy LOWERED, rồi gửi lại position cho mọi máy còn giơ tay của phòng.
     */
    private void lower(HandRaise h, String reason, Integer byId, String byName, String stateReason) {
        h.lower(now(), reason, byId);
        hands.save(h);
        if (stateReason != null) sendTo(h.getComputerId(), false, 0, byName, stateReason);
        publishLowered(h.getRoomId(), h.getComputerId(), reason);
        broadcastPositions(h.getRoomId());
    }

    /** Hàng chờ đang mở của phòng theo (raised_at, id). */
    List<HandRaise> queue(Integer roomId) {
        List<HandRaise> q = new ArrayList<>(hands.findByRoomIdAndLoweredAtIsNullOrderByRaisedAtAscIdAsc(roomId));
        q.removeIf(h -> !h.isOpen());
        q.sort(Comparator.comparing(HandRaise::getRaisedAt).thenComparing(HandRaise::getId, Comparator.nullsLast(Comparator.naturalOrder())));
        return q;
    }

    /** Gửi HAND_STATE (raised=true, position) cho MỌI máy đang giơ tay của phòng. @return hàng chờ hiện tại. */
    private List<HandRaise> broadcastPositions(Integer roomId) {
        List<HandRaise> q = queue(roomId);
        for (int i = 0; i < q.size(); i++) sendTo(q.get(i).getComputerId(), true, i + 1, null, null);
        return q;
    }

    static int positionOf(List<HandRaise> q, Integer computerId) {
        for (int i = 0; i < q.size(); i++) if (q.get(i).getComputerId().equals(computerId)) return i + 1;
        return 0;
    }

    private void sendTo(Integer computerId, boolean raised, int position, String loweredBy, String reason) {
        ClientSession s = registry.get(computerId);
        if (s != null && !s.isClosed()) sendState(s, raised, position, loweredBy, reason);
    }

    /** HAND_STATE (0x0039): {raised, position, loweredBy, reason}. */
    static Map<String, Object> statePayload(boolean raised, int position, String loweredBy, String reason) {
        Map<String, Object> p = new LinkedHashMap<>();
        p.put("raised", raised);
        p.put("position", raised ? position : 0);
        p.put("loweredBy", loweredBy);
        p.put("reason", reason);
        return p;
    }

    private static void sendState(ClientSession s, boolean raised, int position, String loweredBy, String reason) {
        s.sendJson(Opcode.HAND_STATE, statePayload(raised, position, loweredBy, reason));
    }

    private void publishRaised(HandRaise h, Computer c, int position) {
        Map<String, Object> ev = new LinkedHashMap<>();
        ev.put("event", "RAISED");
        ev.put("hand", toDto(h, c.getComputerName(), position));
        publisher.send(topic(h.getRoomId()), h.getRoomId(), ev);
    }

    private void publishLowered(Integer roomId, Integer computerId, String reason) {
        Map<String, Object> ev = new LinkedHashMap<>();
        ev.put("event", "LOWERED");
        ev.put("computerId", computerId);
        ev.put("reason", reason);
        publisher.send(topic(roomId), roomId, ev);
    }

    static String topic(Integer roomId) {
        return "/topic/rooms/" + roomId + "/hands";
    }

    private static HandDto toDto(HandRaise h, String computerName, int position) {
        return new HandDto(h.getComputerId(), computerName, h.getStudentCode(), h.getStudentName(), h.getNote(),
                h.getRaisedAt(), position);
    }

    private String teacherName(AuthUser user) {
        if (user == null) return null;
        return users.findById(user.id()).map(User::getFullName).orElse(user.username());
    }
}
