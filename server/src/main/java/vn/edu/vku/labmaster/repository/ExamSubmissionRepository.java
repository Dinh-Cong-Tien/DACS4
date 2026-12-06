package vn.edu.vku.labmaster.repository;

import org.springframework.data.repository.query.Param;
import org.springframework.data.jpa.repository.Query;
import java.util.Collection;
import org.springframework.data.jpa.repository.JpaRepository;
import vn.edu.vku.labmaster.entity.ExamSubmission;

import java.util.List;

public interface ExamSubmissionRepository extends JpaRepository<ExamSubmission, Long> {

    boolean existsByExamIdAndComputerId(Integer examId, Integer computerId);

    long countByExamId(Integer examId);

    List<ExamSubmission> findByExamIdOrderBySubmittedAtAsc(Integer examId);

    /** v1.13: bài nộp của nhiều ca thi (1 câu). */
    List<ExamSubmission> findByExamIdIn(Collection<Integer> examIds);

    /** v1.13: [examId, số bài nộp, điểm trung bình] theo ca thi. */
    @Query("select s.examId, count(s), avg(s.score) from ExamSubmission s where s.examId in :ids group by s.examId")
    List<Object[]> statsByExam(@Param("ids") Collection<Integer> examIds);
}
