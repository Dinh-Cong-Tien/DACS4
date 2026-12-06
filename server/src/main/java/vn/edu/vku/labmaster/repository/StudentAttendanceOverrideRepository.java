package vn.edu.vku.labmaster.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import vn.edu.vku.labmaster.entity.StudentAttendanceOverride;

import java.util.Collection;
import java.util.List;

/** v1.13 – sửa tay chuyên cần theo người (docs/02 bảng 28). */
public interface StudentAttendanceOverrideRepository
        extends JpaRepository<StudentAttendanceOverride, StudentAttendanceOverride.Key> {

    List<StudentAttendanceOverride> findBySessionId(Integer sessionId);

    /** Truy vấn theo lô cho hồ sơ / thống kê lớp (1 câu cho mọi buổi). */
    List<StudentAttendanceOverride> findBySessionIdIn(Collection<Integer> sessionIds);
}
