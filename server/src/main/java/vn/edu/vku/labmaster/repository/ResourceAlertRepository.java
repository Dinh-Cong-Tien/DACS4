package vn.edu.vku.labmaster.repository;

import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.transaction.annotation.Transactional;
import vn.edu.vku.labmaster.entity.AlertMetric;
import vn.edu.vku.labmaster.entity.AlertStatus;
import vn.edu.vku.labmaster.entity.ResourceAlert;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.Collection;
import java.util.List;
import java.util.Optional;

public interface ResourceAlertRepository extends JpaRepository<ResourceAlert, Long> {

    List<ResourceAlert> findAllByOrderByStartedAtDescIdDesc(Pageable pageable);

    List<ResourceAlert> findByComputerIdOrderByStartedAtDescIdDesc(Integer computerId, Pageable pageable);

    // Các truy vấn OPEN dùng HẰNG 'OPEN' (enum literal → SQL literal), KHÔNG dùng tham số: điều kiện của partial index
    // idx_alerts_open / uq_alert_open (WHERE status = 'OPEN') chỉ khớp được khi giá trị là hằng, kể cả với generic plan
    // của prepared statement → GET /alerts?status=OPEN (Admin App gọi mỗi lần đăng nhập) luôn là index scan nhỏ.

    @Query("select a from ResourceAlert a where a.status = vn.edu.vku.labmaster.entity.AlertStatus.OPEN "
            + "order by a.startedAt desc, a.id desc")
    List<ResourceAlert> findOpenNewestFirst(Pageable pageable);

    @Query("select a from ResourceAlert a where a.status = vn.edu.vku.labmaster.entity.AlertStatus.OPEN "
            + "and a.computerId = :computerId order by a.startedAt desc, a.id desc")
    List<ResourceAlert> findOpenByComputerNewestFirst(@Param("computerId") Integer computerId, Pageable pageable);

    /** v1.5: lọc theo phòng HIỆN TẠI của máy (giáo viên chỉ thấy cảnh báo phòng được phân công). */
    @Query("select a from ResourceAlert a where a.status = vn.edu.vku.labmaster.entity.AlertStatus.OPEN "
            + "and a.computerId in (select c.id from Computer c where c.roomId in :roomIds) order by a.startedAt desc, a.id desc")
    List<ResourceAlert> findOpenInRoomsNewestFirst(@Param("roomIds") Collection<Integer> roomIds, Pageable pageable);

    @Query("select a from ResourceAlert a where a.computerId in (select c.id from Computer c where c.roomId in :roomIds) "
            + "order by a.startedAt desc, a.id desc")
    List<ResourceAlert> findInRoomsNewestFirst(@Param("roomIds") Collection<Integer> roomIds, Pageable pageable);

    /** Cảnh báo OPEN duy nhất của (máy, chỉ số) – nhờ uq_alert_open tối đa 1 dòng. */
    @Query("select a from ResourceAlert a where a.status = vn.edu.vku.labmaster.entity.AlertStatus.OPEN "
            + "and a.computerId = :computerId and a.metric = :metric")
    Optional<ResourceAlert> findOpen(@Param("computerId") Integer computerId, @Param("metric") AlertMetric metric);

    List<ResourceAlert> findByStatusAndMetric(AlertStatus status, AlertMetric metric);

    // Cập nhật có điều kiện (UPDATE ... WHERE) → "đóng cảnh báo" và "xác nhận" chạy song song không ghi đè nhau.

    /** OPEN → RESOLVED, lưu đỉnh cao nhất. @return 1 nếu đóng được, 0 nếu đã RESOLVED trước đó. */
    @Transactional
    @Modifying(clearAutomatically = true)
    @Query("update ResourceAlert a set a.status = vn.edu.vku.labmaster.entity.AlertStatus.RESOLVED, a.resolvedAt = :now, "
            + "a.peakPercent = case when a.peakPercent > :peak then a.peakPercent else :peak end "
            + "where a.id = :id and a.status = vn.edu.vku.labmaster.entity.AlertStatus.OPEN")
    int resolve(@Param("id") Long id, @Param("peak") BigDecimal peak, @Param("now") LocalDateTime now);

    /** Khởi động Server: mọi cảnh báo OPEN (trạng thái bộ nhớ đã mất) → RESOLVED. */
    @Transactional
    @Modifying(clearAutomatically = true)
    @Query("update ResourceAlert a set a.status = vn.edu.vku.labmaster.entity.AlertStatus.RESOLVED, a.resolvedAt = :now "
            + "where a.status = vn.edu.vku.labmaster.entity.AlertStatus.OPEN")
    int resolveAllOpen(@Param("now") LocalDateTime now);

    /** Xác nhận lần đầu (đã xác nhận rồi → 0 dòng, giữ người xác nhận cũ). */
    @Transactional
    @Modifying(clearAutomatically = true)
    @Query("update ResourceAlert a set a.acknowledgedBy = :userId, a.acknowledgedAt = :now "
            + "where a.id = :id and a.acknowledgedAt is null")
    int acknowledge(@Param("id") Long id, @Param("userId") Integer userId, @Param("now") LocalDateTime now);

    /** Retention: xóa cảnh báo đã RESOLVED cũ hơn mốc. */
    @Transactional
    @Modifying
    @Query("delete from ResourceAlert a where a.status = vn.edu.vku.labmaster.entity.AlertStatus.RESOLVED "
            + "and a.resolvedAt < :before")
    int deleteResolvedOlderThan(@Param("before") LocalDateTime before);

    /** v1.6 báo cáo buổi học: cảnh báo bắt đầu trong khoảng [from, to] của các máy. */
    @Query("select a from ResourceAlert a where a.computerId in :ids and a.startedAt >= :from and a.startedAt <= :to "
            + "order by a.startedAt asc, a.id asc")
    List<ResourceAlert> findForComputersBetween(@Param("ids") Collection<Integer> ids, @Param("from") LocalDateTime from,
                                                @Param("to") LocalDateTime to, Pageable pageable);
}
