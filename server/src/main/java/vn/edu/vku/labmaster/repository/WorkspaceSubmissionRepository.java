package vn.edu.vku.labmaster.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import vn.edu.vku.labmaster.entity.WorkspaceSubmission;

import java.util.Collection;
import java.util.List;
import java.util.Optional;

/** v1.10 – trạng thái từng máy của bài tập. Ghi trong lock của phòng (WorkspaceService) → không đua unique key. */
public interface WorkspaceSubmissionRepository extends JpaRepository<WorkspaceSubmission, Integer> {

    List<WorkspaceSubmission> findByWorkspaceId(Integer workspaceId);

    List<WorkspaceSubmission> findByWorkspaceIdIn(Collection<Integer> workspaceIds);

    Optional<WorkspaceSubmission> findByWorkspaceIdAndComputerId(Integer workspaceId, Integer computerId);
}
