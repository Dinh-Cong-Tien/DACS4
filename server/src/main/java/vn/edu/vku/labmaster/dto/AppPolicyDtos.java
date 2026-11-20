package vn.edu.vku.labmaster.dto;

import java.time.LocalDateTime;
import java.util.List;

/** Chế độ tập trung (v1.6 – F5, docs/03 Mục 10). */
public final class AppPolicyDtos {

    private AppPolicyDtos() {}

    /** PUT /rooms/{id}/app-policy. mode ∈ OFF | BLACKLIST | WHITELIST. */
    public record PolicyRequest(String mode, List<String> processes, String message) {}

    /** GET/PUT /rooms/{id}/app-policy và payload /topic/rooms/{id}/app-policy. Chưa cấu hình → mode OFF, rỗng. */
    public record PolicyDto(Integer roomId, String mode, List<String> processes, String message,
                            LocalDateTime updatedAt, String updatedByUsername) {}

    /** GET /rooms/{id}/app-blocks và payload /topic/app-blocks. action ∈ KILLED | FAILED. */
    public record AppBlockDto(Long id, Integer computerId, String computerName, Integer roomId, String processName,
                              String windowTitle, String action, String error, LocalDateTime createdAt) {}
}
