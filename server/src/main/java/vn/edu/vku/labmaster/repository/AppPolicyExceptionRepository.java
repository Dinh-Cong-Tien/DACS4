package vn.edu.vku.labmaster.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.transaction.annotation.Transactional;
import vn.edu.vku.labmaster.entity.AppPolicyException;

import java.util.List;
import java.util.Optional;

/** v1.13 – ngoại lệ kiểm soát ứng dụng theo máy (docs/02 bảng 29). */
public interface AppPolicyExceptionRepository extends JpaRepository<AppPolicyException, AppPolicyException.Key> {

    List<AppPolicyException> findByRoomId(Integer roomId);

    Optional<AppPolicyException> findByRoomIdAndComputerId(Integer roomId, Integer computerId);

    /** Thay thế toàn bộ ngoại lệ của phòng: xóa hết rồi ghi lại (AppPolicyService, trong lock phòng). */
    @Transactional
    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("delete from AppPolicyException e where e.roomId = :roomId")
    int deleteByRoomId(@Param("roomId") Integer roomId);

    /** Máy chuyển phòng → ngoại lệ ở phòng cũ bị xóa (docs/03 18.6). */
    @Transactional
    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("delete from AppPolicyException e where e.roomId = :roomId and e.computerId = :computerId")
    int deleteOne(@Param("roomId") Integer roomId, @Param("computerId") Integer computerId);
}
