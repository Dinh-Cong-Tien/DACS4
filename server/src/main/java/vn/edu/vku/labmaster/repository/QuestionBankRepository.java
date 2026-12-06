package vn.edu.vku.labmaster.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import vn.edu.vku.labmaster.entity.QuestionBankItem;

import java.util.Collection;
import java.util.List;
import java.util.Optional;

/** v1.17 – ngân hàng câu hỏi (docs/03 Mục 21). */
public interface QuestionBankRepository extends JpaRepository<QuestionBankItem, Integer> {

    /** Thông tin gọn (không tải content): id, ownerId, topic, difficulty, type, shared. */
    interface Brief {
        Integer getId();
        Integer getOwnerId();
        String getTopic();
        String getDifficulty();
        String getType();
        boolean isShared();
    }

    /** Câu nhìn thấy: all = TRUE (ADMIN) hoặc của mình hoặc dùng chung. */
    @Query("select q.id as id, q.ownerId as ownerId, q.topic as topic, q.difficulty as difficulty, q.type as type, "
            + "q.shared as shared from QuestionBankItem q where :all = true or q.ownerId = :uid or q.shared = true")
    List<Brief> findVisibleBrief(@Param("uid") Integer uid, @Param("all") boolean all);

    /** Danh sách 21.1: lọc phạm vi bằng SQL (chủ đề / độ khó / loại / q / lệch độ khó lọc trong bộ nhớ). */
    @Query("select q from QuestionBankItem q where :all = true or q.ownerId = :uid or q.shared = true")
    List<QuestionBankItem> findVisible(@Param("uid") Integer uid, @Param("all") boolean all);

    Optional<QuestionBankItem> findFirstByOwnerIdAndContentHash(Integer ownerId, String contentHash);

    List<QuestionBankItem> findByOwnerIdAndContentHashIn(Integer ownerId, Collection<String> hashes);

    List<QuestionBankItem> findByIdIn(Collection<Integer> ids);

    /** Thống kê khi ca thi FINISHED (đúng 1 lần / ca). Câu đã bị xóa → 0 dòng (bỏ qua). */
    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query(value = "UPDATE question_bank SET times_used = times_used + :used, attempts = attempts + :attempts, "
            + "correct_count = correct_count + :correct WHERE id = :id", nativeQuery = true)
    int addStats(@Param("id") Integer id, @Param("used") int used, @Param("attempts") int attempts,
                 @Param("correct") int correct);
}
