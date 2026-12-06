package vn.edu.vku.labmaster.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import vn.edu.vku.labmaster.entity.ExamIntegrityReview;

import java.util.List;
import java.util.Optional;

/** v1.15 – kết luận gian lận theo (ca thi, máy). */
public interface ExamIntegrityReviewRepository extends JpaRepository<ExamIntegrityReview, ExamIntegrityReview.Key> {

    List<ExamIntegrityReview> findByExamId(Integer examId);

    Optional<ExamIntegrityReview> findByExamIdAndComputerId(Integer examId, Integer computerId);
}
