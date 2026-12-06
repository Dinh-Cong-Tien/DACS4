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

    /** 16.1: tin của phòng, MỚI → cũ (service đảo lại), lọc tùy chọn máy / buổi / trước mốc id. */
    @Query("select m from ChatMessage m where m.roomId = :roomId "
            + "and (:computerId is null or m.computerId = :computerId) "
            + "and (:sessionId is null or m.sessionId = :sessionId) "
            + "and (:before is null or m.id < :before) "
            + "order by m.id desc")
    List<ChatMessage> findPage(@Param("roomId") Integer roomId, @Param("computerId") Integer computerId,
                               @Param("sessionId") Integer sessionId, @Param("before") Long before, Pageable pageable);

    /** MESSAGE_ACK: các dòng TEACHER chưa "Đã hiểu" của (máy, messageId). */
    List<ChatMessage> findByComputerIdAndMessageIdAndDirectionAndReadAtIsNull(Integer computerId, String messageId, String direction);

    /** 16.2: tin chưa đọc của cả phòng theo chiều. */
    List<ChatMessage> findByRoomIdAndDirectionAndReadAtIsNull(Integer roomId, String direction);

    /** 16.2: tin chưa đọc của 1 máy trong phòng theo chiều. */
    List<ChatMessage> findByRoomIdAndComputerIdAndDirectionAndReadAtIsNull(Integer roomId, Integer computerId, String direction);

    /** 16.5: tin TEACHER của buổi đếm theo message_id (không theo số máy). */
    @Query("select count(distinct m.messageId) from ChatMessage m where m.sessionId = :sessionId and m.direction = 'TEACHER'")
    long countTeacherMessages(@Param("sessionId") Integer sessionId);

    long countBySessionIdAndDirection(Integer sessionId, String direction);

    /** v1.13: [sessionId, số tin của người dùng (STUDENT)]. */
    @Query("select m.sessionId, count(m) from ChatMessage m where m.sessionId in :ids and m.direction = 'STUDENT' "
            + "group by m.sessionId")
    List<Object[]> countStudentMessagesBySessions(@Param("ids") Collection<Integer> sessionIds);
}
