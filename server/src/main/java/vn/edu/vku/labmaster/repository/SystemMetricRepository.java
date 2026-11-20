package vn.edu.vku.labmaster.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.transaction.annotation.Transactional;
import vn.edu.vku.labmaster.entity.SystemMetric;

import java.time.LocalDateTime;
import java.util.List;

public interface SystemMetricRepository extends JpaRepository<SystemMetric, Long> {

    @Transactional
    @Modifying
    @Query("delete from SystemMetric m where m.recordedAt < :before")
    int deleteOlderThan(@Param("before") LocalDateTime before);

    /**
     * Gộp mẫu theo bucket (PostgreSQL 14+ {@code date_bin}, mốc 2000-01-01). Mỗi dòng:
     * [t, cpuAvg, ramAvg, diskAvg, cpuMax, ramMax] – giá trị làm tròn 1 chữ số, bucket rỗng không có dòng.
     */
    @Query(value = """
            SELECT date_bin(make_interval(secs => CAST(:bucketSeconds AS double precision)), recorded_at,
                            TIMESTAMP '2000-01-01 00:00:00') AS t,
                   ROUND(AVG(cpu_percent), 1), ROUND(AVG(ram_percent), 1), ROUND(AVG(disk_percent), 1),
                   ROUND(MAX(cpu_percent), 1), ROUND(MAX(ram_percent), 1)
            FROM system_metrics
            WHERE computer_id = :computerId AND recorded_at >= :since
            GROUP BY 1
            ORDER BY 1
            """, nativeQuery = true)
    List<Object[]> history(@Param("computerId") Integer computerId, @Param("since") LocalDateTime since,
                           @Param("bucketSeconds") int bucketSeconds);
}
