package vn.edu.vku.labmaster.dto;

import java.time.LocalDateTime;
import java.util.List;

/** Chế độ tập trung (v1.6 – F5, docs/03 Mục 10). */
public final class AppPolicyDtos {

    private AppPolicyDtos() {}

    /** PUT /rooms/{id}/app-policy. mode ∈ OFF | BLACKLIST | WHITELIST. */
    public record PolicyRequest(String mode, List<String> processes, String message) {}

    /**
     * GET/PUT /rooms/{id}/app-policy và payload /topic/rooms/{id}/app-policy. Chưa cấu hình → mode OFF, rỗng. v1.13:
     * exceptions = ngoại lệ theo máy (docs/03 18.6), sắp theo tên máy.
     */
    public record PolicyDto(Integer roomId, String mode, List<String> processes, String message,
                            LocalDateTime updatedAt, String updatedByUsername, List<ExceptionDto> exceptions) {}

    /** v1.13 – 1 ngoại lệ: exempt = extraProcesses rỗng (máy được miễn hoàn toàn). */
    public record ExceptionDto(Integer computerId, String computerName, List<String> extraProcesses, String note,
                               boolean exempt) {}

    /** v1.13 – 1 dòng của PUT /rooms/{id}/app-policy/exceptions. */
    public record ExceptionItem(Integer computerId, List<String> extraProcesses, String note) {}

    /** v1.13 – PUT /rooms/{id}/app-policy/exceptions: THAY THẾ toàn bộ ngoại lệ của phòng. */
    public record ExceptionsRequest(List<ExceptionItem> exceptions) {}

    /** GET /rooms/{id}/app-blocks và payload /topic/app-blocks. action ∈ KILLED | FAILED. */
    public record AppBlockDto(Long id, Integer computerId, String computerName, Integer roomId, String processName,
                              String windowTitle, String action, String error, LocalDateTime createdAt) {}
}
