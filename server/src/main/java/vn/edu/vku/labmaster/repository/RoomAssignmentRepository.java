package vn.edu.vku.labmaster.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import vn.edu.vku.labmaster.entity.RoomAssignment;

import java.util.List;

public interface RoomAssignmentRepository extends JpaRepository<RoomAssignment, RoomAssignment.Key> {

    @Query("select a.roomId from RoomAssignment a where a.userId = :userId order by a.roomId")
    List<Integer> findRoomIdsByUserId(@Param("userId") Integer userId);

    /** [userId, roomId] của mọi phân công (bảng nhỏ: số giáo viên × số phòng). */
    @Query("select a.userId, a.roomId from RoomAssignment a order by a.userId, a.roomId")
    List<Object[]> findAllPairs();

    /** [roomId, username] – chỉ tài khoản ROLE_TEACHER (phân công cho admin không có tác dụng). */
    @Query("select a.roomId, u.username from RoomAssignment a, User u where u.id = a.userId "
            + "and u.role = vn.edu.vku.labmaster.entity.Role.ROLE_TEACHER order by u.username")
    List<Object[]> findTeacherUsernamesByRoom();

    /** Gọi trong transaction của AdminService.assignRooms (thay thế toàn bộ). */
    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("delete from RoomAssignment a where a.userId = :userId")
    int deleteByUserId(@Param("userId") Integer userId);
}
