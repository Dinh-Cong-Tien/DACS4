using LabAgent.Net;

namespace LabAgent.Exam;

/// <summary>What <see cref="AckWaitTracker.Tick"/> asks the exam controller to do.</summary>
public enum AckAction
{
    None,

    /// <summary>10 s connected without EXAM_RESULT: re-send SUBMIT_EXAM once (even if already sent on this connection).</summary>
    ForceResend,

    /// <summary>Another 10 s without EXAM_RESULT: show "Chưa nhận được xác nhận – báo giáo viên", then close the Kiosk.</summary>
    GiveUp,
}

/// <summary>
/// EXAM_RESULT wait while the Kiosk shows "Đang nộp bài..." (docs/04 §3 item 4): only time spent CONNECTED counts;
/// 10 s → forced resend once, +10 s → give up. A reconnect restarts the sequence. Pure logic with an injectable clock.
/// </summary>
public sealed class AckWaitTracker
{
    public static readonly TimeSpan Timeout = TimeSpan.FromSeconds(10);

    private readonly Func<DateTime> _utcNow;
    private int _stage;
    private DateTime _windowStartUtc;

    public AckWaitTracker(Func<DateTime>? utcNow = null)
    {
        _utcNow = utcNow ?? (static () => Core.MonotonicClock.Now); // docs/04 §1: monotonic, not wall-clock
    }

    public bool IsTracking { get; private set; }

    public void Start()
    {
        IsTracking = true;
        Restart();
    }

    /// <summary>New connection: the two 10 s windows start over.</summary>
    public void Restart()
    {
        _stage = 0;
        _windowStartUtc = _utcNow();
    }

    public void Stop() => IsTracking = false;

    /// <param name="counting">True only while connected AND the submission is waiting for EXAM_RESULT.</param>
    public AckAction Tick(bool counting)
    {
        if (!IsTracking)
        {
            return AckAction.None;
        }

        DateTime now = _utcNow();
        if (!counting)
        {
            _windowStartUtc = now; // the 10 s windows count only while connected
            return AckAction.None;
        }

        if (now - _windowStartUtc < Timeout)
        {
            return AckAction.None;
        }

        if (_stage == 0)
        {
            _stage = 1;
            _windowStartUtc = now;
            return AckAction.ForceResend;
        }

        IsTracking = false;
        return AckAction.GiveUp;
    }
}

/// <summary>
/// "5 s after HANDSHAKE_RESP without START_EXAM / END_EXAM for the held exam" (docs/01 0x0020 orphan session,
/// docs/04 §3 item 4b; also used for the VM notice, docs/04 §9). Armed on connect, disarmed by START_EXAM/END_EXAM,
/// polled by the controller's tick. Pure logic with an injectable clock.
/// </summary>
public sealed class OrphanWatch
{
    public static readonly TimeSpan Delay = TimeSpan.FromSeconds(5);

    private readonly Func<DateTime> _utcNow;
    private DateTime? _dueUtc;

    public OrphanWatch(Func<DateTime>? utcNow = null)
    {
        _utcNow = utcNow ?? (static () => Core.MonotonicClock.Now); // docs/04 §1: monotonic, not wall-clock
    }

    public bool IsArmed => _dueUtc != null;

    public void Arm() => _dueUtc = _utcNow() + Delay;

    public void Disarm() => _dueUtc = null;

    /// <summary>True exactly once when the delay has elapsed (the watch then disarms itself).</summary>
    public bool PollDue()
    {
        if (_dueUtc is { } due && _utcNow() >= due)
        {
            _dueUtc = null;
            return true;
        }

        return false;
    }
}

/// <summary>
/// EXAM_VIOLATIONs raised while offline (docs/04 §3): kept in memory, flushed after the next HANDSHAKE_RESP for the
/// exam(s) still held only. Bounded: when full the oldest entry is dropped (and returned so the caller can forget it).
/// </summary>
public sealed class ViolationQueue
{
    public const int Capacity = 32;

    private readonly Queue<ExamViolation> _items = new();

    public int Count => _items.Count;

    /// <summary>Adds a violation; returns the entry dropped to make room, or null.</summary>
    public ExamViolation? Enqueue(ExamViolation violation)
    {
        ExamViolation? dropped = null;
        if (_items.Count >= Capacity)
        {
            dropped = _items.Dequeue();
        }

        _items.Enqueue(violation);
        return dropped;
    }

    /// <summary>Empties the queue: (entries for current exams in order, entries for exams no longer held).</summary>
    public (IReadOnlyList<ExamViolation> Send, IReadOnlyList<ExamViolation> Discard) TakeAll(Func<int, bool> isCurrentExam)
    {
        var send = new List<ExamViolation>();
        var discard = new List<ExamViolation>();
        while (_items.Count > 0)
        {
            ExamViolation v = _items.Dequeue();
            (isCurrentExam(v.ExamId) ? send : discard).Add(v);
        }

        return (send, discard);
    }
}
