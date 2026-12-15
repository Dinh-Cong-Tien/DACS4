package vn.edu.vku.labmaster.dto;

import java.time.LocalDateTime;

/** v1.11 – Tin nhắn 2 chiều & Giơ tay (docs/03 Mục 16). */
public final class MessageDtos {
    private MessageDtos() {}

    /** 16.1 – 1 dòng bảng messages. v1.22 {@code audience}: TEACHER (hội thoại với giảng viên) / ADMIN (với quản trị viên). */
    public record MessageDto(Long id, Integer roomId, Integer computerId, String computerName, Integer sessionId,
                             String direction, String messageId, String replyTo, String senderName, String studentCode,
                             String studentName, String level, String body, LocalDateTime readAt, LocalDateTime createdAt,
                             String audience) {}

    /** 16.2 – {"computerId":12} hoặc {} = cả phòng. */
    public record MarkReadRequest(Integer computerId) {}

    public record MarkReadResult(int updated) {}

    /** 16.3 – trả lời 1 máy. */
    public record SendMessageRequest(String body, String level, String replyTo) {}

    public record SendMessageResult(String messageId) {}

    /** 16.4 – hàng chờ giơ tay; position 1 = được hỗ trợ đầu tiên. */
    public record HandDto(Integer computerId, String computerName, String studentCode, String studentName, String note,
                          LocalDateTime raisedAt, int position) {}

    /** 16.5 – thống kê trong báo cáo buổi. */
    public record Communication(long teacherMessages, long studentMessages, long handRaises, long avgHandWaitSeconds) {}
}
