package vn.edu.vku.labmaster.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import vn.edu.vku.labmaster.entity.WorkspaceSimilarity;

import java.util.List;
import java.util.Optional;

/** v1.16 – cặp bài giống nhau theo bài tập (computerA < computerB). */
public interface WorkspaceSimilarityRepository extends JpaRepository<WorkspaceSimilarity, WorkspaceSimilarity.Key> {

    List<WorkspaceSimilarity> findByWorkspaceId(Integer workspaceId);

    Optional<WorkspaceSimilarity> findByWorkspaceIdAndComputerAAndComputerB(Integer workspaceId, Integer computerA,
                                                                            Integer computerB);
}
