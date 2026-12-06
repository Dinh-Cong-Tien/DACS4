package vn.edu.vku.labmaster.repository;

import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.transaction.annotation.Transactional;
import vn.edu.vku.labmaster.entity.ClassSession;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

public interface ClassSessionRepository extends JpaRepository<ClassSession, Integer> {

    /** Buổi đang mở của phòng – nhờ uq_class_sessions_active tối đa 1 dòng. */
    Optional<ClassSession> findFirstByRoomIdAndEndedAtIsNull(Integer roomId);

    List<ClassSession> findByEndedAtIsNull();

    List<ClassSession> findByRoomIdOrderByStartedAtDescIdDesc(Integer roomId, Pageable pageable);

    /** Kết thúc có điều kiện (2 người bấm cùng lúc → chỉ 1 người thành công). @return 1 nếu đã kết thúc. */
    @Transactional
    @Modifying(clearAutomatically = true)
    @Query("update ClassSession s set s.endedAt = :at, s.endedBy = :userId where s.id = :id and s.endedAt is null")
    int markEnded(@Param("id") Integer id, @Param("userId") Integer userId, @Param("at") LocalDateTime at);

    /** v1.8: mã phòng đang được buổi (đang mở) nào dùng chưa – unique index phần room_code IS NOT NULL. */
    boolean existsByRoomCode(String roomCode);

    /** v1.8: buổi kết thúc → mã phòng hết hạn. */
    @Transactional
    @Modifying(clearAutomatically = true)
    @Query("update ClassSession s set s.roomCode = null where s.id = :id")
    int clearRoomCode(@Param("id") Integer id);

    /** v1.13: các buổi gần nhất của lớp (mới → cũ). */
    List<ClassSession> findByClassIdOrderByStartedAtDescIdDesc(Integer classId, Pageable pageable);
}
