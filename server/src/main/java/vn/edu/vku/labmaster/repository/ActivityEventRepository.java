package vn.edu.vku.labmaster.repository;

import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.transaction.annotation.Transactional;
import vn.edu.vku.labmaster.entity.ActivityEvent;
import vn.edu.vku.labmaster.entity.ActivityType;

import java.time.LocalDateTime;
import java.util.Collection;
import java.util.List;

/** v1.12 – dòng thời gian từng máy (docs/03 Mục 17). */
public interface ActivityEventRepository extends JpaRepository<ActivityEvent, Long> {

    /** Sự kiện của máy trong [from, to], MỚI nhất trước (service đảo lại cũ → mới sau khi cắt 2 000 dòng). */
    @Query("select e from ActivityEvent e where e.computerId = :cid and e.occurredAt >= :from and e.occurredAt <= :to "
            + "order by e.occurredAt desc, e.id desc")
    List<ActivityEvent> findInWindowDesc(@Param("cid") Integer computerId, @Param("from") LocalDateTime from,
                                         @Param("to") LocalDateTime to, Pageable pageable);

    /** Các mốc (ONLINE/OFFLINE, IDLE_*) trong khoảng – cũ → mới, dùng tính tổng thời gian. */
    @Query("select e from ActivityEvent e where e.computerId = :cid and e.type in :types and e.occurredAt >= :from "
            + "and e.occurredAt <= :to order by e.occurredAt asc, e.id asc")
    List<ActivityEvent> findMarks(@Param("cid") Integer computerId, @Param("types") Collection<ActivityType> types,
                                  @Param("from") LocalDateTime from, @Param("to") LocalDateTime to);

    /** Mốc gần nhất TRƯỚC khoảng (trạng thái lúc bắt đầu khoảng). */
    @Query("select e from ActivityEvent e where e.computerId = :cid and e.type in :types and e.occurredAt < :before "
            + "order by e.occurredAt desc, e.id desc")
    List<ActivityEvent> findLastBefore(@Param("cid") Integer computerId, @Param("types") Collection<ActivityType> types,
                                       @Param("before") LocalDateTime before, Pageable pageable);

    @Query("select count(e) from ActivityEvent e where e.computerId = :cid and e.type = :type and e.occurredAt >= :from "
            + "and e.occurredAt <= :to")
    long countInWindow(@Param("cid") Integer computerId, @Param("type") ActivityType type,
                       @Param("from") LocalDateTime from, @Param("to") LocalDateTime to);

    /** USB_IN / USB_OUT của phòng, mới nhất trước (docs/03 17.3). */
    @Query("select e from ActivityEvent e where e.roomId = :roomId and e.type in :types "
            + "order by e.occurredAt desc, e.id desc")
    List<ActivityEvent> findRoomEvents(@Param("roomId") Integer roomId, @Param("types") Collection<ActivityType> types,
                                       Pageable pageable);

    /** Retention 30 ngày (MetricRetentionJob). */
    @Transactional
    @Modifying
    @Query("delete from ActivityEvent e where e.occurredAt < :before")
    int deleteOlderThan(@Param("before") LocalDateTime before);

    /** v1.13: [sessionId, số sự kiện USB mức cảnh báo (WARN/CRIT)]. */
    @Query("select e.sessionId, count(e) from ActivityEvent e where e.sessionId in :ids "
            + "and e.type in (vn.edu.vku.labmaster.entity.ActivityType.USB_IN, vn.edu.vku.labmaster.entity.ActivityType.USB_OUT) "
            + "and e.severity <> vn.edu.vku.labmaster.entity.ActivitySeverity.INFO group by e.sessionId")
    List<Object[]> countUsbWarningsBySessions(@Param("ids") Collection<Integer> sessionIds);
}
