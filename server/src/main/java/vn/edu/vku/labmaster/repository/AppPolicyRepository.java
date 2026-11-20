package vn.edu.vku.labmaster.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import vn.edu.vku.labmaster.entity.AppPolicy;

public interface AppPolicyRepository extends JpaRepository<AppPolicy, Integer> {
}
