package vn.edu.vku.labmaster.repository;

import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import vn.edu.vku.labmaster.entity.AuditLog;

import java.time.LocalDateTime;
import java.util.Collection;
import java.util.List;

public interface AuditLogRepository extends JpaRepository<AuditLog, Long> {

    List<AuditLog> findAllByOrderByCreatedAtDescIdDesc(Pageable pageable);

    /** v1.21: lần đăng nhập gần nhất của từng tài khoản → [userId, max(createdAt)]. */
    @Query("select a.userId, max(a.createdAt) from AuditLog a where a.action = 'LOGIN' and a.userId is not null group by a.userId")
    List<Object[]> lastLoginByUser();

    /** Lịch sử lệnh (v1.3): lọc theo danh sách action, người thực hiện (null = mọi người), máy (null = mọi máy). */
    @Query("select a from AuditLog a where a.action in :actions "
            + "and (:userId is null or a.userId = :userId) "
            + "and (:computerId is null or a.targetComputerId = :computerId) "
            + "order by a.createdAt desc, a.id desc")
    List<AuditLog> findCommands(@Param("actions") Collection<String> actions, @Param("userId") Integer userId,
                                @Param("computerId") Integer computerId, Pageable pageable);

    /**
     * v1.6 báo cáo buổi học: thao tác trong khoảng [from, to] nhắm tới máy thuộc {@code computerIds} HOẶC thao tác cấp
     * phòng có {@code roomId=<id>} trong details (BROADCAST_*, APP_POLICY, SESSION_*, UPDATE_LAYOUT…). {@code roomPattern}
     * là regex POSIX khớp đúng id (không khớp roomId=12 khi tìm roomId=1).
     */
    @Query(value = "select * from audit_logs a where a.created_at >= :from and a.created_at <= :to "
            + "and a.action not in ('LOGIN','ROOM_ACCESS_DENIED','CHANGE_PASSWORD') "
            + "and (a.target_computer_id in (:computerIds) or (a.target_computer_id is null and a.details ~ :roomPattern)) "
            + "order by a.created_at asc, a.id asc limit :lim", nativeQuery = true)
    List<AuditLog> findRoomActivity(@Param("computerIds") Collection<Integer> computerIds, @Param("roomPattern") String roomPattern,
                                    @Param("from") LocalDateTime from, @Param("to") LocalDateTime to, @Param("lim") int limit);
}
