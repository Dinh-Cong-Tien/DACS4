package vn.edu.vku.labmaster.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import vn.edu.vku.labmaster.entity.SystemSetting;

public interface SystemSettingRepository extends JpaRepository<SystemSetting, String> {}
