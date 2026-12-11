using LabAgent.Logging;
using LabAgent.Net;

namespace LabAgent.Exam;

/// <summary>
/// v1.15 evidence limits (docs/04 §18): ≤ 1 image per violation type per 20 s, ≤ 40 images per exam session.
/// <c>MANUAL</c> (type null) skips the 20 s rule but counts toward the 40. A new examId starts a new session.
/// Not thread-safe (the owner locks).
/// </summary>
public sealed class EvidenceRateLimiter
{
    public const int MaxPerSession = 40;
    public static readonly TimeSpan PerTypeInterval = TimeSpan.FromSeconds(20);

    private readonly Dictionary<string, DateTime> _lastByType = new(StringComparer.Ordinal);
    private int? _examId;

    public int Count { get; private set; }

    /// <summary>True = take a screenshot now (and the slot is used). <paramref name="violationType"/> null = MANUAL.</summary>
    public bool TryAcquire(int examId, string? violationType, DateTime nowUtc)
    {
        if (_examId != examId)
        {
            _examId = examId;
            Count = 0;
            _lastByType.Clear();
        }

        if (Count >= MaxPerSession)
        {
            return false;
        }

        if (violationType != null && _lastByType.TryGetValue(violationType, out DateTime last) && nowUtc - last < PerTypeInterval)
        {
            return false;
        }

        Count++;
        if (violationType != null)
        {
            _lastByType[violationType] = nowUtc;
        }

        return true;
    }
}

/// <summary>An encoded <c>VIOLATION_EVIDENCE</c> payload waiting for a connection.</summary>
public sealed record PendingEvidence(int ExamId, string EventId, byte[] Payload);

/// <summary>Offline evidence: only the newest <see cref="Capacity"/> payloads are kept (memory bound). Not thread-safe.</summary>
public sealed class EvidenceQueue
{
    public const int Capacity = 5;

    private readonly LinkedList<PendingEvidence> _items = new();

    public int Count => _items.Count;

    /// <summary>Adds at the end; returns the oldest entry dropped to make room, or null.</summary>
    public PendingEvidence? Enqueue(PendingEvidence item)
    {
        PendingEvidence? dropped = null;
        if (_items.Count >= Capacity)
        {
            dropped = _items.First!.Value;
            _items.RemoveFirst();
        }

        _items.AddLast(item);
        return dropped;
    }

    /// <summary>Puts entries back at the FRONT (a flush that failed half-way), still keeping only the newest ones.</summary>
    public void Requeue(IReadOnlyList<PendingEvidence> items)
    {
        for (int i = items.Count - 1; i >= 0; i--)
        {
            if (_items.Count >= Capacity)
            {
                return; // everything already queued is newer
            }

            _items.AddFirst(items[i]);
        }
    }

    /// <summary>Empties the queue: (entries of exams still held, in order; entries of other exams).</summary>
    public (IReadOnlyList<PendingEvidence> Send, IReadOnlyList<PendingEvidence> Discard) TakeAll(Func<int, bool> isHeldExam)
    {
        var send = new List<PendingEvidence>();
        var discard = new List<PendingEvidence>();
        foreach (PendingEvidence e in _items)
        {
            (isHeldExam(e.ExamId) ? send : discard).Add(e);
        }

        _items.Clear();
        return (send, discard);
    }
}

/// <summary>
/// v1.15 evidence screenshots (docs/04 §18, docs/01 0x0025 / 0x0026). Every WARN violation with an <c>eventId</c> → one
/// screenshot of all monitors, sent as <c>VIOLATION_EVIDENCE</c> AFTER the violation itself. Capture, encoding and
/// sending run on the thread pool (never the UI thread / watchdog); captures are serialized. Offline → newest 5
/// payloads kept and sent by <see cref="FlushAsync"/> after the queued violations.
/// </summary>
public sealed class EvidenceService
{
    /// <summary>FOCUS_LOST: let the window that took focus paint first.</summary>
    public static readonly TimeSpan FocusLostDelay = TimeSpan.FromMilliseconds(300);

    private readonly IEvidenceCapture _capture;
    private readonly Func<ushort, byte[], Task<bool>> _send;
    private readonly Func<DateTime> _utcNow;
    private readonly Func<DateTime> _localNow;
    private readonly Func<TimeSpan, Task> _delay;
    private readonly object _gate = new();
    private readonly EvidenceRateLimiter _limiter = new();
    private readonly EvidenceQueue _queue = new();
    private readonly SemaphoreSlim _captureLock = new(1, 1);

    public EvidenceService(IEvidenceCapture capture, Func<ushort, byte[], Task<bool>> send,
        Func<DateTime>? utcNow = null, Func<DateTime>? localNow = null, Func<TimeSpan, Task>? delay = null)
    {
        _capture = capture;
        _send = send;
        _utcNow = utcNow ?? (static () => Core.MonotonicClock.Now); // rate limiter: elapsed time only (monotonic)
        _localNow = localNow ?? (() => DateTime.Now);
        _delay = delay ?? (d => Task.Delay(d));
    }

    public int QueuedCount
    {
        get
        {
            lock (_gate)
            {
                return _queue.Count;
            }
        }
    }

    /// <summary>Pure: only WARN violations carrying a valid eventId get a screenshot (INFO = start-of-exam sweep → never).</summary>
    public static bool ShouldCapture(ExamViolation violation)
        => violation.Severity == EvidencePayload.SeverityWarn && EvidencePayload.IsValidEventId(violation.EventId);

    /// <summary>Pure: CAPTURE_EVIDENCE is handled only for the exam this machine is sitting now, with a valid requestId.</summary>
    public static bool ShouldHandleCaptureRequest(int? activeExamId, CaptureEvidenceRequest? request)
        => request != null && activeExamId == request.ExamId && EvidencePayload.IsValidEventId(request.RequestId);

    /// <summary>
    /// After an EXAM_VIOLATION was sent or queued. <paramref name="violationSent"/> (the send of that violation) is
    /// awaited before the image goes out so the server sees the violation first. Returns the background task, or null
    /// when no screenshot is taken (INFO / no eventId / over a limit).
    /// </summary>
    public Task? OnViolation(ExamViolation violation, Task? violationSent = null)
    {
        if (!ShouldCapture(violation))
        {
            return null;
        }

        if (!TryAcquire(violation.ExamId, violation.ViolationType))
        {
            Log.Info($"Evidence for {violation.ViolationType} ({violation.EventId}) skipped: rate limit (1/{EvidenceRateLimiter.PerTypeInterval.TotalSeconds:0}s per type, {EvidenceRateLimiter.MaxPerSession}/exam)");
            return null;
        }

        TimeSpan delay = violation.ViolationType == ExamViolation.FocusLost ? FocusLostDelay : TimeSpan.Zero;
        return Task.Run(() => CaptureAndSendAsync(violation.ExamId, violation.EventId!, ViolationEvidenceMeta.KindViolation,
            violation.ViolationType, delay, violationSent));
    }

    /// <summary>CAPTURE_EVIDENCE: returns the background task, or null when ignored (no / other exam, limit).</summary>
    public Task? OnCaptureRequest(int? activeExamId, CaptureEvidenceRequest? request)
    {
        if (!ShouldHandleCaptureRequest(activeExamId, request))
        {
            Log.Info($"CAPTURE_EVIDENCE for exam {request?.ExamId} ignored (exam in progress here: {activeExamId?.ToString() ?? "none"})");
            return null;
        }

        if (!TryAcquire(request!.ExamId, null))
        {
            Log.Info($"CAPTURE_EVIDENCE {request.RequestId} skipped: {EvidenceRateLimiter.MaxPerSession} images already taken in this exam");
            return null;
        }

        return Task.Run(() => CaptureAndSendAsync(request.ExamId, request.RequestId!, ViolationEvidenceMeta.KindManual,
            null, TimeSpan.Zero, null));
    }

    /// <summary>After reconnect (and after the queued violations): send the queued images of exams still held.</summary>
    public async Task FlushAsync(Func<int, bool> isHeldExam)
    {
        IReadOnlyList<PendingEvidence> send;
        IReadOnlyList<PendingEvidence> discard;
        lock (_gate)
        {
            (send, discard) = _queue.TakeAll(isHeldExam);
        }

        foreach (PendingEvidence d in discard)
        {
            Log.Info($"Queued evidence {d.EventId} for exam {d.ExamId} dropped (exam no longer held)");
        }

        for (int i = 0; i < send.Count; i++)
        {
            bool ok;
            try
            {
                ok = await _send(Opcodes.ViolationEvidence, send[i].Payload).ConfigureAwait(false);
            }
            catch (Exception ex)
            {
                Log.Warn("Queued VIOLATION_EVIDENCE send failed", ex);
                ok = false;
            }

            if (!ok)
            {
                lock (_gate)
                {
                    _queue.Requeue(send.Skip(i).ToList());
                }

                return;
            }

            Log.Info($"Queued VIOLATION_EVIDENCE {send[i].EventId} sent ({send[i].Payload.Length} B)");
        }
    }

    private bool TryAcquire(int examId, string? violationType)
    {
        lock (_gate)
        {
            return _limiter.TryAcquire(examId, violationType, _utcNow());
        }
    }

    private async Task CaptureAndSendAsync(int examId, string eventId, string kind, string? violationType, TimeSpan delay, Task? violationSent)
    {
        try
        {
            if (delay > TimeSpan.Zero)
            {
                await _delay(delay).ConfigureAwait(false);
            }

            byte[] payload;
            await _captureLock.WaitAsync().ConfigureAwait(false);
            try
            {
                CapturedScreen? shot = _capture.Capture();
                if (shot == null)
                {
                    Log.Warn($"Evidence {eventId} ({kind} {violationType}): screen could not be captured");
                    return;
                }

                var meta = new ViolationEvidenceMeta(examId, eventId, kind, violationType,
                    ViolationEvidenceMeta.FormatCapturedAt(_localNow()), shot.ForegroundProcess, shot.ForegroundTitle, shot.Screens);
                payload = EvidencePayload.Encode(meta, shot.Jpeg);
            }
            finally
            {
                _captureLock.Release();
            }

            if (violationSent != null)
            {
                try
                {
                    await violationSent.ConfigureAwait(false);
                }
                catch (Exception)
                {
                    // the violation path logs its own failure; the image is still sent / queued
                }
            }

            bool sent;
            try
            {
                sent = await _send(Opcodes.ViolationEvidence, payload).ConfigureAwait(false);
            }
            catch (Exception ex)
            {
                Log.Warn("VIOLATION_EVIDENCE send failed", ex);
                sent = false;
            }

            if (sent)
            {
                Log.Info($"VIOLATION_EVIDENCE sent: exam {examId}, {kind} {violationType ?? "-"}, {eventId}, {payload.Length} B");
                return;
            }

            PendingEvidence? dropped;
            lock (_gate)
            {
                dropped = _queue.Enqueue(new PendingEvidence(examId, eventId, payload));
            }

            Log.Warn($"VIOLATION_EVIDENCE {eventId} queued: offline (sent after reconnect)" +
                     (dropped != null ? $"; oldest queued image {dropped.EventId} dropped" : string.Empty));
        }
        catch (Exception ex)
        {
            Log.Warn($"Evidence {eventId} failed", ex); // never escapes a pool thread
        }
    }
}
