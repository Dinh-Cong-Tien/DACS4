package vn.edu.vku.labmaster.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import vn.edu.vku.labmaster.entity.ExamVariantAssignment;

import java.util.List;
import java.util.Optional;

/** v1.17 – mã đề theo máy (chế độ MÃ ĐỀ). */
public interface ExamVariantAssignmentRepository extends JpaRepository<ExamVariantAssignment, ExamVariantAssignment.Key> {

    List<ExamVariantAssignment> findByExamId(Integer examId);

    Optional<ExamVariantAssignment> findByExamIdAndComputerId(Integer examId, Integer computerId);
}
