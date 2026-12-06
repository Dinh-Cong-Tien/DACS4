package vn.edu.vku.labmaster.repository;

import java.util.Collection;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.transaction.annotation.Transactional;
import vn.edu.vku.labmaster.entity.AppBlockEvent;

import java.time.LocalDateTime;
import java.util.List;

public interface AppBlockEventRepository extends JpaRepository<AppBlockEvent, Long> {

    List<AppBlockEvent> findByRoomIdOrderByCreatedAtDescIdDesc(Integer roomId, Pageable pageable);

    @Query("select e from AppBlockEvent e where e.roomId = :roomId and e.createdAt >= :from and e.createdAt <= :to "
            + "order by e.createdAt asc, e.id asc")
    List<AppBlockEvent> findInRoomBetween(@Param("roomId") Integer roomId, @Param("from") LocalDateTime from,
                                          @Param("to") LocalDateTime to, Pageable pageable);

    /** Retention 30 ngày (MetricRetentionJob). */
    @Transactional
    @Modifying
    @Query("delete from AppBlockEvent e where e.createdAt < :before")
    int deleteOlderThan(@Param("before") LocalDateTime before);

    /** v1.13: [roomId, createdAt] của các phòng trong [from, to] – chia theo buổi trong bộ nhớ. */
    @Query("select e.roomId, e.createdAt from AppBlockEvent e where e.roomId in :rooms and e.createdAt >= :from "
            + "and e.createdAt <= :to")
    List<Object[]> timesInRooms(@Param("rooms") Collection<Integer> rooms, @Param("from") LocalDateTime from,
                                @Param("to") LocalDateTime to);
}
