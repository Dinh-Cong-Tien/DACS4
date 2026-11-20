package vn.edu.vku.labmaster.dto;

import com.fasterxml.jackson.databind.JsonNode;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;

/** Hẹn giờ tự động (v1.6 – F3, docs/03 Mục 12). */
public final class ScheduleDtos {

    private ScheduleDtos() {}

    /**
     * POST / PUT /schedules (PUT thay toàn bộ; enabled null → giữ nguyên khi sửa, TRUE khi tạo).
     * daysOfWeek: [1..7] (1 = T2 … 7 = CN) – lặp hằng tuần; runDate "yyyy-MM-dd" – một lần; đúng một trong hai.
     * runTime "HH:mm" (hoặc "HH:mm:ss").
     */
    public record ScheduleRequest(Integer roomId, String name, String action, List<Integer> daysOfWeek, LocalDate runDate,
                                  String runTime, Integer examId, JsonNode params, Boolean enabled) {}

    /** runTime "HH:mm"; nextRunAt null nếu tắt / lịch một lần đã chạy. */
    public record ScheduleDto(Integer id, Integer roomId, String name, String action, List<Integer> daysOfWeek,
                              LocalDate runDate, String runTime, Integer examId, String examTitle, JsonNode params,
                              boolean enabled, LocalDateTime nextRunAt, LocalDateTime lastRunAt, String lastResult,
                              String createdByUsername, LocalDateTime createdAt) {}
}
