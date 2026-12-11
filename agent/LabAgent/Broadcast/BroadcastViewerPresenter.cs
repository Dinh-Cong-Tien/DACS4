using LabAgent.Core;
using LabAgent.Logging;

namespace LabAgent.Broadcast;

/// <summary>
/// The lecture viewer windows (one per display, docs/04 §11). Real implementation: <c>UI.BroadcastViewerGroup</c>;
/// tests use a fake (no real Forms). UI thread only.
/// </summary>
public interface IBroadcastViewHost
{
    bool IsOpen { get; }

    /// <summary>Builds and shows one window per display (primary: lecture image, others: dark panel), waiting state.</summary>
    void Open();

    void Close();

    /// <summary>Takes ownership of <paramref name="image"/> (disposes the previous frame).</summary>
    void ShowFrame(Image image);

    /// <summary>Shows / hides "Đang chờ hình bài giảng từ giáo viên…" (over the last frame, if any).</summary>
    void SetWaiting(bool waiting);

    /// <summary>False after a monitor / projector was plugged in or removed.</summary>
    bool CoversCurrentScreens();

    /// <summary>Re-covers the current displays (new windows shown before the old ones close; last frame kept).</summary>
    void Rebuild();

    /// <summary>Foreground went to another process (Alt+Tab is hooked, but e.g. a click through): reclaim it.</summary>
    void EnsureForeground();
}

/// <summary>
/// Show / close / waiting policy of the lecture viewer (docs/04 §0 + §11). Pure state machine around
/// <see cref="IBroadcastViewHost"/> so it is unit-testable:
/// <list type="bullet">
/// <item>shown IMMEDIATELY on BROADCAST_START (waiting state until the first frame) while
/// <see cref="AgentState.IsBroadcastLocked"/> (requested and not superseded by EXAM / LOCKED);</item>
/// <item>no frame for 5 s → waiting state over the last frame, NEVER hidden (the machine stays locked);</item>
/// <item>closed only by BROADCAST_STOP, LOCK / EXAM (priority) or the fail-safe (which clears the request).</item>
/// </list>
/// The keyboard hook is not touched here (state-driven, <see cref="AgentState.UpdateHook"/>).
/// </summary>
public sealed class BroadcastViewerPresenter
{
    public static readonly TimeSpan WaitingAfter = TimeSpan.FromSeconds(5);

    private readonly AgentState _state;
    private readonly IBroadcastViewHost _host;
    private readonly Func<DateTime> _utcNow;
    private DateTime? _lastFrameUtc;

    public BroadcastViewerPresenter(AgentState state, IBroadcastViewHost host, Func<DateTime>? utcNow = null)
    {
        _state = state ?? throw new ArgumentNullException(nameof(state));
        _host = host ?? throw new ArgumentNullException(nameof(host));
        _utcNow = utcNow ?? (static () => Core.MonotonicClock.Now); // elapsed time only (monotonic)
    }

    public bool IsShown => _host.IsOpen;

    /// <summary>UTC time of the last frame shown in the current viewer (null: none yet / viewer closed).</summary>
    public DateTime? LastFrameUtc => _lastFrameUtc;

    /// <summary>Pure rule: the viewer is shown exactly in the BROADCAST state (priority EXAM &gt; LOCKED &gt; BROADCAST).</summary>
    public static bool ShouldShow(bool isKioskModeActive, bool isScreenLocked, bool broadcastRequested)
        => broadcastRequested && !isKioskModeActive && !isScreenLocked;

    /// <summary>Pure rule: waiting overlay when no frame has arrived yet or the last one is older than 5 s.</summary>
    public static bool ShouldShowWaiting(DateTime? lastFrameUtc, DateTime nowUtc)
        => lastFrameUtc is not { } last || nowUtc - last > WaitingAfter;

    /// <summary>
    /// Applies the state (ApplyForms and the 1 s tick). Returns true when windows were built (open / rebuild), so
    /// the caller can refresh an already-installed hook (docs/04 §2 rule 7).
    /// </summary>
    public bool Update()
    {
        if (!ShouldShow(_state.IsKioskModeActive, _state.IsScreenLocked, _state.BroadcastRequested != null))
        {
            Close();
            return false;
        }

        bool built = false;
        if (!_host.IsOpen)
        {
            _lastFrameUtc = null;
            _host.Open();
            built = true;
            Log.Info("Lecture viewer shown (input locked until BROADCAST_STOP)");
        }
        else if (!_host.CoversCurrentScreens())
        {
            Log.Info("Display configuration changed during the broadcast: rebuilding lecture viewers");
            _host.Rebuild();
            built = true;
        }
        else
        {
            _host.EnsureForeground();
        }

        _host.SetWaiting(ShouldShowWaiting(_lastFrameUtc, _utcNow()));
        return built;
    }

    /// <summary>A decoded frame (UI thread). Takes ownership of <paramref name="image"/> in every case.</summary>
    public void OnFrame(Image image)
    {
        ArgumentNullException.ThrowIfNull(image);
        if (!_host.IsOpen || !ShouldShow(_state.IsKioskModeActive, _state.IsScreenLocked, _state.BroadcastRequested != null))
        {
            image.Dispose();
            return;
        }

        _host.ShowFrame(image);
        _lastFrameUtc = _utcNow();
        _host.SetWaiting(false);
    }

    /// <summary>Closes the windows if open (stop, lock / exam, fail-safe, exit).</summary>
    public void Close()
    {
        _lastFrameUtc = null;
        if (_host.IsOpen)
        {
            _host.Close();
            Log.Info("Lecture viewer closed");
        }
    }
}
