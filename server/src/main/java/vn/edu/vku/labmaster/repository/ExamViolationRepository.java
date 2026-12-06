package vn.edu.vku.labmaster.repository;

import java.util.Collection;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import vn.edu.vku.labmaster.entity.ExamViolation;

import java.time.LocalDateTime;
import java.util.List;

public interface ExamViolationRepository extends JpaRepository<ExamViolation, Long> {

    List<ExamViolation> findByExamIdOrderByDetectedAtDesc(Integer examId);

    /** v1.15: vi phạm của 1 máy trong ca (cũ → mới) – tính điểm rủi ro / dòng thời gian. */
    List<ExamViolation> findByExamIdAndComputerIdOrderByDetectedAtAscIdAsc(Integer examId, Integer computerId);

    /** v1.15: nối ảnh bằng chứng với vi phạm cùng eventId. */
    java.util.Optional<ExamViolation> findFirstByExamIdAndComputerIdAndEventIdOrderByIdDesc(Integer examId, Integer computerId,
                                                                                           String eventId);

    /** v1.8.9: lần vi phạm gần nhất của máy trong ca (vd. AGENT_DISCONNECTED để tính thời gian rời bài). */
    java.util.Optional<ExamViolation> findFirstByExamIdAndComputerIdAndViolationTypeOrderByDetectedAtDesc(
            Integer examId, Integer computerId, vn.edu.vku.labmaster.entity.ViolationType type);

    /** v1.6 báo cáo buổi học: vi phạm của các ca thi thuộc phòng, trong khoảng [from, to]. */
    @Query("select v from ExamViolation v where v.examId in (select e.id from Exam e where e.roomId = :roomId) "
            + "and v.detectedAt >= :from and v.detectedAt <= :to order by v.detectedAt asc, v.id asc")
    List<ExamViolation> findInRoomBetween(@Param("roomId") Integer roomId, @Param("from") LocalDateTime from,
                                          @Param("to") LocalDateTime to, Pageable pageable);

    /** v1.13: [roomId của ca thi, detectedAt] trong [from, to] – chia theo buổi trong bộ nhớ. */
    @Query("select e.roomId, v.detectedAt from ExamViolation v, Exam e where e.id = v.examId and e.roomId in :rooms "
            + "and v.detectedAt >= :from and v.detectedAt <= :to")
    List<Object[]> timesInRooms(@Param("rooms") Collection<Integer> rooms, @Param("from") LocalDateTime from,
                                @Param("to") LocalDateTime to);
}
