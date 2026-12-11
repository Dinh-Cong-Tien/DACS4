namespace LabAgent.Remote;

/// <summary>Immutable view of the governor (no allocation): effective level + its inputs.</summary>
public readonly record struct RemoteQualityState(RemoteQualityMode Mode, int Level, int ServerLevel, int LocalLevel);

/// <summary>
/// v1.18 (docs/04 §5.3, contract §4): agent-side quality governor. Pure — every time is passed in by the caller
/// (monotonic ms, <see cref="Environment.TickCount64"/> in production). Thread-safe through one tiny lock:
/// the network thread writes the Server's mode/level (<see cref="SetServer"/>), the capture thread records frames and
/// reads <see cref="Snapshot"/>; nothing here blocks or allocates.
/// <list type="bullet">
/// <item>The upstream of the workstation is invisible to the Server: a slow link shows up as a long
/// <c>stream.Write</c> (writeMs measured around the sink) or as dropped frames (write lock still busy).</item>
/// <item>Window 2 s; fewer than 4 frames (sent + dropped) → no conclusion (static screen).</item>
/// <item>Bad: avg writeMs ≥ 70 or drop ratio ≥ 0.3 → localLevel + 1 (≤ 4). Good: avg ≤ 20 and drop ratio ≤ 0.05 →
/// one more good window; 3 in a row → localLevel − 1 (≥ 0). Anything else resets the good streak.</item>
/// <item>v1.19 hold-down (same rule as the Server's RemoteQualityController): a Bad window at level L remembers L as
/// failed for 60 s; stepping back up INTO a recently failed level needs 8 good windows instead of 3. Without it an uplink
/// that sustains level 2 but not 1 oscillated 2 → 1 → 2 every ≈ 8 s forever (resize + keyframe + REMOTE_INFO each time).</item>
/// <item>Effective level: AUTO → max(serverLevel, localLevel); HIGH / BALANCED / LOW → the Server's level.</item>
/// </list>
/// </summary>
public sealed class RemoteQualityGovernor
{
    public const int WindowMs = 2000;
    public const int MinFramesPerWindow = 4;
    public const double BadWriteMs = 70;
    public const double GoodWriteMs = 20;
    public const double BadDropRatio = 0.3;
    public const double GoodDropRatio = 0.05;
    public const int GoodWindowsToStepUp = 3;
    public const int GoodWindowsAfterFailure = 8;
    public const long FailMemoryMs = 60_000;

    /// <summary>A REMOTE_QUALITY received at most this long before a new stream session applies to it.</summary>
    public const long RememberMs = 5000;

    private readonly object _lock = new();
    private RemoteQualityMode _mode = RemoteQualityMode.Auto;
    private int _serverLevel;
    private long _serverAtMs;
    private bool _serverReceived;

    private int _localLevel;
    private int _goodWindows;
    private readonly long[] _failedAtMs = NewFailedAt();

    private static long[] NewFailedAt()
    {
        long[] a = new long[RemoteQualityProfile.MaxLevel + 1];
        Array.Fill(a, long.MinValue);
        return a;
    }
    private long _windowStartMs;
    private int _sent;
    private int _dropped;
    private double _writeMsSum;

    /// <summary>
    /// Network thread: REMOTE_QUALITY. Level clamped to 0–4. Applies to the running session at its next frame and is
    /// remembered (with <paramref name="nowMs"/>) for the next <see cref="BeginSession"/>.
    /// </summary>
    public void SetServer(RemoteQualityMode mode, int level, long nowMs)
    {
        lock (_lock)
        {
            _mode = mode;
            _serverLevel = RemoteQualityProfile.ClampLevel(level);
            _serverAtMs = nowMs;
            _serverReceived = true;
        }
    }

    /// <summary>
    /// A NEW stream session (capture was not running at START_REMOTE): localLevel = 0, good streak = 0, new window.
    /// The Server's mode/level survive only when received within <see cref="RememberMs"/> before
    /// <paramref name="nowMs"/> (the packet may arrive just around START_REMOTE); otherwise AUTO / level 0.
    /// </summary>
    public void BeginSession(long nowMs)
    {
        lock (_lock)
        {
            if (!_serverReceived || nowMs - _serverAtMs > RememberMs || nowMs < _serverAtMs)
            {
                _mode = RemoteQualityMode.Auto;
                _serverLevel = 0;
                _serverReceived = false;
            }

            _localLevel = 0;
            _goodWindows = 0;
            Array.Fill(_failedAtMs, long.MinValue);
            ResetWindow(nowMs);
        }
    }

    /// <summary>Capture thread: a real frame was written (placeholders are never recorded).</summary>
    public void RecordSent(int bytes, double writeMs, long nowMs)
    {
        lock (_lock)
        {
            RollLocked(nowMs);
            _sent++;
            _writeMsSum += Math.Max(0, writeMs);
        }
    }

    /// <summary>Capture thread: a real frame was dropped (the sink returned false).</summary>
    public void RecordDropped(long nowMs)
    {
        lock (_lock)
        {
            RollLocked(nowMs);
            _dropped++;
        }
    }

    /// <summary>Capture thread, every loop: closes the window when 2 s have passed (even without new frames).</summary>
    public void Tick(long nowMs)
    {
        lock (_lock)
        {
            RollLocked(nowMs);
        }
    }

    public RemoteQualityState Snapshot()
    {
        lock (_lock)
        {
            return new RemoteQualityState(_mode, EffectiveLocked(), _serverLevel, _localLevel);
        }
    }

    public int EffectiveLevel
    {
        get
        {
            lock (_lock)
            {
                return EffectiveLocked();
            }
        }
    }

    public int LocalLevel
    {
        get
        {
            lock (_lock)
            {
                return _localLevel;
            }
        }
    }

    public int GoodWindows
    {
        get
        {
            lock (_lock)
            {
                return _goodWindows;
            }
        }
    }

    /// <summary>Pure rule (unit-tested): effective level of a mode + Server level + local level.</summary>
    public static int Effective(RemoteQualityMode mode, int serverLevel, int localLevel)
        => mode == RemoteQualityMode.Auto
            ? RemoteQualityProfile.ClampLevel(Math.Max(serverLevel, localLevel))
            : RemoteQualityProfile.ClampLevel(serverLevel);

    /// <summary>Verdict of one window. Pure (unit-tested).</summary>
    public static WindowVerdict Judge(int sent, int dropped, double writeMsSum)
    {
        int attempts = sent + dropped;
        if (attempts < MinFramesPerWindow)
        {
            return WindowVerdict.Inconclusive;
        }

        double avgWriteMs = sent == 0 ? 0 : writeMsSum / sent;
        double dropRatio = (double)dropped / attempts;
        if (avgWriteMs >= BadWriteMs || dropRatio >= BadDropRatio)
        {
            return WindowVerdict.Bad;
        }

        return avgWriteMs <= GoodWriteMs && dropRatio <= GoodDropRatio ? WindowVerdict.Good : WindowVerdict.Neutral;
    }

    /// <summary>Good windows needed to step up into a level that last failed at <paramref name="failedAtMs"/>. Pure.</summary>
    public static int StepUpWindows(long failedAtMs, long nowMs)
        => failedAtMs != long.MinValue && nowMs - failedAtMs < FailMemoryMs ? GoodWindowsAfterFailure : GoodWindowsToStepUp;

    private int EffectiveLocked() => Effective(_mode, _serverLevel, _localLevel);

    private void RollLocked(long nowMs)
    {
        if (nowMs - _windowStartMs < WindowMs)
        {
            return;
        }

        switch (Judge(_sent, _dropped, _writeMsSum))
        {
            case WindowVerdict.Bad:
                _failedAtMs[_localLevel] = nowMs;
                _localLevel = Math.Min(RemoteQualityProfile.MaxLevel, _localLevel + 1);
                _goodWindows = 0;
                break;
            case WindowVerdict.Good:
                _goodWindows = Math.Min(_goodWindows + 1, GoodWindowsAfterFailure);
                if (_localLevel > RemoteQualityProfile.MinLevel
                    && _goodWindows >= StepUpWindows(_failedAtMs[_localLevel - 1], nowMs))
                {
                    _localLevel = Math.Max(RemoteQualityProfile.MinLevel, _localLevel - 1);
                    _goodWindows = 0;
                }

                break;
            case WindowVerdict.Neutral:
                _goodWindows = 0;
                break;
            // Inconclusive (static screen): keep localLevel and the good streak.
        }

        ResetWindow(nowMs);
    }

    private void ResetWindow(long nowMs)
    {
        _windowStartMs = nowMs;
        _sent = 0;
        _dropped = 0;
        _writeMsSum = 0;
    }
}

public enum WindowVerdict
{
    Inconclusive,
    Bad,
    Neutral,
    Good,
}

/// <summary>
/// v1.18: REMOTE_INFO "quality" throttle — at most one send per <see cref="IntervalMs"/>; changes in between are
/// coalesced (the state read at send time is the latest). Pure, single-threaded (capture thread).
/// </summary>
public sealed class RemoteInfoThrottle
{
    public const long IntervalMs = 1000;

    private bool _pending;
    private bool _sentOnce;
    private long _lastSentMs;

    public bool Pending => _pending;

    public void MarkChanged() => _pending = true;

    /// <summary>True (and clears the pending flag) when a change is pending and the last send is ≥ 1 s old.</summary>
    public bool TryTake(long nowMs)
    {
        if (!_pending || (_sentOnce && nowMs - _lastSentMs < IntervalMs))
        {
            return false;
        }

        _pending = false;
        _sentOnce = true;
        _lastSentMs = nowMs;
        return true;
    }
}
