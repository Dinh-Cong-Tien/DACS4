package vn.edu.vku.labmaster.entity;

import jakarta.persistence.*;

import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;

/**
 * Tin nhắn 2 chiều (v1.11 – bảng messages, docs/03 Mục 16). 1 dòng / (tin, máy): tin TEACHER gửi N máy = N dòng cùng
 * {@code message_id}; tin STUDENT có {@code reply_to} = messageId đang trả lời. {@code read_at}: TEACHER = máy bấm
 * "Đã hiểu", STUDENT = giảng viên đã đọc. Không quan hệ JPA, chỉ cột id. Tên lớp tránh trùng {@code Message} của Spring.
 * <p>v1.22 {@code audience}: hội thoại thuộc phía nào – {@link #AUDIENCE_TEACHER} (người dùng ↔ giảng viên) hay
 * {@link #AUDIENCE_ADMIN} (người dùng ↔ quản trị viên). Hai hội thoại tách biệt: giảng viên chỉ thấy TEACHER, quản trị viên
 * chỉ thấy ADMIN.
 */
@Entity
@Table(name = "messages")
public class ChatMessage {
    public static final String TEACHER = "TEACHER";
    public static final String STUDENT = "STUDENT";
    /** v1.22 – hội thoại với giảng viên (mặc định, gồm mọi tin trước v1.22). */
    public static final String AUDIENCE_TEACHER = "TEACHER";
    /** v1.22 – hội thoại với quản trị viên. */
    public static final String AUDIENCE_ADMIN = "ADMIN";

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "room_id", nullable = false)
    private Integer roomId;

    @Column(name = "computer_id", nullable = false)
    private Integer computerId;

    @Column(name = "session_id")
    private Integer sessionId;

    @Column(nullable = false, length = 8)
    private String direction;

    @Column(name = "message_id", length = 40)
    private String messageId;

    @Column(name = "reply_to", length = 40)
    private String replyTo;

    @Column(name = "sender_user_id")
    private Integer senderUserId;

    @Column(name = "sender_name", length = 100)
    private String senderName;

    @Column(name = "student_code", length = 20)
    private String studentCode;

    @Column(name = "student_name", length = 100)
    private String studentName;

    @Column(length = 8)
    private String level;

    @Column(nullable = false, length = 500)
    private String body;

    @Column(nullable = false, length = 8)
    private String audience = AUDIENCE_TEACHER;

    @Column(name = "read_at")
    private LocalDateTime readAt;

    @Column(name = "created_at", nullable = false)
    private LocalDateTime createdAt;

    protected ChatMessage() {}

    public ChatMessage(Integer roomId, Integer computerId, Integer sessionId, String direction, String body, LocalDateTime createdAt) {
        this.roomId = roomId;
        this.computerId = computerId;
        this.sessionId = sessionId;
        this.direction = direction;
        this.body = body;
        this.createdAt = createdAt;
    }

    @PrePersist
    void prePersist() {
        if (createdAt == null) createdAt = LocalDateTime.now().truncatedTo(ChronoUnit.MICROS);
    }

    public Long getId() { return id; }
    public Integer getRoomId() { return roomId; }
    public Integer getComputerId() { return computerId; }
    public Integer getSessionId() { return sessionId; }
    public String getDirection() { return direction; }
    public String getMessageId() { return messageId; }
    public void setMessageId(String messageId) { this.messageId = messageId; }
    public String getReplyTo() { return replyTo; }
    public void setReplyTo(String replyTo) { this.replyTo = replyTo; }
    public Integer getSenderUserId() { return senderUserId; }
    public void setSenderUserId(Integer senderUserId) { this.senderUserId = senderUserId; }
    public String getSenderName() { return senderName; }
    public void setSenderName(String senderName) { this.senderName = senderName; }
    public String getStudentCode() { return studentCode; }
    public void setStudentCode(String studentCode) { this.studentCode = studentCode; }
    public String getStudentName() { return studentName; }
    public void setStudentName(String studentName) { this.studentName = studentName; }
    public String getAudience() { return audience; }
    public void setAudience(String audience) { this.audience = AUDIENCE_ADMIN.equals(audience) ? AUDIENCE_ADMIN : AUDIENCE_TEACHER; }
    public boolean isAdminAudience() { return AUDIENCE_ADMIN.equals(audience); }
    public String getLevel() { return level; }
    public void setLevel(String level) { this.level = level; }
    public String getBody() { return body; }
    public LocalDateTime getReadAt() { return readAt; }
    public void setReadAt(LocalDateTime readAt) { this.readAt = readAt; }
    public LocalDateTime getCreatedAt() { return createdAt; }
}
