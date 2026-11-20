package vn.edu.vku.labmaster.dto;

import java.time.LocalDateTime;

/** DTO cảnh báo tài nguyên (v1.3 – docs/03 Mục 8). */
public final class AlertDtos {

    private AlertDtos() {}

    /** acknowledgedBy = username người xác nhận (null nếu chưa). */
    public record AlertDto(Long id, Integer computerId, String computerName, Integer roomId, String metric,
                           double thresholdPercent, double peakPercent, String status,
                           LocalDateTime startedAt, LocalDateTime resolvedAt,
                           String acknowledgedBy, LocalDateTime acknowledgedAt) {}

    public record AlertRuleDto(String metric, double thresholdPercent, int durationSeconds, boolean enabled) {}

    /** Body PUT /alert-rules/{metric}; trường null = giữ giá trị hiện tại. */
    public record AlertRuleUpdate(Double thresholdPercent, Integer durationSeconds, Boolean enabled) {}

    /** Payload /topic/alerts. event ∈ OPENED, RESOLVED, ACKED. */
    public record AlertEvent(String event, AlertDto alert) {}
}
