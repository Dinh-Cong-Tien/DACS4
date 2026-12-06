package vn.edu.vku.labmaster.repository;

import org.springframework.data.repository.query.Param;
import org.springframework.data.jpa.repository.Query;
import java.util.Collection;
import org.springframework.data.jpa.repository.JpaRepository;
import vn.edu.vku.labmaster.entity.HandRaise;

import java.util.List;
import java.util.Optional;

/** v1.11 – giơ tay (bảng hand_raises). Ghi trong lock của phòng (HandService) → thứ tự hàng chờ nhất quán. */
public interface HandRaiseRepository extends JpaRepository<HandRaise, Long> {

    /** Hàng chờ đang mở của phòng, cũ → mới (thứ tự hỗ trợ). */
    List<HandRaise> findByRoomIdAndLoweredAtIsNullOrderByRaisedAtAscIdAsc(Integer roomId);

    /** Lần giơ tay đang mở của máy (uq_hand_open → tối đa 1). */
    Optional<HandRaise> findFirstByComputerIdAndLoweredAtIsNull(Integer computerId);

    /** 16.5: mọi lần giơ tay của buổi. */
    List<HandRaise> findBySessionId(Integer sessionId);

    /** v1.13: [sessionId, số lần giơ tay]. */
    @Query("select h.sessionId, count(h) from HandRaise h where h.sessionId in :ids group by h.sessionId")
    List<Object[]> countBySessions(@Param("ids") Collection<Integer> sessionIds);
}
