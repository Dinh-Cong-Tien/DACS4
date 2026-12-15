package vn.edu.vku.labmaster.repository;

import java.util.Collection;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import vn.edu.vku.labmaster.entity.ChatMessage;

import java.util.List;

/** v1.11 – tin nhắn 2 chiều (bảng messages). */
public interface ChatMessageRepository extends JpaRepository<ChatMessage, Long> {

    /** 16.1: tin của phòng thuộc hội thoại {@code audience} (v1.22), MỚI → cũ (service đảo lại), lọc tùy chọn máy / buổi / trước mốc id. */
    @Query("select m from ChatMessage m where m.roomId = :roomId and m.audience = :audience "
            + "and (:computerId is null or m.computerId = :computerId) "
            + "and (:sessionId is null or m.sessionId = :sessionId) "
            + "and (:before is null or m.id < :before) "
            + "order by m.id desc")
    List<ChatMessage> findPage(@Param("roomId") Integer roomId, @Param("computerId") Integer computerId,
                               @Param("sessionId") Integer sessionId, @Param("before") Long before,
                               @Param("audience") String audience, Pageable pageable);

    /** MESSAGE_ACK: các dòng TEACHER chưa "Đã hiểu" của (máy, messageId). */
    List<ChatMessage> findByComputerIdAndMessageIdAndDirectionAndReadAtIsNull(Integer computerId, String messageId, String direction);

    /** 16.2: tin chưa đọc của cả phòng theo chiều, trong hội thoại {@code audience} (v1.22). */
    List<ChatMessage> findByRoomIdAndDirectionAndAudienceAndReadAtIsNull(Integer roomId, String direction, String audience);

    /** 16.2: tin chưa đọc của 1 máy trong phòng theo chiều, trong hội thoại {@code audience} (v1.22). */
    List<ChatMessage> findByRoomIdAndComputerIdAndDirectionAndAudienceAndReadAtIsNull(Integer roomId, Integer computerId,
                                                                                    String direction, String audience);

    /** 16.5: tin TEACHER của buổi đếm theo message_id (không theo số máy). v1.22: chỉ hội thoại với giảng viên. */
    @Query("select count(distinct m.messageId) from ChatMessage m where m.sessionId = :sessionId and m.direction = 'TEACHER' "
            + "and m.audience = 'TEACHER'")
    long countTeacherMessages(@Param("sessionId") Integer sessionId);

    /** 16.5 – v1.22: chỉ hội thoại với giảng viên (tin nhắn quản trị viên không thuộc báo cáo buổi học). */
    @Query("select count(m) from ChatMessage m where m.sessionId = :sessionId and m.direction = :direction and m.audience = 'TEACHER'")
    long countBySessionIdAndDirection(@Param("sessionId") Integer sessionId, @Param("direction") String direction);

    /** v1.13: [sessionId, số tin của người dùng (STUDENT)]. v1.22: chỉ hội thoại với giảng viên. */
    @Query("select m.sessionId, count(m) from ChatMessage m where m.sessionId in :ids and m.direction = 'STUDENT' and m.audience = 'TEACHER' "
            + "group by m.sessionId")
    List<Object[]> countStudentMessagesBySessions(@Param("ids") Collection<Integer> sessionIds);
}
