package vn.edu.vku.labmaster.repository;

import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.transaction.annotation.Transactional;
import vn.edu.vku.labmaster.entity.AppUsage;

import java.time.LocalDateTime;
import java.util.List;

/** v1.12 – thời gian dùng ứng dụng (docs/02 bảng 27). */
public interface AppUsageRepository extends JpaRepository<AppUsage, Long> {

    /** Các đoạn GIAO với [from, to) – cũ → mới. */
    @Query("select a from AppUsage a where a.computerId = :cid and a.startedAt < :to and a.endedAt > :from "
            + "order by a.startedAt asc, a.id asc")
    List<AppUsage> findOverlapping(@Param("cid") Integer computerId, @Param("from") LocalDateTime from,
                                   @Param("to") LocalDateTime to, Pageable pageable);

    /** Retention 30 ngày (MetricRetentionJob) – theo ended_at. */
    @Transactional
    @Modifying
    @Query("delete from AppUsage a where a.endedAt < :before")
    int deleteOlderThan(@Param("before") LocalDateTime before);

    /** v1.13 (18.5): đoạn dùng ứng dụng của buổi – gắn session_id, hoặc của phòng giao với [from, to]. */
    @Query("select a from AppUsage a where (a.sessionId = :sid or a.roomId = :roomId) and a.startedAt < :to "
            + "and a.endedAt > :from")
    List<AppUsage> findForSession(@Param("sid") Integer sessionId, @Param("roomId") Integer roomId,
                                  @Param("from") LocalDateTime from, @Param("to") LocalDateTime to);
}
