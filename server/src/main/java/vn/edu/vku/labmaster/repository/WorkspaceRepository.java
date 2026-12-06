package vn.edu.vku.labmaster.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.transaction.annotation.Transactional;
import vn.edu.vku.labmaster.entity.Workspace;
import vn.edu.vku.labmaster.entity.WorkspaceStatus;

import java.time.LocalDateTime;
import java.util.Collection;
import java.util.List;
import java.util.Optional;

/** v1.10 – bài tập thực hành. */
public interface WorkspaceRepository extends JpaRepository<Workspace, Integer> {

    /** Bài RUNNING/COLLECTING của phòng – nhờ uq_workspace_active_room tối đa 1 dòng. */
    Optional<Workspace> findFirstByRoomIdAndStatusIn(Integer roomId, Collection<WorkspaceStatus> statuses);

    List<Workspace> findByRoomIdOrderByCreatedAtDescIdDesc(Integer roomId);

    List<Workspace> findAllByOrderByCreatedAtDescIdDesc();

    // Chuyển trạng thái NGUYÊN TỬ (như ExamRepository): mỗi phương thức là 1 transaction riêng, commit ngay khi trả về
    // → gửi TCP sau đó là ngoài transaction. Số dòng = 0 nghĩa là trạng thái hiện tại không hợp lệ.

    @Transactional
    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("update Workspace w set w.status = vn.edu.vku.labmaster.entity.WorkspaceStatus.RUNNING, w.startedAt = :now, "
            + "w.deadlineAt = :deadline where w.id = :id and w.status = vn.edu.vku.labmaster.entity.WorkspaceStatus.DRAFT")
    int markRunning(@Param("id") Integer id, @Param("now") LocalDateTime now, @Param("deadline") LocalDateTime deadline);

    @Transactional
    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("update Workspace w set w.deadlineAt = :deadline, w.durationMinutes = :duration where w.id = :id and w.status in "
            + "(vn.edu.vku.labmaster.entity.WorkspaceStatus.RUNNING, vn.edu.vku.labmaster.entity.WorkspaceStatus.COLLECTING)")
    int extend(@Param("id") Integer id, @Param("deadline") LocalDateTime deadline, @Param("duration") Integer duration);

    @Transactional
    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("update Workspace w set w.status = vn.edu.vku.labmaster.entity.WorkspaceStatus.COLLECTING, w.collectRequestedAt = :now "
            + "where w.id = :id and w.status in "
            + "(vn.edu.vku.labmaster.entity.WorkspaceStatus.RUNNING, vn.edu.vku.labmaster.entity.WorkspaceStatus.COLLECTING)")
    int markCollecting(@Param("id") Integer id, @Param("now") LocalDateTime now);

    @Transactional
    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("update Workspace w set w.status = vn.edu.vku.labmaster.entity.WorkspaceStatus.CLOSED, w.closedAt = :now "
            + "where w.id = :id and w.status in "
            + "(vn.edu.vku.labmaster.entity.WorkspaceStatus.RUNNING, vn.edu.vku.labmaster.entity.WorkspaceStatus.COLLECTING)")
    int markClosed(@Param("id") Integer id, @Param("now") LocalDateTime now);

    /** v1.13: bài tập của các phòng bắt đầu trong [from, to]. */
    @Query("select w from Workspace w where w.roomId in :rooms and w.startedAt >= :from and w.startedAt <= :to "
            + "order by w.startedAt asc, w.id asc")
    List<Workspace> findStartedInRooms(@Param("rooms") Collection<Integer> rooms, @Param("from") LocalDateTime from,
                                       @Param("to") LocalDateTime to);

    /** v1.16: đặt / xóa cấu hình chấm (chỉ cột này – không ghi đè trạng thái do lệnh khác cập nhật song song). */
    @Transactional
    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query(value = "UPDATE workspaces SET grading_config = CAST(:cfg AS jsonb) WHERE id = :id", nativeQuery = true)
    int setGradingConfig(@Param("id") Integer id, @Param("cfg") String cfgJson);
}
