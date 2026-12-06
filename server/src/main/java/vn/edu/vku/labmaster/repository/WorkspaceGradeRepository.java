package vn.edu.vku.labmaster.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import vn.edu.vku.labmaster.entity.GradeStatus;
import vn.edu.vku.labmaster.entity.WorkspaceGrade;

import java.util.Collection;
import java.util.List;
import java.util.Optional;

/** v1.16 – kết quả chấm theo (bài tập, máy). */
public interface WorkspaceGradeRepository extends JpaRepository<WorkspaceGrade, WorkspaceGrade.Key> {

    List<WorkspaceGrade> findByWorkspaceId(Integer workspaceId);

    Optional<WorkspaceGrade> findByWorkspaceIdAndComputerId(Integer workspaceId, Integer computerId);

    /** Khởi động lại Server: bài đang chờ / đang chấm dở → xếp hàng lại. */
    List<WorkspaceGrade> findByStatusIn(Collection<GradeStatus> statuses);
}
