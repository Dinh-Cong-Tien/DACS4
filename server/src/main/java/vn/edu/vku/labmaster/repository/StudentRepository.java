package vn.edu.vku.labmaster.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import vn.edu.vku.labmaster.entity.Student;

import java.util.List;
import java.util.Optional;

public interface StudentRepository extends JpaRepository<Student, Integer> {

    List<Student> findByClassIdOrderByStudentCodeAsc(Integer classId);

    /** Mọi dòng (ở mọi lớp) có mã này – mã lưu chữ hoa. */
    List<Student> findByStudentCode(String studentCode);

    Optional<Student> findByClassIdAndStudentCode(Integer classId, String studentCode);

    long countByClassId(Integer classId);

    long countByClassIdAndPinHashIsNotNull(Integer classId);
}
