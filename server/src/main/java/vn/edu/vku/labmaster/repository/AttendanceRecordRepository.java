package vn.edu.vku.labmaster.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.transaction.annotation.Transactional;
import vn.edu.vku.labmaster.entity.AttendanceRecord;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

public interface AttendanceRecordRepository extends JpaRepository<AttendanceRecord, Integer> {

    Optional<AttendanceRecord> findBySessionIdAndComputerIdAndWindowsUser(Integer sessionId, Integer computerId, String windowsUser);

    /** Interval đang mở của máy (mọi buổi) – dùng partial index idx_attendance_open. */
    @Query("select a from AttendanceRecord a where a.computerId = :computerId and a.connectedSince is not null")
    List<AttendanceRecord> findOpenByComputer(@Param("computerId") Integer computerId);

    @Query("select a from AttendanceRecord a where a.sessionId = :sessionId and a.connectedSince is not null")
    List<AttendanceRecord> findOpenBySession(@Param("sessionId") Integer sessionId);

    /** Khởi động lại Server: mọi interval còn mở (của lần chạy trước). */
    @Query("select a from AttendanceRecord a where a.connectedSince is not null")
    List<AttendanceRecord> findAllOpen();

    List<AttendanceRecord> findBySessionIdOrderByComputerIdAscFirstSeenAsc(Integer sessionId);

    @Query("select count(distinct a.computerId) from AttendanceRecord a where a.sessionId = :sessionId")
    long countPresent(@Param("sessionId") Integer sessionId);

    @Query("select count(distinct a.computerId) from AttendanceRecord a where a.sessionId = :sessionId and a.connectedSince is not null")
    long countOnline(@Param("sessionId") Integer sessionId);

    /** Heartbeat (≤ 1 lần / 60 s / máy): last_seen của interval đang mở → đóng đúng chỗ nếu Server tắt đột ngột. */
    @Transactional
    @Modifying(clearAutomatically = true)
    @Query("update AttendanceRecord a set a.lastSeen = :now where a.computerId = :computerId and a.connectedSince is not null")
    int touchOpen(@Param("computerId") Integer computerId, @Param("now") LocalDateTime now);
}
