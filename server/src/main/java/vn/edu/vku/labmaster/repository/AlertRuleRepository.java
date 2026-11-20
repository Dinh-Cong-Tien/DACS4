package vn.edu.vku.labmaster.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import vn.edu.vku.labmaster.entity.AlertMetric;
import vn.edu.vku.labmaster.entity.AlertRule;

public interface AlertRuleRepository extends JpaRepository<AlertRule, AlertMetric> {
}
