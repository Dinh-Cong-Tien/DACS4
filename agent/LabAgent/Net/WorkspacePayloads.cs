using System.Text.Json.Serialization;

namespace LabAgent.Net;

/// <summary>v1.10 <c>WORKSPACE_START.download</c> (docs/01 §3 0x0090): where / how to fetch the starter zip over HTTP.</summary>
public sealed record WorkspaceDownloadDto(
    [property: JsonPropertyName("httpPort")] int? HttpPort,
    [property: JsonPropertyName("path")] string? Path,
    [property: JsonPropertyName("token")] string? Token,
    [property: JsonPropertyName("sizeBytes")] long? SizeBytes,
    [property: JsonPropertyName("sha256")] string? Sha256);

/// <summary>v1.10 <c>WORKSPACE_START.upload</c>: the submission path (same HTTP port / token as the download).</summary>
public sealed record WorkspaceUploadDto(
    [property: JsonPropertyName("path")] string? Path,
    [property: JsonPropertyName("httpPort")] int? HttpPort = null);

/// <summary>
/// v1.10 <c>0x0090 WORKSPACE_START</c> as received (S→A, docs/01 §3). Times are the Server's local ISO-8601 clock; the
/// Agent only uses the difference <c>deadlineAt − serverNow</c> (no dependency on clock skew between the two machines).
/// <c>durationMinutes</c> is read as a number so <c>90.0</c> is accepted too. Validated by
/// <c>Workspace.WorkspaceAssignment.FromPayload</c>.
/// </summary>
public sealed record WorkspaceStartPayload(
    [property: JsonPropertyName("workspaceId")] long? WorkspaceId,
    [property: JsonPropertyName("title")] string? Title,
    [property: JsonPropertyName("folderName")] string? FolderName,
    [property: JsonPropertyName("durationMinutes")] double? DurationMinutes,
    [property: JsonPropertyName("startedAt")] string? StartedAt,
    [property: JsonPropertyName("deadlineAt")] string? DeadlineAt,
    [property: JsonPropertyName("serverNow")] string? ServerNow,
    [property: JsonPropertyName("download")] WorkspaceDownloadDto? Download,
    [property: JsonPropertyName("upload")] WorkspaceUploadDto? Upload,
    [property: JsonPropertyName("collecting")] bool? Collecting);

/// <summary>v1.10 <c>0x0091 WORKSPACE_COLLECT</c> (S→A).</summary>
public sealed record WorkspaceCollectPayload(
    [property: JsonPropertyName("workspaceId")] long? WorkspaceId);

/// <summary>v1.10 <c>0x0093 WORKSPACE_END</c> (S→A).</summary>
public sealed record WorkspaceEndPayload(
    [property: JsonPropertyName("workspaceId")] long? WorkspaceId);

/// <summary>
/// v1.10 <c>0x0092 WORKSPACE_STATUS</c> (A→S). <c>state</c> ∈ READY, DOWNLOAD_FAILED, SUBMITTED, SUBMIT_FAILED;
/// <c>detail</c> ≤ 200 chars (cut by <see cref="Create"/>); <c>folder</c> = local work folder (null when none yet).
/// </summary>
public sealed record WorkspaceStatusPayload(
    [property: JsonPropertyName("workspaceId")] long WorkspaceId,
    [property: JsonPropertyName("state")] string State,
    [property: JsonPropertyName("detail")] string? Detail,
    [property: JsonPropertyName("folder")] string? Folder)
{
    public const string Ready = "READY";
    public const string DownloadFailed = "DOWNLOAD_FAILED";
    public const string Submitted = "SUBMITTED";
    public const string SubmitFailed = "SUBMIT_FAILED";
    public const int MaxDetailLength = 200;

    public static WorkspaceStatusPayload Create(long workspaceId, string state, string? detail, string? folder)
    {
        string? d = string.IsNullOrWhiteSpace(detail) ? null : detail.Trim();
        if (d != null && d.Length > MaxDetailLength)
        {
            int cut = MaxDetailLength;
            if (char.IsHighSurrogate(d[cut - 1]))
            {
                cut--;
            }

            d = d[..cut];
        }

        return new WorkspaceStatusPayload(workspaceId, state, d, folder);
    }
}
