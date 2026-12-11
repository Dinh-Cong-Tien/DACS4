using System.ComponentModel;
using System.Diagnostics;
using System.Security.Cryptography;
using LabAgent.Logging;
using LabAgent.Workspace;

namespace LabAgent.Classroom;

/// <summary>A validated <c>LAUNCH</c> (docs/01 0x003A).</summary>
public sealed record LaunchRequest(string LaunchId, bool IsUrl, string Target, string? Arguments, string From);

/// <summary>
/// v1.19 "Chạy chương trình / mở trang web" (docs/04 §19): the program opens in the logged-on user's session through the
/// Windows shell (same as Win+R), so a name on PATH (<c>notepad</c>, <c>code</c>), a full path, a folder, a document or
/// an <c>http(s)</c> link all work. Environment variables (<c>%USERPROFILE%</c>) are expanded.
/// </summary>
public static class ProgramLauncher
{
    public const int MaxUrl = 2000;
    public const int MaxProgram = 260;
    public const int MaxArguments = 500;

    /// <summary>Pure (unit-tested). Null when the payload is unusable (the Server validates the same rules).</summary>
    public static LaunchRequest? Parse(LaunchPayload? p)
    {
        if (p == null || string.IsNullOrWhiteSpace(p.LaunchId) || p.LaunchId.Length > 20 || string.IsNullOrWhiteSpace(p.Target))
        {
            return null;
        }

        string kind = p.Kind?.Trim().ToUpperInvariant() ?? string.Empty;
        string target = p.Target.Trim();
        if (target.Any(char.IsControl))
        {
            return null;
        }

        string from = string.IsNullOrWhiteSpace(p.From) ? Core.AgentTerms.Current.ManagerCap : p.From.Trim();
        if (from.Length > 100)
        {
            from = from[..100];
        }

        if (kind == "URL")
        {
            if (target.Length > MaxUrl || !IsWebUrl(target))
            {
                return null;
            }

            return new LaunchRequest(p.LaunchId.Trim(), true, target, null, from);
        }

        if (kind != "PROGRAM" || target.Length > MaxProgram || target.Contains('"'))
        {
            return null;
        }

        string? args = string.IsNullOrWhiteSpace(p.Arguments) ? null : p.Arguments.Trim();
        if (args != null && (args.Length > MaxArguments || args.Any(char.IsControl)))
        {
            return null;
        }

        return new LaunchRequest(p.LaunchId.Trim(), false, target, args, from);
    }

    public static bool IsWebUrl(string s) =>
        Uri.TryCreate(s, UriKind.Absolute, out Uri? u)
        && (u.Scheme == Uri.UriSchemeHttp || u.Scheme == Uri.UriSchemeHttps)
        && !string.IsNullOrEmpty(u.Host);

    /// <summary>Pure (unit-tested): shell-execute start info; PROGRAM targets / arguments get %VAR% expanded.</summary>
    public static ProcessStartInfo BuildStartInfo(LaunchRequest r)
    {
        if (r.IsUrl)
        {
            return new ProcessStartInfo(r.Target) { UseShellExecute = true };
        }

        var psi = new ProcessStartInfo(Environment.ExpandEnvironmentVariables(r.Target)) { UseShellExecute = true };
        if (r.Arguments != null)
        {
            psi.Arguments = Environment.ExpandEnvironmentVariables(r.Arguments);
        }

        return psi;
    }

    /// <summary>Student-facing message for a shell error (Vietnamese, ≤ 200 chars).</summary>
    public static string DescribeError(Exception ex) => ex switch
    {
        Win32Exception { NativeErrorCode: 2 or 3 } => "Không tìm thấy chương trình / đường dẫn trên máy này",
        Win32Exception { NativeErrorCode: 1155 } => "Không có ứng dụng nào mở được loại file này",
        Win32Exception { NativeErrorCode: 1223 } => "Người dùng đã hủy",
        Win32Exception { NativeErrorCode: 5 } => "Không đủ quyền chạy chương trình",
        _ => Cut(ex.Message, 200),
    };

    /// <summary>
    /// Runs on a short-lived STA thread (ShellExecute needs one; never the UI thread – a slow program start must not
    /// freeze the hook / forms). Returns (ok, error) within <paramref name="timeout"/>; later → reported as started.
    /// </summary>
    public static Task<(bool Ok, string? Error)> RunAsync(LaunchRequest r, TimeSpan? timeout = null)
    {
        var tcs = new TaskCompletionSource<(bool, string?)>(TaskCreationOptions.RunContinuationsAsynchronously);
        var thread = new Thread(() =>
        {
            try
            {
                using Process? _ = Process.Start(BuildStartInfo(r));
                Log.Info($"LAUNCH {(r.IsUrl ? "URL" : "PROGRAM")} '{r.Target}' started (from '{r.From}')");
                tcs.TrySetResult((true, null));
            }
            catch (Exception ex) when (ex is Win32Exception or InvalidOperationException or FileNotFoundException
                                           or ArgumentException or PlatformNotSupportedException)
            {
                Log.Warn($"LAUNCH '{r.Target}' failed: {ex.Message}");
                tcs.TrySetResult((false, DescribeError(ex)));
            }
        })
        {
            IsBackground = true,
            Name = "LabAgent-Launch",
        };
        thread.SetApartmentState(ApartmentState.STA);
        thread.Start();
        return WaitAsync(tcs.Task, timeout ?? TimeSpan.FromSeconds(15));
    }

    private static async Task<(bool, string?)> WaitAsync(Task<(bool, string?)> task, TimeSpan timeout)
    {
        Task done = await Task.WhenAny(task, Task.Delay(timeout)).ConfigureAwait(false);
        return done == task ? await task.ConfigureAwait(false) : (true, null); // still opening (UAC prompt…) → started
    }

    internal static string Cut(string s, int max) => s.Length > max ? s[..max] : s;
}

/// <summary>A validated <c>FILE_PUSH</c>.</summary>
public sealed record IncomingFile(string TransferId, string FileName, long SizeBytes, string? Sha256, string From,
    int HttpPort, string DownloadPath, string Token)
{
    public Uri DownloadUrl(string host, long computerId) =>
        WorkspaceAssignment.BuildUrl(host, HttpPort, DownloadPath, computerId, Token);
}

/// <summary>
/// v1.19 "Gửi file" (docs/04 §19): downloads over HTTP from the same host as the TCP connection (token per computer),
/// checks sha256, and saves into <c>Desktop\TaiLieu</c> without overwriting (<c>name (2).ext</c>…). 3 attempts.
/// </summary>
public sealed class FileReceiver
{
    public const string FolderName = "TaiLieu";
    public const long MaxBytes = 50L * 1024 * 1024;
    public static readonly IReadOnlyList<TimeSpan> RetryDelays = [TimeSpan.FromSeconds(2), TimeSpan.FromSeconds(5)];

    private static readonly char[] Invalid = Path.GetInvalidFileNameChars();
    private static readonly HashSet<string> Reserved = new(StringComparer.OrdinalIgnoreCase)
    {
        "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8", "COM9",
        "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
    };

    private readonly IWorkspaceHttp _http;
    private readonly Func<string> _desktop;
    private readonly Func<TimeSpan, CancellationToken, Task> _delay;

    public FileReceiver(IWorkspaceHttp http, Func<string> desktop, Func<TimeSpan, CancellationToken, Task>? delay = null)
    {
        _http = http;
        _desktop = desktop;
        _delay = delay ?? Task.Delay;
    }

    /// <summary>Pure (unit-tested). Null when unusable.</summary>
    public static IncomingFile? Parse(FilePushPayload? p)
    {
        if (p == null || string.IsNullOrWhiteSpace(p.TransferId) || p.TransferId.Length > 20
            || p.Download is not { HttpPort: > 0 and <= 65535 } d || string.IsNullOrWhiteSpace(d.Path) || !d.Path.StartsWith('/')
            || string.IsNullOrWhiteSpace(d.Token) || p.SizeBytes is not > 0 || p.SizeBytes > MaxBytes)
        {
            return null;
        }

        string? sha = p.Sha256?.Trim().ToLowerInvariant();
        if (sha != null && (sha.Length != 64 || !sha.All(Uri.IsHexDigit)))
        {
            sha = null;
        }

        string from = string.IsNullOrWhiteSpace(p.From) ? Core.AgentTerms.Current.ManagerCap : ProgramLauncher.Cut(p.From.Trim(), 100);
        return new IncomingFile(p.TransferId.Trim(), CleanFileName(p.FileName), p.SizeBytes.Value, sha, from,
            d.HttpPort.Value, d.Path, d.Token.Trim());
    }

    /// <summary>Pure: no folders, no invalid / control characters, no device names, ≤ 120 chars (extension kept).</summary>
    public static string CleanFileName(string? name)
    {
        string s = name ?? string.Empty;
        int slash = Math.Max(s.LastIndexOf('/'), s.LastIndexOf('\\'));
        if (slash >= 0)
        {
            s = s[(slash + 1)..];
        }

        s = new string(s.Select(c => Invalid.Contains(c) || char.IsControl(c) ? '_' : c).ToArray()).Trim().Trim('.', ' ');
        if (s.Length == 0)
        {
            return "file";
        }

        string ext = Path.GetExtension(s);
        string stem = s[..^ext.Length];
        if (stem.Length == 0 || ext.Length > 20)
        {
            stem = s;
            ext = string.Empty;
        }

        if (Reserved.Contains(stem))
        {
            stem = "_" + stem;
        }

        if (stem.Length + ext.Length > 120)
        {
            stem = stem[..(120 - ext.Length)].TrimEnd();
        }

        return stem + ext;
    }

    /// <summary>Pure (with the file system): <c>folder\name</c>, or <c>name (2).ext</c>, <c>(3)</c>… when taken.</summary>
    public static string UniquePath(string folder, string fileName)
    {
        string path = Path.Combine(folder, fileName);
        if (!File.Exists(path) && !Directory.Exists(path))
        {
            return path;
        }

        string ext = Path.GetExtension(fileName);
        string stem = fileName[..^ext.Length];
        for (int i = 2; i < 1000; i++)
        {
            path = Path.Combine(folder, $"{stem} ({i}){ext}");
            if (!File.Exists(path) && !Directory.Exists(path))
            {
                return path;
            }
        }

        return Path.Combine(folder, $"{stem} ({Guid.NewGuid():N}){ext}");
    }

    /// <summary>Downloads, verifies and saves. Returns the saved path; throws with a student-readable message.</summary>
    public async Task<string> ReceiveAsync(IncomingFile f, WorkspaceServer server, CancellationToken ct = default)
    {
        string folder = Path.Combine(_desktop(), FolderName);
        Directory.CreateDirectory(folder);
        Uri url = f.DownloadUrl(server.Host, server.ComputerId);
        Exception? last = null;
        for (int attempt = 0; attempt <= RetryDelays.Count; attempt++)
        {
            if (attempt > 0)
            {
                await _delay(RetryDelays[attempt - 1], ct).ConfigureAwait(false);
            }

            string temp = Path.Combine(folder, $".labmaster-{f.TransferId}-{attempt}.part");
            try
            {
                await using (var fs = new FileStream(temp, FileMode.Create, FileAccess.ReadWrite, FileShare.None))
                {
                    await _http.DownloadAsync(url, fs, MaxBytes, ct).ConfigureAwait(false);
                    if (f.Sha256 != null)
                    {
                        fs.Position = 0;
                        string hash = Convert.ToHexString(await SHA256.HashDataAsync(fs, ct).ConfigureAwait(false)).ToLowerInvariant();
                        if (hash != f.Sha256)
                        {
                            throw new InvalidDataException("File tải về bị lỗi (sai mã kiểm tra)");
                        }
                    }
                }

                File.SetAttributes(temp, FileAttributes.Normal);
                string target = UniquePath(folder, f.FileName);
                File.Move(temp, target);
                Log.Info($"FILE_PUSH {f.TransferId}: saved {f.SizeBytes} B to '{target}'");
                return target;
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested)
            {
                TryDelete(temp);
                throw;
            }
            catch (Exception ex) when (ex is WorkspaceHttpException or InvalidDataException or IOException or UnauthorizedAccessException)
            {
                TryDelete(temp);
                last = ex;
                Log.Warn($"FILE_PUSH {f.TransferId}: attempt {attempt + 1} failed – {ex.Message}");
                if (ex is WorkspaceHttpException { Retryable: false } or UnauthorizedAccessException)
                {
                    break;
                }
            }
        }

        throw last ?? new IOException("Không tải được file");
    }

    private static void TryDelete(string path)
    {
        try
        {
            File.Delete(path);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            // locked by an antivirus scan – harmless leftover (.part)
        }
    }
}
