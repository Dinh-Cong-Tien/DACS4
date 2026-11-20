package vn.edu.vku.labmaster.service;

import org.springframework.stereotype.Service;
import vn.edu.vku.labmaster.dto.ApiException;
import vn.edu.vku.labmaster.dto.ComputerDtos.MetricHistory;
import vn.edu.vku.labmaster.dto.ComputerDtos.MetricPoint;
import vn.edu.vku.labmaster.repository.SystemMetricRepository;

import java.math.BigDecimal;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/** Lịch sử CPU/RAM/Disk cho biểu đồ (v1.3 – docs/03 Mục 2.8). Dữ liệu: system_metrics (mẫu 30s/máy, giữ 7 ngày). */
@Service
public class MetricHistoryService {

    /** Khoảng thời gian hợp lệ và kích thước bucket tương ứng. */
    public enum Range {
        H1("1h", Duration.ofHours(1), 30),
        H6("6h", Duration.ofHours(6), 120),
        H24("24h", Duration.ofHours(24), 300),
        D7("7d", Duration.ofDays(7), 1800);

        public final String code;
        public final Duration span;
        public final int bucketSeconds;

        Range(String code, Duration span, int bucketSeconds) {
            this.code = code;
            this.span = span;
            this.bucketSeconds = bucketSeconds;
        }

        /** null / rỗng → 1h; giá trị khác 1h|6h|24h|7d → 400 VALIDATION_ERROR. */
        public static Range parse(String s) {
            if (s == null || s.isBlank()) return H1;
            String v = s.trim().toLowerCase(Locale.ROOT);
            for (Range r : values()) if (r.code.equals(v)) return r;
            throw ApiException.badRequest("range phải là 1h, 6h, 24h hoặc 7d");
        }
    }

    private final SystemMetricRepository repo;
    private final ComputerService computers;

    public MetricHistoryService(SystemMetricRepository repo, ComputerService computers) {
        this.repo = repo;
        this.computers = computers;
    }

    public MetricHistory history(Integer computerId, String range) {
        Range r = Range.parse(range);
        computers.require(computerId); // 404 nếu không có máy
        LocalDateTime since = LocalDateTime.now().minus(r.span);
        List<MetricPoint> points = new ArrayList<>();
        for (Object[] row : repo.history(computerId, since, r.bucketSeconds)) {
            points.add(new MetricPoint(toTime(row[0]), num(row[1]), num(row[2]), num(row[3]), num(row[4]), num(row[5])));
        }
        return new MetricHistory(computerId, r.code, r.bucketSeconds, points);
    }

    private static LocalDateTime toTime(Object o) {
        if (o instanceof LocalDateTime t) return t;
        if (o instanceof Timestamp ts) return ts.toLocalDateTime();
        if (o instanceof java.time.OffsetDateTime odt) return odt.toLocalDateTime();
        if (o instanceof java.time.Instant i) return LocalDateTime.ofInstant(i, java.time.ZoneId.systemDefault());
        return o == null ? null : LocalDateTime.parse(o.toString().replace(' ', 'T'));
    }

    private static Double num(Object o) {
        if (o == null) return null;
        if (o instanceof BigDecimal b) return b.doubleValue();
        if (o instanceof Number n) return Math.round(n.doubleValue() * 10) / 10.0;
        return Double.valueOf(o.toString());
    }
}
