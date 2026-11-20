package vn.edu.vku.labmaster.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import vn.edu.vku.labmaster.entity.ComputerRoom;

public interface ComputerRoomRepository extends JpaRepository<ComputerRoom, Integer> {
}
