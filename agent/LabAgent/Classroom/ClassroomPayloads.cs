using System.Text.Json.Serialization;

namespace LabAgent.Classroom;

/// <summary>v1.19 <c>LAUNCH</c> (docs/01 0x003A): open a web page (<c>URL</c>) or a program / folder / file (<c>PROGRAM</c>).</summary>
public sealed record LaunchPayload(
    [property: JsonPropertyName("launchId")] string? LaunchId,
    [property: JsonPropertyName("kind")] string? Kind,
    [property: JsonPropertyName("target")] string? Target,
    [property: JsonPropertyName("arguments")] string? Arguments = null,
    [property: JsonPropertyName("from")] string? From = null);

/// <summary>v1.19 <c>LAUNCH_RESULT</c> (docs/01 0x003B).</summary>
public sealed record LaunchResultPayload(
    [property: JsonPropertyName("launchId")] string LaunchId,
    [property: JsonPropertyName("ok")] bool Ok,
    [property: JsonPropertyName("error")] string? Error);

/// <summary>v1.19 <c>FILE_PUSH.download</c>.</summary>
public sealed record FileDownloadInfo(
    [property: JsonPropertyName("httpPort")] int? HttpPort,
    [property: JsonPropertyName("path")] string? Path,
    [property: JsonPropertyName("token")] string? Token);

/// <summary>v1.19 <c>FILE_PUSH</c> (docs/01 0x003C).</summary>
public sealed record FilePushPayload(
    [property: JsonPropertyName("transferId")] string? TransferId,
    [property: JsonPropertyName("fileName")] string? FileName,
    [property: JsonPropertyName("sizeBytes")] long? SizeBytes,
    [property: JsonPropertyName("sha256")] string? Sha256,
    [property: JsonPropertyName("from")] string? From,
    [property: JsonPropertyName("download")] FileDownloadInfo? Download);

/// <summary>v1.19 <c>FILE_STATUS</c> (docs/01 0x003D): <c>state</c> ∈ SAVED / FAILED.</summary>
public sealed record FileStatusPayload(
    [property: JsonPropertyName("transferId")] string TransferId,
    [property: JsonPropertyName("state")] string State,
    [property: JsonPropertyName("detail")] string? Detail,
    [property: JsonPropertyName("path")] string? Path);
