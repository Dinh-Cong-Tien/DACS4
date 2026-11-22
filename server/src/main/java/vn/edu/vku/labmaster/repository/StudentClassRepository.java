package vn.edu.vku.labmaster.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import vn.edu.vku.labmaster.entity.StudentClass;

import java.util.List;
import java.util.Optional;

public interface StudentClassRepository extends JpaRepository<StudentClass, Integer> {

    List<StudentClass> findAllByOrderByNameAscIdAsc();

    List<StudentClass> findByOwnerIdOrderByNameAscIdAsc(Integer ownerId);

    Optional<StudentClass> findByActivationCode(String activationCode);

    boolean existsByActivationCode(String activationCode);
}
