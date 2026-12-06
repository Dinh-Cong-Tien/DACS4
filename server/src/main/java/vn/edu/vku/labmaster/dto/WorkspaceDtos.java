package vn.edu.vku.labmaster.dto;

import vn.edu.vku.labmaster.dto.GradingDtos.GradeBrief;
import vn.edu.vku.labmaster.entity.WorkspaceStatus;
import vn.edu.vku.labmaster.entity.WorkspaceSubmissionState;

import java.time.LocalDateTime;
import java.util.List;

/** v1.10 – Bài tập thực hành (docs/03 Mục 15). */
public final class WorkspaceDtos {

    private WorkspaceDtos() {}

    public record CreatedWorkspace(Integer id, WorkspaceStatus status) {}

    /** ready = đang ở READY; submitted = SUBMITTED; failed = DOWNLOAD_FAILED + SUBMIT_FAILED; total = số dòng của 15.3. */
    public record Counts(int total, int ready, int submitted, int failed) {}

    public record WorkspaceSummary(Integer id, Integer roomId, String title, String folderName, Integer durationMinutes,
                                   WorkspaceStatus status, String fileName, Long fileSize, Integer fileCount,
                                   LocalDateTime createdAt, LocalDateTime startedAt, LocalDateTime deadlineAt,
                                   LocalDateTime collectRequestedAt, LocalDateTime closedAt, Integer createdBy,
                                   Counts counts, boolean gradingEnabled, String createdByUsername) {}

    /** 1 dòng của 15.3. state = null khi chưa phát tới máy; fileName chỉ có khi đã nộp. v1.16: grade = null khi chưa chấm. */
    public record RowDto(Integer computerId, String computerName, boolean online, WorkspaceSubmissionState state,
                         String detail, String studentCode, String studentName, LocalDateTime downloadedAt,
                         LocalDateTime submittedAt, Integer lateSeconds, Long fileSize, Integer fileCount,
                         String fileName, GradeBrief grade) {}

    public record WorkspaceDetail(Integer id, Integer roomId, String title, String folderName, Integer durationMinutes,
                                  WorkspaceStatus status, String fileName, Long fileSize, Integer fileCount,
                                  LocalDateTime createdAt, LocalDateTime startedAt, LocalDateTime deadlineAt,
                                  LocalDateTime collectRequestedAt, LocalDateTime closedAt, Integer createdBy,
                                  Counts counts, LocalDateTime serverNow, List<RowDto> rows, boolean gradingEnabled,
                                  String createdByUsername) {}

    public record DispatchResult(int dispatched, List<Integer> skippedOffline) {}

    public record ExtendRequest(Integer minutes) {}

    public record CollectRequest(List<Integer> computerIds) {}

    public record SubmitResult(String status, Integer lateSeconds) {}
}
