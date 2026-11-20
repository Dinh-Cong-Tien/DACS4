using System.Timers;
using LabAgent.Logging;

namespace LabAgent.Core;

/// <summary>
/// 15-second Fail-safe watchdog (docs/07 §1, task 1.5). A <see cref="System.Timers.Timer"/> (ThreadPool) ticks every
/// second; while input-locked (locked, Kiosk or broadcast-locked, <see cref="AgentState.IsInputLocked"/>) and ≥ 15 s
/// since the last server packet it (1) lowers the hook's Blocking flag and restores the DisableTaskMgr policy
/// immediately from the timer thread and (2) POSTS (never Invoke) the state reset to the UI thread, which re-checks
/// the time first (a reconnect may have just delivered a new LOCK / START_EXAM).
/// </summary>
public sealed class FailSafeWatchdog : IDisposable
{
    public const double ThresholdSeconds = 15.0;

    /// <summary>
    /// v1.7: while input-locked the LL keyboard hook is replaced every 30 s. Windows silently drops a LL hook whose
    /// callback once exceeded LowLevelHooksTimeout without clearing our handle (<see cref="IKeyboardHook.ReinstallHook"/>),
    /// so a long exam / lock could otherwise lose Alt+Tab blocking until the next state change.
    /// </summary>
    public const long HookRefreshIntervalMs = 30_000;

    private readonly System.Timers.Timer _timer = new(1000) { AutoReset = true };
    private readonly AgentState _state;
    private readonly IKeyboardHook _hook;
    private readonly ITaskManagerPolicy? _taskManagerPolicy;
    private readonly Func<long> _lastServerPacketMs;
    private readonly Func<long> _nowMs;
    private readonly SynchronizationContext _ui;
    private readonly Action _unlockOnUiThread;
    private int _posted;
    private int _hookRetryPosted;
    private int _hookRefreshPosted;
    private long _lastHookRefreshMs = -1; // -1 = not input-locked (timer thread only)

    /// <param name="lastServerPacketMs">Monotonic ms (<see cref="Environment.TickCount64"/>) of the last server packet.</param>
    /// <param name="unlockOnUiThread">Closes Kiosk/Lock forms, clears state and calls ApplyState (UI thread).</param>
    /// <param name="nowMs">Monotonic clock; defaults to <see cref="Environment.TickCount64"/> (injectable for tests).</param>
    /// <param name="taskManagerPolicy">Released from the timer thread together with Blocking (docs/07 §1b).</param>
    public FailSafeWatchdog(AgentState state, IKeyboardHook hook, Func<long> lastServerPacketMs,
        SynchronizationContext uiContext, Action unlockOnUiThread, Func<long>? nowMs = null,
        ITaskManagerPolicy? taskManagerPolicy = null)
    {
        _taskManagerPolicy = taskManagerPolicy;
        _state = state;
        _hook = hook;
        _lastServerPacketMs = lastServerPacketMs;
        _nowMs = nowMs ?? (static () => Environment.TickCount64);
        _ui = uiContext;
        _unlockOnUiThread = unlockOnUiThread;
        _timer.Elapsed += WatchdogCheck;
    }

    public void Start() => _timer.Start();

    public void Dispose()
    {
        _timer.Stop();
        _timer.Dispose();
    }

    /// <summary>
    /// Pure rule (unit-tested): act only while input-locked (locked / Kiosk / broadcast) and ≥ 15.0 s of silence.
    /// Times are monotonic milliseconds (<see cref="Environment.TickCount64"/>), never wall-clock, so clock steps
    /// cannot skew the check.
    /// </summary>
    public static bool ShouldTrigger(bool isInputLocked, long lastServerPacketMs, long nowMs)
        => isInputLocked && ElapsedSeconds(lastServerPacketMs, nowMs) >= ThresholdSeconds;

    /// <summary>Same rule with the individual flags (broadcast-locked included).</summary>
    public static bool ShouldTrigger(bool isScreenLocked, bool isKioskModeActive, bool isBroadcastRequested,
        long lastServerPacketMs, long nowMs)
        => ShouldTrigger(isScreenLocked || isKioskModeActive || isBroadcastRequested, lastServerPacketMs, nowMs);

    /// <summary>Lock / Kiosk only (no broadcast requested).</summary>
    public static bool ShouldTrigger(bool isScreenLocked, bool isKioskModeActive, long lastServerPacketMs, long nowMs)
        => ShouldTrigger(isScreenLocked, isKioskModeActive, false, lastServerPacketMs, nowMs);

    /// <summary>Seconds between two monotonic ms readings.</summary>
    public static double ElapsedSeconds(long sinceMs, long nowMs) => (nowMs - sinceMs) / 1000.0;

    /// <summary>
    /// Pure rule (unit-tested): the hook is required (input-locked: locked / Kiosk / broadcast) but not installed →
    /// retry on the UI thread.
    /// </summary>
    public static bool ShouldRetryHook(bool isInputLocked, bool hookInstalled) => isInputLocked && !hookInstalled;

    /// <summary>Lock / Kiosk flags form of <see cref="ShouldRetryHook(bool, bool)"/>.</summary>
    public static bool ShouldRetryHook(bool isScreenLocked, bool isKioskModeActive, bool hookInstalled)
        => ShouldRetryHook(isScreenLocked || isKioskModeActive, hookInstalled);

    /// <summary>
    /// Pure rule (unit-tested): input-locked with an installed hook and ≥ <see cref="HookRefreshIntervalMs"/> since the
    /// last refresh (or since the lock began) → replace the hook.
    /// </summary>
    public static bool ShouldRefreshHook(bool isInputLocked, bool hookInstalled, long lastRefreshMs, long nowMs)
        => isInputLocked && hookInstalled && lastRefreshMs >= 0 && nowMs - lastRefreshMs >= HookRefreshIntervalMs;

    private void WatchdogCheck(object? sender, ElapsedEventArgs e) => Check();

    /// <summary>One watchdog tick (timer thread; internal so tests can drive it with a fake clock and context).</summary>
    internal void Check()
    {
        bool inputLocked = _state.IsInputLocked;
        if (ShouldTrigger(inputLocked, _lastServerPacketMs(), _nowMs()))
        {
            TriggerEmergencyFailSafeUnlock();
            return;
        }

        // v1.7: periodic hook refresh while locked (the clock starts when the lock begins).
        long now = _nowMs();
        bool installed = _hook.IsInstalled;
        if (!inputLocked || !installed)
        {
            _lastHookRefreshMs = -1;
        }
        else if (_lastHookRefreshMs < 0)
        {
            _lastHookRefreshMs = now;
        }
        else if (ShouldRefreshHook(inputLocked, installed, _lastHookRefreshMs, now)
                 && Interlocked.CompareExchange(ref _hookRefreshPosted, 1, 0) == 0)
        {
            _lastHookRefreshMs = now;
            _ui.Post(_ =>
            {
                Interlocked.Exchange(ref _hookRefreshPosted, 0);
                _state.RefreshHook(); // no-op when no longer locked / not installed
            }, null);
        }

        // SetWindowsHookEx failed earlier: retry (on the UI thread, which must own the hook). One post at a time.
        if (ShouldRetryHook(inputLocked, _hook.IsInstalled)
            && Interlocked.CompareExchange(ref _hookRetryPosted, 1, 0) == 0)
        {
            _ui.Post(_ =>
            {
                Interlocked.Exchange(ref _hookRetryPosted, 0);
                _state.UpdateHook();
            }, null);
        }
    }

    private void TriggerEmergencyFailSafeUnlock()
    {
        // 1. Keyboard usable again right now, even if the UI thread is busy; Task Manager allowed again (never throws).
        _hook.Blocking = false;
        _taskManagerPolicy?.Release();

        // 2. Everything else on the UI thread, without waiting (Post, not Invoke). One pending post at a time.
        if (Interlocked.CompareExchange(ref _posted, 1, 0) != 0)
        {
            return;
        }

        _ui.Post(_ =>
        {
            Interlocked.Exchange(ref _posted, 0);
            double elapsed = ElapsedSeconds(_lastServerPacketMs(), _nowMs());
            if (elapsed < ThresholdSeconds)
            {
                // Reconnected meanwhile: keep the new state; UpdateHook re-arms Blocking (and DisableTaskMgr) if still
                // locked / in exam / broadcasting.
                _state.ApplyState();
                return;
            }

            _unlockOnUiThread();
            Log.Warn($"FAIL-SAFE ACTIVATED: Screen unlocked due to server heartbeat timeout at {DateTime.Now:O} " +
                     $"({elapsed:0.0}s since last server packet)");
        }, null);
    }
}
