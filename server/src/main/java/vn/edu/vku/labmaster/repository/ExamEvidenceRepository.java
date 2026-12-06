package vn.edu.vku.labmaster.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import vn.edu.vku.labmaster.entity.ExamEvidence;

import java.util.List;
import java.util.Optional;

/** v1.15 – ảnh bằng chứng (docs/03 Mục 19). */
public interface ExamEvidenceRepository extends JpaRepository<ExamEvidence, Long> {

    List<ExamEvidence> findByExamIdOrderByIdAsc(Integer examId);

    List<ExamEvidence> findByExamIdAndComputerIdOrderByIdAsc(Integer examId, Integer computerId);

    long countByExamIdAndComputerId(Integer examId, Integer computerId);

    Optional<ExamEvidence> findByIdAndExamId(Long id, Integer examId);
}
