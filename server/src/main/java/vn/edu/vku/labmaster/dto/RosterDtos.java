package vn.edu.vku.labmaster.dto;

import java.time.LocalDateTime;
import java.util.List;

/** Danh sách lớp, mã phòng, phòng chờ (v1.8 – docs/03 Mục 14). Không bao giờ chứa PIN / hash. */
public final class RosterDtos {

    private RosterDtos() {}

    public record ClassRequest(String name) {}

    /** activationCode dạng "ABCD-EFGH". */
    public record ClassDto(Integer id, String name, String activationCode, String ownerUsername, long studentCount,
                           long activatedCount, LocalDateTime createdAt) {}

    public record StudentRequest(String studentCode, String fullName) {}

    public record StudentDto(Integer id, String studentCode, String fullName, boolean activated, LocalDateTime activatedAt) {}

    public record ImportRow(String studentCode, String fullName) {}

    public record ImportRequest(List<ImportRow> rows, Boolean replace) {}

    /** row = số thứ tự dòng trong {@code rows} (từ 1). */
    public record SkippedRow(int row, String studentCode, String reason) {}

    public record ImportResult(int added, int updated, int removed, List<SkippedRow> skipped) {}

    /** status ∈ PENDING | ADMITTED | REJECTED; decidedBy = username người Cho vào / Từ chối (null = tự động). */
    public record ParticipantDto(Integer id, String studentCode, String fullName, String status, boolean inRoster,
                                 boolean verified, Integer computerId, String computerName, LocalDateTime joinedAt,
                                 LocalDateTime admittedAt, String decidedBy, LocalDateTime leftAt) {}

    /**
     * total = số người trong danh sách lớp; present (gồm trễ) / late / absent chỉ tính người trong danh sách. v1.13: tính
     * từ trạng thái cuối (đã áp student_attendance_overrides); excused = người trong danh sách được ghi "vắng có phép".
     */
    public record RosterSummary(long total, long present, long late, long absent, long guests, long pending, long rejected,
                                long excused) {}

    /**
     * status ∈ PRESENT | LATE | ABSENT | PENDING | REJECTED (v1.13: + EXCUSED) – trạng thái cuối. v1.13: autoStatus =
     * trạng thái tự tính, overridden / note = ghi đè chuyên cần (docs/03 18.2).
     */
    public record RosterRow(String studentCode, String fullName, boolean inRoster, boolean verified, String status,
                            String computerName, LocalDateTime joinedAt, LocalDateTime admittedAt, LocalDateTime leftAt,
                            String autoStatus, boolean overridden, String note) {}

    public record Roster(RosterSummary summary, List<RosterRow> rows) {}
}
