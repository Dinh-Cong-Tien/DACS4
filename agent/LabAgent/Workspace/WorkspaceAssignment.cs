using System.Globalization;
using System.Net;
using System.Net.Sockets;
using System.Text;
using LabAgent.Net;

namespace LabAgent.Workspace;

/// <summary>
/// v1.10 a validated <c>WORKSPACE_START</c> (docs/01 §3 0x0090, docs/04 §15). Immutable; built by
/// <see cref="FromPayload"/> which returns null (with a reason) for a payload the Agent cannot act on.
/// </summary>
public sealed record WorkspaceAssignment(
    long WorkspaceId,
    string Title,
    string FolderName,
    DateTimeOffset? Deadline,
    int HttpPort,
    string DownloadPath,
    string UploadPath,
    int UploadPort,
    string Token,
    long? SizeBytes,
    string? Sha256,
    bool Collecting)
{
    public const int DefaultHttpPort = 8080;
    public const int MaxTitleLength = 200;
    public const int MaxFolderNameLength = 60;
    public const int MaxTokenLength = 128;

    /// <summary>Validates and normalises the payload. <paramref name="now"/> = this machine's clock (deadline math).</summary>
    public static WorkspaceAssignment? FromPayload(WorkspaceStartPayload? p, DateTimeOffset now, out string? error)
    {
        error = null;
        if (p?.WorkspaceId is not > 0)
        {
            error = "thiếu workspaceId";
            return null;
        }

        long id = p.WorkspaceId.Value;
        if (p.Download == null || !IsSafePath(p.Download.Path))
        {
            error = "thiếu / sai download.path";
            return null;
        }

        string? token = p.Download.Token?.Trim();
        if (string.IsNullOrEmpty(token) || token.Length > MaxTokenLength)
        {
            error = "thiếu / sai token";
            return null;
        }

        int port = ValidPort(p.Download.HttpPort) ?? DefaultHttpPort;
        string uploadPath = IsSafePath(p.Upload?.Path)
            ? p.Upload!.Path!.Trim()
            : $"/api/v1/agent/workspaces/{id.ToString(CultureInfo.InvariantCulture)}/submission";
        int uploadPort = ValidPort(p.Upload?.HttpPort) ?? port;
        string title = Core.StudentStatus.Clean(p.Title, MaxTitleLength);
        if (title.Length == 0)
        {
            title = $"Bài tập {id.ToString(CultureInfo.InvariantCulture)}";
        }

        string? sha = p.Download.Sha256?.Trim().ToLowerInvariant();
        if (sha != null && (sha.Length != 64 || !sha.All(Uri.IsHexDigit)))
        {
            sha = null; // malformed hash: cannot verify, accept the file as is (size limit still applies)
        }

        return new WorkspaceAssignment(id, title, SanitizeFolderName(p.FolderName, id),
            ComputeDeadline(p.DeadlineAt, p.ServerNow, p.DurationMinutes, now),
            port, p.Download.Path!.Trim(), uploadPath, uploadPort, token,
            p.Download.SizeBytes is > 0 ? p.Download.SizeBytes : null, sha, p.Collecting == true);
    }

    private static int? ValidPort(int? port) => port is > 0 and <= 65535 ? port : null;

    /// <summary>An absolute URL path from the Server ("/api/..."): no scheme, host, query or fragment.</summary>
    internal static bool IsSafePath(string? path)
    {
        if (string.IsNullOrWhiteSpace(path))
        {
            return false;
        }

        string t = path.Trim();
        return t.Length <= 512 && t.StartsWith('/') && !t.StartsWith("//", StringComparison.Ordinal)
               && t.IndexOfAny(['?', '#', '\\', ' ']) < 0 && !t.Any(char.IsControl);
    }

    /// <summary>
    /// docs/01 0x0090: deadline on THIS machine's clock = <paramref name="now"/> + (deadlineAt − serverNow).
    /// Fallback when the times are missing / unreadable: now + durationMinutes; neither → no deadline (null).
    /// </summary>
    public static DateTimeOffset? ComputeDeadline(string? deadlineAt, string? serverNow, double? durationMinutes, DateTimeOffset now)
    {
        if (TryParseServerTime(deadlineAt, out DateTimeOffset deadline) && TryParseServerTime(serverNow, out DateTimeOffset server))
        {
            return now + (deadline - server);
        }

        if (durationMinutes is > 0 and < 100_000)
        {
            return now + TimeSpan.FromMinutes(durationMinutes.Value);
        }

        return null;
    }

    /// <summary>Both server times are parsed the same way (no offset → treated as UTC), so their difference is exact.</summary>
    private static bool TryParseServerTime(string? text, out DateTimeOffset value)
    {
        value = default;
        return !string.IsNullOrWhiteSpace(text)
               && DateTimeOffset.TryParse(text.Trim(), CultureInfo.InvariantCulture,
                   DateTimeStyles.AssumeUniversal | DateTimeStyles.AllowWhiteSpaces, out value);
    }

    /// <summary>
    /// Defensive re-clean of the Server's <c>folderName</c> (already clean per docs/01): diacritics removed, only
    /// <c>[A-Za-z0-9 ._()-]</c>, no leading / trailing dots or spaces, ≤ 60 chars, never "." / "..";
    /// empty → "BaiTap-&lt;id&gt;".
    /// </summary>
    public static string SanitizeFolderName(string? name, long workspaceId)
    {
        string fallback = $"BaiTap-{workspaceId.ToString(CultureInfo.InvariantCulture)}";
        if (string.IsNullOrWhiteSpace(name))
        {
            return fallback;
        }

        string decomposed = name.Replace('đ', 'd').Replace('Đ', 'D').Normalize(NormalizationForm.FormD);
        var sb = new StringBuilder(decomposed.Length);
        foreach (char c in decomposed)
        {
            if (CharUnicodeInfo.GetUnicodeCategory(c) == UnicodeCategory.NonSpacingMark)
            {
                continue;
            }

            if (c is (>= 'A' and <= 'Z') or (>= 'a' and <= 'z') or (>= '0' and <= '9') or ' ' or '.' or '_' or '(' or ')' or '-')
            {
                sb.Append(c);
            }
            else if (char.IsWhiteSpace(c) || c is '–' or '—' or '/' or '\\' or ':')
            {
                sb.Append(c is '–' or '—' ? '-' : ' ');
            }
        }

        string cleaned = string.Join(' ', sb.ToString().Split(' ', StringSplitOptions.RemoveEmptyEntries));
        if (cleaned.Length > MaxFolderNameLength)
        {
            cleaned = cleaned[..MaxFolderNameLength];
        }

        cleaned = cleaned.Trim(' ', '.');
        return cleaned.Length == 0 ? fallback : cleaned;
    }

    /// <summary>
    /// <c>http://&lt;host&gt;:&lt;port&gt;&lt;path&gt;?computerId=&lt;id&gt;&amp;token=&lt;token&gt;</c> (docs/01 0x0090).
    /// <paramref name="host"/> = the host the TCP client is connected to (IPv6 literals are bracketed).
    /// </summary>
    public static Uri BuildUrl(string host, int port, string path, long computerId, string token)
    {
        if (string.IsNullOrWhiteSpace(host))
        {
            throw new ArgumentException("Server host unknown", nameof(host));
        }

        string h = host.Trim();
        if (IPAddress.TryParse(h, out IPAddress? ip) && ip.AddressFamily == AddressFamily.InterNetworkV6 && !h.StartsWith('['))
        {
            h = $"[{h}]";
        }

        string url = string.Create(CultureInfo.InvariantCulture,
            $"http://{h}:{port}{path}?computerId={computerId}&token={Uri.EscapeDataString(token)}");
        return new Uri(url, UriKind.Absolute);
    }

    public Uri DownloadUrl(string host, long computerId) => BuildUrl(host, HttpPort, DownloadPath, computerId, Token);

    public Uri UploadUrl(string host, long computerId) => BuildUrl(host, UploadPort, UploadPath, computerId, Token);
}
