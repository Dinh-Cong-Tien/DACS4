package vn.edu.vku.labmaster.repository;

import java.time.LocalDateTime;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.transaction.annotation.Transactional;
import vn.edu.vku.labmaster.entity.Exam;
import vn.edu.vku.labmaster.entity.ExamStatus;

import java.util.Collection;
import java.util.List;
import java.util.Optional;

public interface ExamRepository extends JpaRepository<Exam, Integer> {

    Optional<Exam> findFirstByRoomIdAndStatusIn(Integer roomId, Collection<ExamStatus> statuses);

    List<Exam> findByStatusIn(Collection<ExamStatus> statuses);

    List<Exam> findByRoomIdOrderByCreatedAtDesc(Integer roomId);

    List<Exam> findByRoomIdAndStatusInOrderByCreatedAtDesc(Integer roomId, Collection<ExamStatus> statuses);

    List<Exam> findAllByOrderByCreatedAtDesc();

    List<Exam> findByStatusInOrderByCreatedAtDesc(Collection<ExamStatus> statuses);

    // Chuyển trạng thái NGUYÊN TỬ (docs/03 Mục 4.4, 4.5): số dòng = 0 nghĩa là trạng thái hiện tại không hợp lệ.
    // Mỗi phương thức là 1 transaction riêng và commit ngay khi trả về → gửi TCP sau đó là ngoài transaction.

    @Transactional
    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query(value = "UPDATE exams SET status = 'ACTIVE', started_at = :at WHERE id = :id AND status = 'DRAFT'", nativeQuery = true)
    int activateAt(@Param("id") Integer id, @Param("at") java.time.LocalDateTime at);

    /** v1.22: giờ bắt đầu lấy theo đồng hồ của Server (không dùng now() của CSDL – CSDL Neon chạy giờ UTC,
     *  Server hiểu started_at là giờ địa phương → hạn nộp lệch 7 tiếng → ca thi tự thu bài ngay khi bắt đầu). */
    default int activate(Integer id) { return activateAt(id, java.time.LocalDateTime.now()); }

    @Transactional
    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query(value = "UPDATE exams SET status = 'ENDING' WHERE id = :id AND status = 'ACTIVE'", nativeQuery = true)
    int markEnding(@Param("id") Integer id);

    @Transactional
    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query(value = "UPDATE exams SET status = 'FINISHED', ended_at = :at WHERE id = :id AND status = 'ENDING'", nativeQuery = true)
    int markFinishedAt(@Param("id") Integer id, @Param("at") java.time.LocalDateTime at);

    default int markFinished(Integer id) { return markFinishedAt(id, java.time.LocalDateTime.now()); }

    /** v1.13: ca thi của các phòng bắt đầu trong [from, to] (lọc tiếp theo từng buổi trong bộ nhớ). */
    @Query("select e from Exam e where e.roomId in :rooms and e.startedAt >= :from and e.startedAt <= :to "
            + "order by e.startedAt asc, e.id asc")
    List<Exam> findStartedInRooms(@Param("rooms") Collection<Integer> rooms, @Param("from") LocalDateTime from,
                                  @Param("to") LocalDateTime to);
}
