using System.Globalization;
using System.Security.Cryptography;
using LabAgent.Logging;
using LabAgent.Net;

namespace LabAgent.Workspace;

/// <summary>Where the exercise is on this machine (drives <c>UI/WorkspaceTimerForm</c>).</summary>
public enum WorkspacePhase
{
    Preparing,
    Ready,
    DownloadFailed,
    Submitting,
    Submitted,
    SubmitFailed,
}

/// <summary>Immutable snapshot of the running exercise for the UI.</summary>
public sealed record WorkspaceView(long WorkspaceId, string Title, string? Folder, DateTimeOffset? Deadline,
    WorkspacePhase Phase, DateTimeOffset? SubmittedAt, string? Detail);

/// <summary>The Server's HTTP host (= the TCP host) and this machine's computerId (from HANDSHAKE_RESP).</summary>
public sealed record WorkspaceServer(string Host, long ComputerId);

/// <summary>
/// v1.10 practice exercise on the Agent (docs/01 0x0090–0x0093, docs/04 §15). One running exercise per machine.
/// Thread-safe: every public call may come from the TCP reader thread; the disk / network work runs on the thread pool
/// and is serialised (one prepare / submit at a time). <see cref="Changed"/> is raised on a background thread – the UI
/// marshals it (BeginInvoke / Post). Never blocks the caller beyond taking a short lock.
/// </summary>
public sealed class WorkspaceManager : IDisposable
{
    /// <summary>Download: 3 attempts in total (docs/04 §15), waits between them.</summary>
    public static readonly IReadOnlyList<TimeSpan> DownloadRetryDelays = [TimeSpan.FromSeconds(2), TimeSpan.FromSeconds(5)];

    /// <summary>Upload: 1 attempt + 3 retries after 2 s, 5 s, 10 s (docs/01 0x0091).</summary>
    public static readonly IReadOnlyList<TimeSpan> UploadRetryDelays = [TimeSpan.FromSeconds(2), TimeSpan.FromSeconds(5), TimeSpan.FromSeconds(10)];

    public const int MaxStudentCodeLength = 20;
    public const int MaxStudentNameLength = 100;

    private readonly IWorkspaceHttp _http;
    private readonly Func<WorkspaceStatusPayload, Task> _sendStatus;
    private readonly Func<WorkspaceServer?> _server;
    private readonly Func<string> _desktop;
    private readonly string _tempFolder;
    private readonly Func<DateTimeOffset> _clock;
    private readonly Func<TimeSpan, CancellationToken, Task> _delay;
    private readonly SemaphoreSlim _ops = new(1, 1);
    private readonly object _gate = new();
    private Session? _current;
    private volatile StudentFields _student = new(string.Empty, string.Empty);
    private bool _disposed;

    /// <param name="sendStatus">Sends WORKSPACE_STATUS (the client's write lock is inside).</param>
    /// <param name="server">Current HTTP host + computerId; null while unknown.</param>
    /// <param name="desktop">Desktop folder (tests: a temp directory); the work folders live in <c>&lt;desktop&gt;\BaiTap</c>.</param>
    /// <param name="tempFolder">Where the downloaded starter / built submission zip are staged (deleted afterwards).</param>
    public WorkspaceManager(IWorkspaceHttp http, Func<WorkspaceStatusPayload, Task> sendStatus, Func<WorkspaceServer?> server,
        Func<string> desktop, string? tempFolder = null, Func<DateTimeOffset>? clock = null,
        Func<TimeSpan, CancellationToken, Task>? delay = null)
    {
        _http = http ?? throw new ArgumentNullException(nameof(http));
        _sendStatus = sendStatus ?? throw new ArgumentNullException(nameof(sendStatus));
        _server = server ?? throw new ArgumentNullException(nameof(server));
        _desktop = desktop ?? throw new ArgumentNullException(nameof(desktop));
        _tempFolder = tempFolder ?? Path.GetTempPath();
        _clock = clock ?? (() => DateTimeOffset.Now);
        _delay = delay ?? ((t, ct) => Task.Delay(t, ct));
    }

    /// <summary>Raised (background thread) after every change; null = no exercise any more (close the timer).</summary>
    public event Action<WorkspaceView?>? Changed;

    public WorkspaceView? Current
    {
        get
        {
            lock (_gate)
            {
                return _current?.ToView();
            }
        }
    }

    /// <summary>Mã / Họ tên typed (or prefilled) in the timer window; used for X-Student-Code / X-Student-Name.</summary>
    public void SetStudent(string? code, string? name) => _student = new StudentFields(
        Core.StudentStatus.Clean(code, MaxStudentCodeLength), Core.StudentStatus.Clean(name, MaxStudentNameLength));

    public (string Code, string Name) Student => (_student.Code, _student.Name);

    /// <summary>The upload headers: UTF-8 URL-encoded, empty when the student typed nothing (docs/03 §15.6).</summary>
    public static IReadOnlyList<KeyValuePair<string, string>> BuildStudentHeaders(string? code, string? name) =>
    [
        new("X-Student-Code", Uri.EscapeDataString(Core.StudentStatus.Clean(code, MaxStudentCodeLength))),
        new("X-Student-Name", Uri.EscapeDataString(Core.StudentStatus.Clean(name, MaxStudentNameLength))),
    ];

    // =====================================================================
    // WORKSPACE_START
    // =====================================================================

    /// <summary>
    /// <c>WORKSPACE_START</c>: a new exercise replaces the old one (its timer closes, its folder stays); the same
    /// <c>workspaceId</c> again only updates title / deadline (never extracts again over the student's work), retries a
    /// failed download and, with <c>collecting:true</c>, submits.
    /// </summary>
    public Task StartAsync(WorkspaceStartPayload? payload)
    {
        WorkspaceAssignment? a = WorkspaceAssignment.FromPayload(payload, _clock(), out string? error);
        if (a == null)
        {
            Log.Warn($"WORKSPACE_START ignored: {error}");
            if (payload?.WorkspaceId is > 0)
            {
                return SendStatusAsync(WorkspaceStatusPayload.Create(payload.WorkspaceId.Value,
                    WorkspaceStatusPayload.DownloadFailed, $"Lệnh phát bài không hợp lệ: {error}", null));
            }

            return Task.CompletedTask;
        }

        Session session;
        lock (_gate)
        {
            if (_disposed)
            {
                return Task.CompletedTask;
            }

            if (_current != null && _current.Assignment.WorkspaceId == a.WorkspaceId)
            {
                session = _current;
                session.Assignment = a; // extension / reconnect: new deadline, same folder
                Log.Info($"WORKSPACE_START #{a.WorkspaceId} again (deadline {a.Deadline:HH:mm:ss}, collecting={a.Collecting})");
            }
            else
            {
                if (_current != null)
                {
                    Log.Info($"Workspace #{_current.Assignment.WorkspaceId} replaced by #{a.WorkspaceId} (folder kept)");
                    _current.Cts.Cancel();
                }

                session = new Session(a);
                _current = session;
                Log.Info($"WORKSPACE_START #{a.WorkspaceId} '{a.Title}' folder '{a.FolderName}' deadline {a.Deadline:HH:mm:ss}");
            }
        }

        RaiseChanged();
        return RunSerializedAsync(session, async ct =>
        {
            await PrepareAsync(session, ct).ConfigureAwait(false);
            if (session.Assignment.Collecting && session.Phase != WorkspacePhase.Submitting)
            {
                Log.Info($"Workspace #{session.Assignment.WorkspaceId}: collecting=true → submitting now");
                await SubmitAsync(session, ct).ConfigureAwait(false);
            }
        });
    }

    // =====================================================================
    // WORKSPACE_COLLECT / WORKSPACE_END
    // =====================================================================

    /// <summary><c>WORKSPACE_COLLECT</c>: zip + upload the work folder (again on "Thu lại"). Another id → ignored.</summary>
    public Task CollectAsync(long workspaceId)
    {
        Session? session;
        lock (_gate)
        {
            session = _current?.Assignment.WorkspaceId == workspaceId ? _current : null;
        }

        if (session == null)
        {
            Log.Warn($"WORKSPACE_COLLECT #{workspaceId} ignored: not the running exercise");
            return Task.CompletedTask;
        }

        Log.Info($"WORKSPACE_COLLECT #{workspaceId}");
        return RunSerializedAsync(session, ct => SubmitAsync(session, ct));
    }

    /// <summary><c>WORKSPACE_END</c>: forget the exercise (timer closes); the folder is never deleted.</summary>
    public bool End(long workspaceId)
    {
        lock (_gate)
        {
            if (_current?.Assignment.WorkspaceId != workspaceId)
            {
                Log.Info($"WORKSPACE_END #{workspaceId} ignored: not the running exercise");
                return false;
            }

            _current.Cts.Cancel();
            _current = null;
        }

        Log.Info($"WORKSPACE_END #{workspaceId}: timer closed, folder kept");
        RaiseChanged();
        return true;
    }

    // =====================================================================
    // Work (thread pool, serialised)
    // =====================================================================

    private async Task RunSerializedAsync(Session session, Func<CancellationToken, Task> work)
    {
        CancellationToken ct = session.Cts.Token;
        try
        {
            await _ops.WaitAsync(ct).ConfigureAwait(false);
        }
        catch (OperationCanceledException)
        {
            return;
        }
        catch (ObjectDisposedException)
        {
            return;
        }

        try
        {
            if (!IsCurrent(session) || ct.IsCancellationRequested)
            {
                return;
            }

            await work(ct).ConfigureAwait(false);
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested)
        {
            Log.Info($"Workspace #{session.Assignment.WorkspaceId}: work cancelled (ended / replaced)");
        }
        catch (Exception ex)
        {
            Log.Error($"Workspace #{session.Assignment.WorkspaceId}: unexpected failure", ex);
        }
        finally
        {
            try
            {
                _ops.Release();
            }
            catch (ObjectDisposedException)
            {
                // disposed meanwhile
            }
        }
    }

    private bool IsCurrent(Session session)
    {
        lock (_gate)
        {
            return ReferenceEquals(_current, session);
        }
    }

    private async Task PrepareAsync(Session session, CancellationToken ct)
    {
        WorkspaceAssignment a = session.Assignment;
        if (session.Phase is not (WorkspacePhase.Preparing or WorkspacePhase.DownloadFailed)
            && session.Folder != null && Directory.Exists(session.Folder))
        {
            // Same exercise again: keep the student's work. Re-confirm READY (lost while offline, server restarted…).
            if (session.Phase == WorkspacePhase.Ready)
            {
                await SendStatusAsync(WorkspaceStatusPayload.Create(a.WorkspaceId, WorkspaceStatusPayload.Ready, null, session.Folder)).ConfigureAwait(false);
            }

            return;
        }

        Update(session, WorkspacePhase.Preparing, null);
        string? stagedZip = null;
        try
        {
            string parent = WorkspaceFiles.ParentFolder(_desktop());
            Directory.CreateDirectory(parent);
            WorkspaceFolder folder = WorkspaceFiles.ResolveFolder(parent, a.FolderName, a.WorkspaceId);
            session.Folder = folder.Path;
            if (folder.AlreadyPrepared)
            {
                Log.Info($"Workspace #{a.WorkspaceId}: folder '{folder.Path}' already prepared – not extracted again");
            }
            else
            {
                stagedZip = await DownloadAsync(session, ct).ConfigureAwait(false);
                ExtractResult r = WorkspaceFiles.SafeExtract(stagedZip, folder.Path);
                WorkspaceFiles.WriteMarker(folder.Path, a.WorkspaceId);
                Log.Info($"Workspace #{a.WorkspaceId}: extracted {r.Extracted} file(s) to '{folder.Path}'" +
                         (r.SkippedUnsafe > 0 ? $", {r.SkippedUnsafe} unsafe entr(y/ies) skipped" : string.Empty) +
                         (r.SkippedExisting > 0 ? $", {r.SkippedExisting} existing file(s) kept" : string.Empty));
            }

            Update(session, WorkspacePhase.Ready, null);
            await SendStatusAsync(WorkspaceStatusPayload.Create(a.WorkspaceId, WorkspaceStatusPayload.Ready, null, session.Folder)).ConfigureAwait(false);
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested)
        {
            throw;
        }
        catch (Exception ex)
        {
            string detail = DescribeDownloadError(ex);
            Log.Warn($"Workspace #{a.WorkspaceId}: DOWNLOAD_FAILED – {detail}", ex is WorkspaceHttpException ? null : ex);
            Update(session, WorkspacePhase.DownloadFailed, detail);
            await SendStatusAsync(WorkspaceStatusPayload.Create(a.WorkspaceId, WorkspaceStatusPayload.DownloadFailed, detail, session.Folder)).ConfigureAwait(false);
        }
        finally
        {
            TryDelete(stagedZip);
        }
    }

    /// <summary>Downloads the starter to a temp file and checks its sha256; 3 attempts. Returns the temp file path.</summary>
    private async Task<string> DownloadAsync(Session session, CancellationToken ct)
    {
        WorkspaceAssignment a = session.Assignment;
        WorkspaceServer server = _server() ?? throw new InvalidOperationException("Chưa kết nối máy chủ (chưa có địa chỉ / mã máy)");
        Uri url = a.DownloadUrl(server.Host, server.ComputerId);
        Exception? last = null;
        for (int attempt = 0; attempt <= DownloadRetryDelays.Count; attempt++)
        {
            if (attempt > 0)
            {
                await _delay(DownloadRetryDelays[attempt - 1], ct).ConfigureAwait(false);
            }

            string file = StagingFile(a.WorkspaceId, "starter");
            try
            {
                await using (var fs = new FileStream(file, FileMode.CreateNew, FileAccess.ReadWrite, FileShare.None))
                {
                    await _http.DownloadAsync(url, fs, WorkspaceFiles.MaxStarterBytes, ct).ConfigureAwait(false);
                    if (a.Sha256 != null)
                    {
                        fs.Position = 0;
                        string hash = Convert.ToHexString(await SHA256.HashDataAsync(fs, ct).ConfigureAwait(false)).ToLowerInvariant();
                        if (hash != a.Sha256)
                        {
                            throw new InvalidDataException("Sai mã kiểm tra sha256 của file đề");
                        }
                    }
                }

                return file;
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested)
            {
                TryDelete(file);
                throw;
            }
            catch (Exception ex) when (ex is WorkspaceHttpException or InvalidDataException or IOException)
            {
                TryDelete(file);
                last = ex;
                Log.Warn($"Workspace #{a.WorkspaceId}: download attempt {attempt + 1} failed – {ex.Message}");
                if (ex is WorkspaceHttpException { Retryable: false })
                {
                    break;
                }
            }
        }

        throw last ?? new IOException("Tải file đề thất bại");
    }

    private async Task SubmitAsync(Session session, CancellationToken ct)
    {
        WorkspaceAssignment a = session.Assignment;
        Update(session, WorkspacePhase.Submitting, null);
        string? zipFile = null;
        try
        {
            if (session.Folder == null || !Directory.Exists(session.Folder))
            {
                throw new WorkspaceLimitException("Chưa có thư mục bài làm trên máy");
            }

            WorkspaceServer server = _server() ?? throw new InvalidOperationException("Chưa kết nối máy chủ (chưa có địa chỉ / mã máy)");
            zipFile = StagingFile(a.WorkspaceId, "submission");
            CollectResult collected;
            await using (var fs = new FileStream(zipFile, FileMode.CreateNew, FileAccess.ReadWrite, FileShare.None))
            {
                collected = WorkspaceFiles.BuildSubmissionZip(session.Folder, fs);
                if (fs.Length > WorkspaceFiles.MaxSubmissionBytes)
                {
                    throw new WorkspaceLimitException($"Bài nộp vượt {WorkspaceFiles.MaxSubmissionBytes / (1024 * 1024)} MB");
                }
            }

            StudentFields who = _student;
            IReadOnlyList<KeyValuePair<string, string>> headers = BuildStudentHeaders(who.Code, who.Name);
            await UploadWithRetryAsync(a, server, zipFile, headers, ct).ConfigureAwait(false);

            string? detail = SkippedDetail(collected.SkippedLocked);
            Log.Info($"Workspace #{a.WorkspaceId}: SUBMITTED {collected.Files} file(s), {collected.Bytes} B" +
                     (detail != null ? $" ({detail})" : string.Empty));
            Update(session, WorkspacePhase.Submitted, detail, _clock());
            await SendStatusAsync(WorkspaceStatusPayload.Create(a.WorkspaceId, WorkspaceStatusPayload.Submitted, detail, session.Folder)).ConfigureAwait(false);
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested)
        {
            throw;
        }
        catch (Exception ex)
        {
            string detail = DescribeSubmitError(ex);
            Log.Warn($"Workspace #{a.WorkspaceId}: SUBMIT_FAILED – {detail}", ex is WorkspaceHttpException or WorkspaceLimitException ? null : ex);
            Update(session, WorkspacePhase.SubmitFailed, detail);
            await SendStatusAsync(WorkspaceStatusPayload.Create(a.WorkspaceId, WorkspaceStatusPayload.SubmitFailed, detail, session.Folder)).ConfigureAwait(false);
        }
        finally
        {
            TryDelete(zipFile);
        }
    }

    private async Task UploadWithRetryAsync(WorkspaceAssignment a, WorkspaceServer server, string zipFile,
        IReadOnlyList<KeyValuePair<string, string>> headers, CancellationToken ct)
    {
        Uri url = a.UploadUrl(server.Host, server.ComputerId);
        for (int attempt = 0; ; attempt++)
        {
            try
            {
                await using var zip = new FileStream(zipFile, FileMode.Open, FileAccess.Read, FileShare.Read);
                await _http.UploadAsync(url, zip, headers, ct).ConfigureAwait(false);
                return;
            }
            catch (WorkspaceHttpException ex) when (ex.Retryable && attempt < UploadRetryDelays.Count && !ct.IsCancellationRequested)
            {
                Log.Warn($"Workspace #{a.WorkspaceId}: upload attempt {attempt + 1} failed – {ex.Message}; retry in {UploadRetryDelays[attempt].TotalSeconds:0} s");
                await _delay(UploadRetryDelays[attempt], ct).ConfigureAwait(false);
            }
        }
    }

    internal static string? SkippedDetail(IReadOnlyList<string> skipped)
        => skipped.Count == 0 ? null : $"Bỏ qua {skipped.Count} file đang bị khóa: {string.Join(", ", skipped.Take(5))}" +
                                       (skipped.Count > 5 ? ", …" : string.Empty);

    private static string DescribeDownloadError(Exception ex) => ex switch
    {
        WorkspaceHttpException { StatusCode: System.Net.HttpStatusCode.Forbidden } => "Máy chủ từ chối tải đề (403 – sai token / máy không thuộc phòng)",
        WorkspaceHttpException h => $"Tải file đề thất bại: {h.Message}",
        InvalidDataException d => $"File đề không hợp lệ: {d.Message}",
        _ => $"Lỗi chuẩn bị bài tập: {ex.Message}",
    };

    private static string DescribeSubmitError(Exception ex) => ex switch
    {
        WorkspaceLimitException l => l.Message,
        WorkspaceHttpException { StatusCode: System.Net.HttpStatusCode.RequestEntityTooLarge } => "Bài nộp quá lớn (413)",
        WorkspaceHttpException { StatusCode: System.Net.HttpStatusCode.Conflict } => "Bài tập đã đóng (409)",
        WorkspaceHttpException { StatusCode: System.Net.HttpStatusCode.Forbidden } => "Máy chủ từ chối bài nộp (403)",
        WorkspaceHttpException h => $"Tải bài lên thất bại: {h.Message}",
        _ => $"Lỗi nộp bài: {ex.Message}",
    };

    private string StagingFile(long workspaceId, string kind)
    {
        Directory.CreateDirectory(_tempFolder);
        return Path.Combine(_tempFolder, string.Create(CultureInfo.InvariantCulture,
            $"labmaster-ws-{workspaceId}-{kind}-{Guid.NewGuid():N}.zip"));
    }

    private static void TryDelete(string? file)
    {
        if (file == null)
        {
            return;
        }

        try
        {
            File.Delete(file);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            Log.Warn($"Could not delete staging file '{file}'", ex);
        }
    }

    private void Update(Session session, WorkspacePhase phase, string? detail, DateTimeOffset? submittedAt = null)
    {
        lock (_gate)
        {
            session.Phase = phase;
            session.Detail = detail;
            if (submittedAt != null)
            {
                session.SubmittedAt = submittedAt;
            }
        }

        if (IsCurrent(session))
        {
            RaiseChanged();
        }
    }

    private async Task SendStatusAsync(WorkspaceStatusPayload status)
    {
        try
        {
            await _sendStatus(status).ConfigureAwait(false);
        }
        catch (Exception ex)
        {
            Log.Warn($"WORKSPACE_STATUS {status.State} not sent", ex);
        }
    }

    private void RaiseChanged()
    {
        WorkspaceView? view = Current;
        try
        {
            Changed?.Invoke(view);
        }
        catch (Exception ex)
        {
            Log.Error("Workspace Changed handler failed", ex);
        }
    }

    public void Dispose()
    {
        lock (_gate)
        {
            if (_disposed)
            {
                return;
            }

            _disposed = true;
            _current?.Cts.Cancel();
            _current = null;
        }
    }

    private sealed record StudentFields(string Code, string Name);

    private sealed class Session(WorkspaceAssignment assignment)
    {
        public WorkspaceAssignment Assignment { get; set; } = assignment;
        public string? Folder { get; set; }
        public WorkspacePhase Phase { get; set; } = WorkspacePhase.Preparing;
        public DateTimeOffset? SubmittedAt { get; set; }
        public string? Detail { get; set; }
        public CancellationTokenSource Cts { get; } = new();

        public WorkspaceView ToView() => new(Assignment.WorkspaceId, Assignment.Title, Folder, Assignment.Deadline, Phase, SubmittedAt, Detail);
    }
}
