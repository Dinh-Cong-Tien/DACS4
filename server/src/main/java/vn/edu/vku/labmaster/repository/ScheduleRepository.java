package vn.edu.vku.labmaster.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import vn.edu.vku.labmaster.entity.Schedule;

import java.util.Collection;
import java.util.List;

public interface ScheduleRepository extends JpaRepository<Schedule, Integer> {

    List<Schedule> findByEnabledTrue();

    List<Schedule> findByRoomIdOrderByIdAsc(Integer roomId);

    List<Schedule> findByRoomIdInOrderByIdAsc(Collection<Integer> roomIds);

    List<Schedule> findAllByOrderByIdAsc();
}
