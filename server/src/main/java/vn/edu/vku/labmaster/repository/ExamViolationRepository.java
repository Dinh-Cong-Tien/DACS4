package vn.edu.vku.labmaster.repository;

import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import vn.edu.vku.labmaster.entity.ExamViolation;

import java.time.LocalDateTime;
import java.util.List;

public interface ExamViolationRepository extends JpaRepository<ExamViolation, Long> {

    List<ExamViolation> findByExamIdOrderByDetectedAtDesc(Integer examId);

    /** v1.6 báo cáo buổi học: vi phạm của các ca thi thuộc phòng, trong khoảng [from, to]. */
    @Query("select v from ExamViolation v where v.examId in (select e.id from Exam e where e.roomId = :roomId) "
            + "and v.detectedAt >= :from and v.detectedAt <= :to order by v.detectedAt asc, v.id asc")
    List<ExamViolation> findInRoomBetween(@Param("roomId") Integer roomId, @Param("from") LocalDateTime from,
                                          @Param("to") LocalDateTime to, Pageable pageable);
}
