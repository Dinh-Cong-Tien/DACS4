package vn.edu.vku.labmaster.service;

import com.fasterxml.jackson.databind.JsonNode;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import vn.edu.vku.labmaster.dto.MessageDtos.Communication;
import vn.edu.vku.labmaster.dto.MessageDtos.MessageDto;
import vn.edu.vku.labmaster.entity.ChatMessage;
import vn.edu.vku.labmaster.entity.ClassSession;
import vn.edu.vku.labmaster.entity.Computer;
import vn.edu.vku.labmaster.entity.ComputerStatus;
import vn.edu.vku.labmaster.entity.HandRaise;
import vn.edu.vku.labmaster.repository.ChatMessageRepository;
import vn.edu.vku.labmaster.repository.ClassSessionRepository;
import vn.edu.vku.labmaster.repository.ComputerRepository;
import vn.edu.vku.labmaster.repository.HandRaiseRepository;
import vn.edu.vku.labmaster.tcp.ClientSession;
import vn.edu.vku.labmaster.websocket.ComputerStatusPublisher;

import java.time.Duration;
import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.function.Supplier;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

/**
 * v1.11 – Tin nhắn 2 chiều (docs/03 Mục 16, docs/05 Mục 11). Lưu tin TEACHER (1 dòng / máy đã gửi được, cùng
 * message_id) và tin STUDENT (0x0037), "Đã hiểu" (MESSAGE_ACK → read_at), giảng viên đánh dấu đã đọc, và thống kê
 * {@code communication} của báo cáo buổi. Sự kiện realtime: /topic/rooms/{roomId}/messages ({@code NEW} / {@code READ}).
 * <p>v1.22 – hai hội thoại tách biệt theo {@code audience}: TEACHER (người dùng ↔ giảng viên; sự kiện gắn header phòng → giảng
 * viên được phân công, quản trị viên bị {@code RoomOutboundInterceptor} lọc bỏ) và ADMIN (người dùng ↔ quản trị viên; sự kiện
 * không gắn header phòng → chỉ quản trị viên nhận).
 */
@Service
public class MessageService {

    private static final Logger log = LoggerFactory.getLogger(MessageService.class);
    public static final int MAX_BODY = 500;
    static final int DEFAULT_LIMIT = 100;
    static final int MAX_LIMIT = 500;
    /** messageId / replyTo: ≤ 40 ký tự ASCII in được (docs/01 0x0034). */
    private static final Pattern MESSAGE_ID = Pattern.compile("^[\\x21-\\x7E]{1,40}$");

    private final ChatMessageRepository messages;
    private final HandRaiseRepository hands;
    private final ClassSessionRepository sessions;
    private final ComputerRepository computers;
    private final StudentIdentity identity;
    private final StudentMessageLimiter limiter;
    private final ComputerStatusPublisher publisher;
    private Supplier<LocalDateTime> clock = LocalDateTime::now;

    private ActivityLog activity;

    /** v1.12 (setter – giữ test cũ): MESSAGE (tin người dùng gửi) vào dòng thời gian của máy (docs/05 Mục 12). */
    @org.springframework.beans.factory.annotation.Autowired
    public void setV112(ActivityLog activity) {
        this.activity = activity;
    }

    public MessageService(ChatMessageRepository messages, HandRaiseRepository hands, ClassSessionRepository sessions,
                          ComputerRepository computers, StudentIdentity identity, StudentMessageLimiter limiter,
                          ComputerStatusPublisher publisher) {
        this.messages = messages;
        this.hands = hands;
        this.sessions = sessions;
        this.computers = computers;
        this.identity = identity;
        this.limiter = limiter;
        this.publisher = publisher;
    }

    void setClock(Supplier<LocalDateTime> clock) {
        this.clock = clock;
    }

    private LocalDateTime now() {
        return clock.get().truncatedTo(ChronoUnit.MICROS);
    }

    private Integer openSessionId(Integer roomId) {
        return roomId == null ? null : sessions.findFirstByRoomIdAndEndedAtIsNull(roomId).map(ClassSession::getId).orElse(null);
    }

    // ------------------------------------------------------------------ giảng viên → máy

    /**
     * SEND_MESSAGE đã gửi được tới {@code recipients} (chỉ máy dispatched): 1 dòng TEACHER / máy, cùng messageId,
     * session_id = buổi đang mở của phòng máy; đẩy NEW cho từng dòng. Lỗi ghi DB không làm hỏng lệnh đã gửi (log WARN).
     */
    public void recordTeacher(String messageId, Collection<Computer> recipients, Integer senderUserId, String senderName,
                              String level, String body, String replyTo) {
        recordTeacher(messageId, recipients, senderUserId, senderName, level, body, replyTo, ChatMessage.AUDIENCE_TEACHER);
    }

    /** v1.22: như trên, {@code audience} = ADMIN khi người gửi là quản trị viên (hội thoại riêng với quản trị viên). */
    public void recordTeacher(String messageId, Collection<Computer> recipients, Integer senderUserId, String senderName,
                              String level, String body, String replyTo, String audience) {
        if (recipients == null || recipients.isEmpty() || body == null) return;
        LocalDateTime at = now();
        Map<Integer, Integer> sessionByRoom = new HashMap<>();
        String reply = validId(replyTo);
        for (Computer c : recipients) {
            try {
                Integer sid = sessionByRoom.computeIfAbsent(c.getRoomId(), r -> Optional.ofNullable(openSessionId(r)).orElse(-1));
                ChatMessage m = new ChatMessage(c.getRoomId(), c.getId(), sid == -1 ? null : sid, ChatMessage.TEACHER,
                        clip(body, MAX_BODY), at);
                m.setMessageId(messageId);
                m.setReplyTo(reply);
                m.setSenderUserId(senderUserId);
                m.setSenderName(clip(senderName, 100));
                m.setLevel(level == null ? "INFO" : level);
                m.setAudience(audience);
                ChatMessage saved = messages.save(m);
                publishNew(saved, c.getComputerName());
            } catch (Exception e) {
                log.warn("Không lưu được tin {} cho máy #{}: {}", messageId, c.getId(), e.toString());
            }
        }
    }

    /** MESSAGE_ACK: đặt read_at cho dòng TEACHER chưa đọc của (máy, messageId) → sự kiện READ. Lặp lại → không làm gì. */
    public void onAck(Integer computerId, String messageId) {
        if (computerId == null || validId(messageId) == null) return;
        List<ChatMessage> rows = messages.findByComputerIdAndMessageIdAndDirectionAndReadAtIsNull(computerId, messageId, ChatMessage.TEACHER);
        if (rows.isEmpty()) return;
        LocalDateTime at = now();
        rows.forEach(r -> r.setReadAt(at));
        messages.saveAll(rows);
        publishRead(rows.get(0).getRoomId(), computerId, rows.stream().map(ChatMessage::getId).toList(), rows.get(0).getAudience());
    }

    // ------------------------------------------------------------------ máy → giảng viên

    /**
     * STUDENT_MESSAGE (0x0037). Bỏ qua: chưa handshake, máy IN_EXAM, text rỗng, vượt giới hạn tốc độ (DEBUG).
     * @return dòng đã lưu, null nếu bỏ qua.
     */
    public ChatMessage onStudentMessage(ClientSession session, JsonNode n) {
        Integer cid = session.computerId();
        if (cid == null) return null;
        Computer c = computers.findById(cid).orElse(null);
        if (c == null) return null;
        if (c.getStatus() == ComputerStatus.IN_EXAM) {
            log.debug("STUDENT_MESSAGE từ {} đang thi → bỏ qua", c.getComputerName());
            return null;
        }
        String text = n.path("text").isTextual() ? n.get("text").asText().strip() : "";
        if (text.isEmpty()) return null;
        if (!limiter.tryAcquire(cid)) {
            log.debug("STUDENT_MESSAGE từ {} vượt giới hạn tốc độ → bỏ qua", c.getComputerName());
            return null;
        }
        Integer sid = openSessionId(c.getRoomId());
        StudentIdentity.Who who = identity.resolve(sid, c, textOrNull(n, "studentCode"), textOrNull(n, "studentName"));
        ChatMessage m = new ChatMessage(c.getRoomId(), cid, sid, ChatMessage.STUDENT, clip(text, MAX_BODY), now());
        m.setReplyTo(validId(textOrNull(n, "replyTo")));
        m.setAudience(audienceOf(textOrNull(n, "to"))); // v1.22: "ADMIN" = nhắn quản trị viên, khác/thiếu = giảng viên
        m.setStudentCode(who.code());
        m.setStudentName(who.name());
        ChatMessage saved = messages.save(m);
        publishNew(saved, c.getComputerName());
        if (activity != null) activity.record(c, vn.edu.vku.labmaster.entity.ActivityType.MESSAGE, vn.edu.vku.labmaster.entity.ActivitySeverity.INFO, saved.getBody());
        return saved;
    }

    // ------------------------------------------------------------------ REST

    /** 16.1: {@code limit} (1–500) tin mới nhất trước mốc {@code before}, trả cũ → mới. */
    public List<MessageDto> list(Integer roomId, Integer computerId, Integer sessionId, Long before, Integer limit) {
        return list(roomId, computerId, sessionId, before, limit, ChatMessage.AUDIENCE_TEACHER);
    }

    /** v1.22: chỉ tin của hội thoại {@code audience} (TEACHER / ADMIN). */
    public List<MessageDto> list(Integer roomId, Integer computerId, Integer sessionId, Long before, Integer limit, String audience) {
        int lim = limit == null ? DEFAULT_LIMIT : Math.max(1, Math.min(limit, MAX_LIMIT));
        List<ChatMessage> page = new ArrayList<>(messages.findPage(roomId, computerId, sessionId, before, audienceOf(audience),
                PageRequest.of(0, lim)));
        Collections.reverse(page);
        Map<Integer, String> names = new HashMap<>();
        Set<Integer> ids = page.stream().map(ChatMessage::getComputerId).collect(Collectors.toSet());
        if (!ids.isEmpty()) computers.findAllById(ids).forEach(c -> names.put(c.getId(), c.getComputerName()));
        return page.stream().map(m -> toDto(m, names.get(m.getComputerId()))).toList();
    }

    /** 16.2: đánh dấu đã đọc mọi tin STUDENT chưa đọc (của máy / cả phòng) → READ (1 sự kiện / máy). @return số dòng. */
    public int markRead(Integer roomId, Integer computerId) {
        return markRead(roomId, computerId, ChatMessage.AUDIENCE_TEACHER);
    }

    /** v1.22: chỉ tin của hội thoại {@code audience} – giảng viên đọc không làm tin gửi quản trị viên thành "đã đọc" và ngược lại. */
    public int markRead(Integer roomId, Integer computerId, String audience) {
        String aud = audienceOf(audience);
        List<ChatMessage> rows = computerId == null
                ? messages.findByRoomIdAndDirectionAndAudienceAndReadAtIsNull(roomId, ChatMessage.STUDENT, aud)
                : messages.findByRoomIdAndComputerIdAndDirectionAndAudienceAndReadAtIsNull(roomId, computerId, ChatMessage.STUDENT, aud);
        if (rows.isEmpty()) return 0;
        LocalDateTime at = now();
        rows.forEach(r -> r.setReadAt(at));
        messages.saveAll(rows);
        Map<Integer, List<Long>> byComputer = new TreeMap<>();
        for (ChatMessage r : rows) byComputer.computeIfAbsent(r.getComputerId(), k -> new ArrayList<>()).add(r.getId());
        byComputer.forEach((cid, ids) -> publishRead(roomId, cid, ids, aud));
        return rows.size();
    }

    // ------------------------------------------------------------------ báo cáo (16.5)

    public Communication communication(ClassSession s, LocalDateTime to) {
        return communication(messages.countTeacherMessages(s.getId()),
                messages.countBySessionIdAndDirection(s.getId(), ChatMessage.STUDENT),
                hands.findBySessionId(s.getId()), s.getStartedAt(), to);
    }

    /**
     * teacherMessages đếm theo message_id; handRaises = số lần giơ tay của buổi; avgHandWaitSeconds = trung bình
     * (lowered_at − raised_at) của các lần ĐÃ hạ có raised_at và lowered_at trong [from, to] (0 nếu không có).
     */
    static Communication communication(long teacher, long student, List<HandRaise> list, LocalDateTime from, LocalDateTime to) {
        long total = 0;
        int n = 0;
        for (HandRaise h : list) {
            LocalDateTime r = h.getRaisedAt(), l = h.getLoweredAt();
            if (r == null || l == null || r.isBefore(from) || l.isAfter(to) || l.isBefore(r)) continue;
            total += Duration.between(r, l).toMillis();
            n++;
        }
        long avg = n == 0 ? 0 : Math.round(total / 1000.0 / n);
        return new Communication(teacher, student, list.size(), avg);
    }

    // ------------------------------------------------------------------ helpers

    static MessageDto toDto(ChatMessage m, String computerName) {
        return new MessageDto(m.getId(), m.getRoomId(), m.getComputerId(), computerName, m.getSessionId(), m.getDirection(),
                m.getMessageId(), m.getReplyTo(), m.getSenderName(), m.getStudentCode(), m.getStudentName(), m.getLevel(),
                m.getBody(), m.getReadAt(), m.getCreatedAt(), m.getAudience());
    }

    /** v1.22: "ADMIN" → ADMIN, mọi giá trị khác (kể cả null) → TEACHER. */
    public static String audienceOf(String s) {
        return s != null && ChatMessage.AUDIENCE_ADMIN.equalsIgnoreCase(s.strip()) ? ChatMessage.AUDIENCE_ADMIN : ChatMessage.AUDIENCE_TEACHER;
    }

    /** v1.22: hội thoại ADMIN → không gắn header phòng (chỉ quản trị viên nhận); TEACHER → header phòng (giảng viên phòng đó). */
    private void publish(Integer roomId, String audience, Object ev) {
        publisher.send(topic(roomId), ChatMessage.AUDIENCE_ADMIN.equals(audience) ? null : roomId, ev);
    }

    private void publishNew(ChatMessage m, String computerName) {
        Map<String, Object> ev = new LinkedHashMap<>();
        ev.put("event", "NEW");
        ev.put("message", toDto(m, computerName));
        publish(m.getRoomId(), m.getAudience(), ev);
    }

    private void publishRead(Integer roomId, Integer computerId, List<Long> ids, String audience) {
        Map<String, Object> ev = new LinkedHashMap<>();
        ev.put("event", "READ");
        ev.put("computerId", computerId);
        ev.put("ids", ids);
        publish(roomId, audience, ev);
    }

    static String topic(Integer roomId) {
        return "/topic/rooms/" + roomId + "/messages";
    }

    /** messageId / replyTo hợp lệ (≤ 40 ký tự ASCII in được) → giữ; sai → null. */
    static String validId(String id) {
        return id != null && MESSAGE_ID.matcher(id).matches() ? id : null;
    }

    private static String textOrNull(JsonNode n, String field) {
        return n.path(field).isTextual() ? n.get(field).asText() : null;
    }

    private static String clip(String s, int max) {
        if (s == null) return null;
        return s.length() > max ? s.substring(0, max) : s;
    }
}
