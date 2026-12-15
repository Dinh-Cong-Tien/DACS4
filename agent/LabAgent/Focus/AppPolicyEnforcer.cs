using System.Globalization;
using LabAgent.Core;
using LabAgent.Logging;
using LabAgent.Net;

namespace LabAgent.Focus;

/// <summary>
/// Focus mode ("Chế độ tập trung", docs/04 §13, opcodes <c>0x0060 APP_POLICY</c> / <c>0x0061 APP_BLOCKED</c>).
/// Every 2 s, on a <see cref="System.Threading.Timer"/> (ThreadPool – never the UI thread), lists the processes of the
/// Agent's own Windows session and closes the ones the policy forbids:
/// <list type="bullet">
/// <item>BLACKLIST: name in the list.</item>
/// <item>WHITELIST: process with a visible main window whose name is not in the list (windowless processes untouched).</item>
/// </list>
/// Protected processes (<see cref="ProtectedProcesses"/>, the Agent's own PID / name) are never touched. Reports are
/// limited to 1 <c>APP_BLOCKED</c> per process name per 10 s; the student balloon to 1 per 10 s.
/// <para>
/// Fail-safe: ≥ 15 s without any server packet (same threshold as the watchdog, checked here too because the watchdog
/// only acts while input-locked), the watchdog's fail-safe, or a new handshake → <b>suspended</b>: the policy is kept
/// but nothing is closed until a fresh <c>APP_POLICY</c> arrives (the Server re-sends it after the handshake when the
/// room's mode is not OFF). <c>OFF</c> stops the timer.
/// </para>
/// All public members are thread-safe (network thread, timer thread, UI thread).
/// </summary>
public sealed class AppPolicyEnforcer : IDisposable
{
    public static readonly TimeSpan ScanInterval = TimeSpan.FromSeconds(2);
    public const long ReportIntervalMs = 10_000;
    public const long BalloonIntervalMs = 10_000;
    public const int MaxWindowTitleLength = 200;
    public const int MaxBalloonLength = 255;

    private readonly object _gate = new();
    private readonly IProcessPlatform _platform;
    private readonly Action<AppBlockedReport> _report;
    private readonly Action<string> _balloon;
    private readonly Func<long> _lastServerPacketMs;
    private readonly Func<long> _nowMs;
    private readonly Func<DateTime> _localNow;
    private readonly int _ownPid;
    private readonly string _ownName;
    private readonly int _ownSessionId;
    private readonly bool _useTimer;
    private readonly Dictionary<string, long> _lastReportMs = new(StringComparer.Ordinal);
    private long _lastBalloonMs = long.MinValue / 4;
    private System.Threading.Timer? _timer;
    private AppPolicy _policy = AppPolicy.Off;
    private bool _suspended;
    private bool _timerRunning;
    private bool _disposed;
    private long _generation;
    private int _scanning;

    /// <param name="report">Sends <c>APP_BLOCKED</c> (fire-and-forget through the client's single write lock).</param>
    /// <param name="balloon">Shows the student balloon (the caller marshals to the UI thread with Post).</param>
    /// <param name="lastServerPacketMs">Monotonic ms of the last server packet (<see cref="AgentClient.LastServerPacketMs"/>).</param>
    /// <param name="useTimer">False in unit tests: <see cref="Scan"/> is driven by hand.</param>
    public AppPolicyEnforcer(IProcessPlatform platform, Action<AppBlockedReport> report, Action<string> balloon,
        Func<long> lastServerPacketMs, int ownPid, string ownName, int ownSessionId,
        Func<long>? nowMs = null, Func<DateTime>? localNow = null, bool useTimer = true)
    {
        _platform = platform ?? throw new ArgumentNullException(nameof(platform));
        _report = report ?? throw new ArgumentNullException(nameof(report));
        _balloon = balloon ?? throw new ArgumentNullException(nameof(balloon));
        _lastServerPacketMs = lastServerPacketMs ?? throw new ArgumentNullException(nameof(lastServerPacketMs));
        _ownPid = ownPid;
        _ownName = ProtectedProcesses.StripExe(ownName ?? string.Empty);
        _ownSessionId = ownSessionId;
        _nowMs = nowMs ?? (static () => Environment.TickCount64);
        _localNow = localNow ?? (static () => DateTime.Now);
        _useTimer = useTimer;
    }

    public AppPolicy Policy
    {
        get
        {
            lock (_gate)
            {
                return _policy;
            }
        }
    }

    /// <summary>Policy kept but not enforced (fail-safe / new connection) until a fresh <c>APP_POLICY</c>.</summary>
    public bool Suspended
    {
        get
        {
            lock (_gate)
            {
                return _suspended;
            }
        }
    }

    public bool IsEnforcing
    {
        get
        {
            lock (_gate)
            {
                return EnforcingLocked();
            }
        }
    }

    /// <summary>The 2 s scan timer is armed (only while enforcing).</summary>
    public bool TimerRunning
    {
        get
        {
            lock (_gate)
            {
                return _timerRunning;
            }
        }
    }

    /// <summary>A fresh <c>APP_POLICY</c> (replaces the previous one entirely and lifts a suspension). Any thread.</summary>
    public void Apply(AppPolicy policy)
    {
        ArgumentNullException.ThrowIfNull(policy);
        lock (_gate)
        {
            if (_disposed)
            {
                return;
            }

            _policy = policy;
            _suspended = false;
            _generation++;
            UpdateTimerLocked();
        }

        Log.Info($"Focus mode: APP_POLICY {policy}" + (policy.Message != null ? $", message {policy.Message.Length} chars" : string.Empty));
    }

    /// <summary>Stop enforcing but keep the policy until a fresh <c>APP_POLICY</c>. Any thread; idempotent.</summary>
    public void Suspend(string reason)
    {
        bool changed;
        lock (_gate)
        {
            changed = !_suspended && _policy.Mode != AppPolicyMode.Off;
            _suspended = true;
            _generation++;
            UpdateTimerLocked();
        }

        if (changed)
        {
            Log.Warn($"Focus mode suspended ({reason}): no application is closed until a new APP_POLICY arrives");
        }
    }

    /// <summary>
    /// Handshake accepted on a new connection (call synchronously from the <c>Connected</c> event, before the reader
    /// loop dispatches the packets the Server sends right after the handshake). The Server re-sends <c>APP_POLICY</c>
    /// when the room's mode is not OFF; if it was turned OFF meanwhile nothing comes and the old policy must not
    /// survive the reconnect.
    /// </summary>
    public void OnNewConnection() => Suspend("new connection, waiting for the server's policy");

    /// <summary>Decision with the current policy (false while suspended / OFF). Pure apart from reading the state.</summary>
    public bool ShouldKill(string name, bool hasVisibleWindow, int pid)
    {
        AppPolicy policy;
        bool lockdown;
        lock (_gate)
        {
            if (!EnforcingLocked())
            {
                return false;
            }

            policy = EffectiveLocked();
            lockdown = _examLockdown;
        }

        return lockdown ? DecideLockdown(name, pid, _ownPid, _ownName) : Decide(policy, name, hasVisibleWindow, pid, _ownPid, _ownName);
    }

    /// <summary>
    /// Pure rule (unit-tested). <paramref name="name"/> is the executable name with or without <c>.exe</c>, any case.
    /// Protected processes and the Agent itself are never killed; OFF never kills.
    /// </summary>
    public static bool Decide(AppPolicy policy, string name, bool hasVisibleWindow, int pid, int ownPid, string? ownName)
    {
        if (policy.Mode == AppPolicyMode.Off || string.IsNullOrWhiteSpace(name)
            || ProtectedProcesses.IsProtected(name, pid, ownPid, ownName))
        {
            return false;
        }

        string exe = ProtectedProcesses.StripExe(name).ToLowerInvariant() + ".exe";
        return policy.Mode switch
        {
            AppPolicyMode.Blacklist => policy.Processes.Contains(exe),
            AppPolicyMode.Whitelist => hasVisibleWindow && !policy.Processes.Contains(exe),
            _ => false,
        };
    }

    /// <summary>
    /// v1.8.9 (pure): khi đang thi tắt MỌI tiến trình trong phiên của người dùng (có cửa sổ hay chạy ngầm, đổi tên cũng
    /// vậy) trừ tiến trình hệ thống, Agent và danh sách cho phép của <see cref="ExamLockdownPolicy"/> (bộ gõ, cửa sổ lệnh).
    /// </summary>
    public static bool DecideLockdown(string name, int pid, int ownPid, string? ownName)
    {
        if (string.IsNullOrWhiteSpace(name) || ProtectedProcesses.IsProtected(name, pid, ownPid, ownName))
        {
            return false;
        }

        string exe = ProtectedProcesses.StripExe(name).ToLowerInvariant() + ".exe";
        return !ExamLockdownPolicy.Processes.Contains(exe);
    }

    /// <summary>Pure rule: 1 report per name per 10 s (monotonic ms).</summary>
    public static bool IsDue(long lastMs, long nowMs, long intervalMs) => nowMs - lastMs >= intervalMs;

    /// <summary>"Ứng dụng zalo.exe bị chặn trong <session>." + the manager's message, ≤ 255 chars (balloon limit).</summary>
    public static string BalloonText(string processName, string? message)
    {
        string text = $"Ứng dụng {processName} bị chặn trong {AgentTerms.Current.Session}.";
        if (!string.IsNullOrWhiteSpace(message))
        {
            text += "\n" + message;
        }

        return text.Length <= MaxBalloonLength ? text : text[..(MaxBalloonLength - 1)] + "…";
    }

    /// <summary>
    /// One enforcement pass (timer thread; internal-visible for tests). Returns the number of kill attempts.
    /// Never throws.
    /// </summary>
    public int Scan()
    {
        if (Interlocked.CompareExchange(ref _scanning, 1, 0) != 0)
        {
            return 0; // previous pass still running (slow process enumeration): skip this tick
        }

        try
        {
            return ScanCore();
        }
        catch (Exception ex)
        {
            Log.Error("Focus mode scan failed", ex);
            return 0;
        }
        finally
        {
            Interlocked.Exchange(ref _scanning, 0);
        }
    }

    private int ScanCore()
    {
        AppPolicy policy;
        bool lockdown;
        long generation;
        lock (_gate)
        {
            if (!EnforcingLocked())
            {
                return 0;
            }

            policy = EffectiveLocked();
            lockdown = _examLockdown;
            generation = _generation;
        }

        if (FailSafeWatchdog.ElapsedSeconds(_lastServerPacketMs(), _nowMs()) >= FailSafeWatchdog.ThresholdSeconds)
        {
            Suspend($"fail-safe: no server packet for ≥ {FailSafeWatchdog.ThresholdSeconds:0} s");
            return 0;
        }

        IReadOnlyDictionary<int, string>? windows = policy.Mode == AppPolicyMode.Whitelist ? _platform.VisibleMainWindows() : null;
        var targets = new List<ProcessEntry>();
        foreach (ProcessEntry p in _platform.ListProcesses())
        {
            if (p.SessionId != _ownSessionId)
            {
                continue; // other users' sessions and services (session 0) are never touched
            }

            bool visible = windows?.ContainsKey(p.Pid) ?? false;
            bool kill = lockdown ? !p.SystemComponent && DecideLockdown(p.Name, p.Pid, _ownPid, _ownName) : Decide(policy, p.Name, visible, p.Pid, _ownPid, _ownName);
            if (kill)
            {
                targets.Add(p);
            }
        }

        if (targets.Count == 0)
        {
            return 0;
        }

        windows ??= _platform.VisibleMainWindows(); // BLACKLIST: window titles only for the report
        int attempts = 0;
        foreach (ProcessEntry p in targets)
        {
            lock (_gate)
            {
                if (_disposed || generation != _generation || !EnforcingLocked())
                {
                    break; // policy changed / suspended / OFF while scanning
                }
            }

            attempts++;
            KillOutcome outcome = _platform.Kill(p.Pid, p.Name);
            if (outcome.Status == KillStatus.Gone)
            {
                continue;
            }

            HandleOutcome(policy, p, windows.TryGetValue(p.Pid, out string? title) ? title : string.Empty, outcome);
        }

        return attempts;
    }

    private void HandleOutcome(AppPolicy policy, ProcessEntry p, string title, KillOutcome outcome)
    {
        long now = _nowMs();
        bool report;
        bool balloon = false;
        lock (_gate)
        {
            report = !_lastReportMs.TryGetValue(p.Name, out long last) || IsDue(last, now, ReportIntervalMs);
            if (report)
            {
                _lastReportMs[p.Name] = now;
                PruneLocked(now);
            }

            if (outcome.Status == KillStatus.Killed && IsDue(_lastBalloonMs, now, BalloonIntervalMs))
            {
                _lastBalloonMs = now;
                balloon = true;
            }
        }

        if (!report)
        {
            return; // still killed every pass, reported at most once per 10 s per name
        }

        bool killed = outcome.Status == KillStatus.Killed;
        if (killed)
        {
            Log.Info($"Focus mode: closed {p.Name} ({p.Pid}, {policy.Mode.ToString().ToUpperInvariant()})");
        }
        else
        {
            Log.Warn($"Focus mode: could not close {p.Name} ({p.Pid}): {outcome.Error}");
        }

        var dto = new AppBlockedReport(
            p.Name,
            Truncate(title, MaxWindowTitleLength),
            killed ? AppBlockedReport.Killed : AppBlockedReport.Failed,
            killed ? null : Truncate(string.IsNullOrWhiteSpace(outcome.Error) ? "Không rõ lỗi" : outcome.Error!, 200),
            _localNow().ToString("yyyy-MM-dd'T'HH:mm:ss", CultureInfo.InvariantCulture));
        SafeInvoke(() => _report(dto), "APP_BLOCKED report");

        if (balloon)
        {
            string text = BalloonText(p.Name, policy.Message);
            SafeInvoke(() => _balloon(text), "focus balloon");
        }
    }

    public void Dispose()
    {
        System.Threading.Timer? timer;
        lock (_gate)
        {
            if (_disposed)
            {
                return;
            }

            _disposed = true;
            _timerRunning = false;
            timer = _timer;
            _timer = null;
        }

        timer?.Dispose();
    }

    private bool EnforcingLocked() => !_disposed && (_examLockdown || (!_suspended && _policy.Mode != AppPolicyMode.Off));

    /// <summary>Chính sách đang áp: khi đang thi = khóa mọi ứng dụng có cửa sổ (trừ bộ gõ); ngược lại = chính sách phòng.</summary>
    private AppPolicy EffectiveLocked() => _examLockdown ? ExamLockdownPolicy : _policy;

    private bool _examLockdown;

    /// <summary>
    /// v1.8.9 thi nghiêm ngặt (docs/04 §3a): đang làm bài → đóng MỌI ứng dụng có cửa sổ (UltraViewer, TeamViewer, AnyDesk,
    /// Zalo, Discord, trình duyệt…) trừ tiến trình hệ thống, Agent và bộ gõ tiếng Việt; quét mỗi 2 s tới khi nộp bài.
    /// Không phụ thuộc chính sách phòng / trạng thái tạm ngưng; Fail-safe (mất Server ≥ 15 s) vẫn dừng đóng ứng dụng.
    /// </summary>
    public static readonly AppPolicy ExamLockdownPolicy = new(AppPolicyMode.Whitelist,
        // bộ gõ tiếng Việt + cửa sổ dòng lệnh: Agent chạy bằng run_agent.bat sẽ TỰ TẮT khi cửa sổ lệnh cha bị đóng
        // (ParentProcessMonitor) – vẫn an toàn vì bài thi luôn nằm trên cùng, bàn phím đã khóa, thao tác "tiêm" bị chặn.
        new[] { "unikey.exe", "unikeynt.exe", "unikey64.exe", "evkey.exe", "evkey64.exe", "evkey32.exe",
                "cmd.exe", "powershell.exe", "pwsh.exe", "windowsterminal.exe", "openconsole.exe" },
        "Đang làm bài kiểm tra: mọi ứng dụng khác bị đóng cho tới khi nộp bài.");

    public bool ExamLockdown
    {
        get { lock (_gate) { return _examLockdown; } }
    }

    /// <summary>Bật / tắt khóa ứng dụng khi thi (AgentController gọi theo trạng thái Kiosk). Any thread; idempotent.</summary>
    public void SetExamLockdown(bool on)
    {
        bool changed;
        lock (_gate)
        {
            if (_disposed) return;
            changed = _examLockdown != on;
            _examLockdown = on;
            _generation++;
            UpdateTimerLocked();
        }

        if (changed)
        {
            Log.Info(on ? "Exam lockdown: closing every windowed application until the exam ends" : "Exam lockdown ended: room policy restored");
        }
    }

    private void UpdateTimerLocked()
    {
        bool run = EnforcingLocked();
        if (run == _timerRunning)
        {
            return;
        }

        _timerRunning = run;
        if (!_useTimer)
        {
            return;
        }

        if (run)
        {
            // First pass right away (on the ThreadPool, not on the caller's thread), then every 2 s.
            _timer ??= new System.Threading.Timer(_ => Scan(), null, Timeout.Infinite, Timeout.Infinite);
            _timer.Change(TimeSpan.Zero, ScanInterval);
        }
        else
        {
            _timer?.Change(Timeout.Infinite, Timeout.Infinite);
        }
    }

    /// <summary>Keeps the rate-limit table small (names not seen for a minute are forgotten).</summary>
    private void PruneLocked(long now)
    {
        if (_lastReportMs.Count < 64)
        {
            return;
        }

        foreach (string key in _lastReportMs.Where(kv => now - kv.Value > 60_000).Select(kv => kv.Key).ToList())
        {
            _lastReportMs.Remove(key);
        }
    }

    private static string Truncate(string text, int max)
    {
        if (text.Length <= max)
        {
            return text;
        }

        int cut = max;
        if (char.IsHighSurrogate(text[cut - 1]))
        {
            cut--;
        }

        return text[..cut];
    }

    private static void SafeInvoke(Action action, string what)
    {
        try
        {
            action();
        }
        catch (Exception ex)
        {
            Log.Warn($"Focus mode: {what} failed", ex);
        }
    }
}
