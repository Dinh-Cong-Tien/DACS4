package vn.edu.vku.labmaster.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.transaction.annotation.Transactional;
import vn.edu.vku.labmaster.entity.Computer;
import vn.edu.vku.labmaster.entity.ComputerStatus;

import java.time.LocalDateTime;
import java.util.Collection;
import java.util.List;
import java.util.Optional;

public interface ComputerRepository extends JpaRepository<Computer, Integer> {

    Optional<Computer> findByMacAddress(String macAddress);

    /** v1.19: máy cùng tên (không phân biệt hoa thường) – nhận lại máy cũ khi Agent đổi từ MAC card ảo sang card thật. */
    List<Computer> findByComputerNameIgnoreCaseOrderByIdAsc(String computerName);

    List<Computer> findByRoomIdOrderByComputerNameAsc(Integer roomId);

    long countByRoomId(Integer roomId);

    long countByRoomIdAndStatusNot(Integer roomId, ComputerStatus status);

    // Cập nhật từng cột bằng UPDATE có mục tiêu, tránh việc lưu cả entity cũ ghi đè cột khác (nhiều luồng TCP cùng ghi).

    @Transactional
    @Modifying(clearAutomatically = true)
    @Query("update Computer c set c.status = :status where c.id = :id")
    int setStatus(@Param("id") Integer id, @Param("status") ComputerStatus status);

    @Transactional
    @Modifying(clearAutomatically = true)
    @Query("update Computer c set c.roomId = :roomId, c.seatRow = null, c.seatCol = null where c.id = :id") // v1.6: đổi phòng → bỏ chỗ ngồi
    int setRoom(@Param("id") Integer id, @Param("roomId") Integer roomId);

    @Transactional
    @Modifying(clearAutomatically = true)
    @Query("update Computer c set c.status = vn.edu.vku.labmaster.entity.ComputerStatus.OFFLINE")
    int setAllOffline();

    @Transactional
    @Modifying(clearAutomatically = true)
    @Query("update Computer c set c.lastHeartbeat = :ts where c.id = :id")
    int updateHeartbeat(@Param("id") Integer id, @Param("ts") LocalDateTime ts);

    @Transactional
    @Modifying(clearAutomatically = true)
    @Query("update Computer c set c.lockRequested = :lock, c.lockMessage = :msg where c.id in :ids")
    int setLockIntent(@Param("ids") Collection<Integer> ids, @Param("lock") boolean lock, @Param("msg") String msg);

    // ---- v1.6: sơ đồ chỗ ngồi (LayoutService – gọi trong 1 transaction: xóa hết rồi đặt lại)

    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("update Computer c set c.seatRow = null, c.seatCol = null where c.roomId = :roomId")
    int clearSeats(@Param("roomId") Integer roomId);

    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("update Computer c set c.seatRow = :row, c.seatCol = :col where c.id = :id and c.roomId = :roomId")
    int setSeat(@Param("id") Integer id, @Param("roomId") Integer roomId, @Param("row") Short row, @Param("col") Short col);
}
