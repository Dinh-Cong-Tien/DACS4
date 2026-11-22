package vn.edu.vku.labmaster.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import vn.edu.vku.labmaster.entity.AttendanceOverride;

import java.util.List;
import java.util.Optional;

public interface AttendanceOverrideRepository extends JpaRepository<AttendanceOverride, Integer> {

    List<AttendanceOverride> findBySessionId(Integer sessionId);

    Optional<AttendanceOverride> findBySessionIdAndComputerIdAndWindowsUser(Integer sessionId, Integer computerId, String windowsUser);
}
