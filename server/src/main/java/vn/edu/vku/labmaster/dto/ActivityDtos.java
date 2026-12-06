package vn.edu.vku.labmaster.dto;

import java.time.LocalDateTime;
import java.util.List;

/** v1.12 – Giám sát chuyên sâu (docs/03 Mục 17). */
public final class ActivityDtos {

    private ActivityDtos() {}

    /** Cửa sổ đang ở phía trước (17.1): process ≤ 80, title ≤ 200 (có thể null). */
    public record ActiveAppDto(String process, String title) {}

    public record TimelineEvent(String type, String severity, String detail, LocalDateTime at) {}

    public record AppSegment(String process, String title, LocalDateTime startedAt, LocalDateTime endedAt, long seconds) {}

    public record TopApp(String process, long seconds) {}

    public record Summary(long onlineSeconds, long idleSeconds, List<TopApp> topApps, long usbCount, long violations) {}

    /** GET /computers/{id}/timeline (17.2). */
    public record Timeline(Integer computerId, String computerName, LocalDateTime from, LocalDateTime to,
                           List<TimelineEvent> events, List<AppSegment> apps, Summary summary) {}

    /** GET /rooms/{roomId}/usb-events (17.3). action ∈ INSERT / REMOVE. */
    public record UsbEventDto(Integer computerId, String computerName, String action, String deviceClass, String name,
                              String severity, LocalDateTime at) {}
}
