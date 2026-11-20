package vn.edu.vku.labmaster.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import vn.edu.vku.labmaster.entity.ExamSubmission;

import java.util.List;

public interface ExamSubmissionRepository extends JpaRepository<ExamSubmission, Long> {

    boolean existsByExamIdAndComputerId(Integer examId, Integer computerId);

    long countByExamId(Integer examId);

    List<ExamSubmission> findByExamIdOrderBySubmittedAtAsc(Integer examId);
}
