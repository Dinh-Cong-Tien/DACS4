using System.Diagnostics;

namespace LabAgent.Exam;

/// <summary>Submission state of an <see cref="ExamSession"/> (task 5.4 step 1).</summary>
public enum SubmitState
{
    /// <summary>Student is answering; answers can still change.</summary>
    Answering,

    /// <summary>Submitted (manually or automatically) but SUBMIT_EXAM not sent yet (e.g. offline).</summary>
    PendingSubmit,

    /// <summary>SUBMIT_EXAM sent, waiting for EXAM_RESULT.</summary>
    WaitingResult,

    /// <summary>EXAM_RESULT received; later EXAM_RESULTs are ignored.</summary>
    Done,
}

public enum StudentInfoError
{
    None,
    CodeMissing,
    CodeTooLong,
    NameMissing,
    NameTooLong,
}

/// <summary>
/// The exam currently held by the agent, independent of any Form (docs/04 §3 item 3):
/// it survives the Kiosk being closed by the Fail-safe and keeps the clock running.
/// Thread-safe: the UI thread and the network thread may both use it.
/// </summary>
public sealed class ExamSession
{
    public const string UnknownStudentCode = "UNKNOWN";
    public const int MaxStudentCodeLength = 20;
    public const int MaxStudentNameLength = 100;

    private readonly object _gate = new();
    private readonly Dictionary<int, string> _answers = new();
    private readonly HashSet<int> _questionIds;

    // Deadline as a Stopwatch timestamp: monotonic, so changing the Windows clock cannot extend the exam.
    private long _deadlineTimestamp;

    private string? _studentCode;
    private string? _studentName;
    private SubmitState _state = SubmitState.Answering;
    private bool _autoSubmitted;
    private bool _vmReported;
    private bool _submitSentOnThisConnection;
    private bool _multiMonitorReported;

    private ExamSession(int examId, string title, int durationMinutes, IReadOnlyList<ExamQuestion> questions, int remainingSeconds)
    {
        ExamId = examId;
        Title = title;
        DurationMinutes = durationMinutes;
        Questions = questions;
        _questionIds = questions.Select(q => q.Id).ToHashSet();
        UpdateRemaining(remainingSeconds);
    }

    /// <summary>Creates a session from START_EXAM, sanitising null members.</summary>
    public static ExamSession FromStartExam(StartExamPayload payload)
    {
        ArgumentNullException.ThrowIfNull(payload);
        IReadOnlyList<ExamQuestion> source = payload.Questions ?? Array.Empty<ExamQuestion>();
        ExamQuestion[] questions = source
            .Where(q => q is not null)
            .Select(q => new ExamQuestion(
                q.Id,
                q.Question ?? string.Empty,
                (q.Options ?? Array.Empty<string>()).Select(o => o ?? string.Empty).ToArray()))
            .ToArray();
        return new ExamSession(payload.ExamId, payload.Title ?? string.Empty, payload.DurationMinutes, questions, payload.RemainingSeconds);
    }

    public int ExamId { get; }

    public string Title { get; }

    public int DurationMinutes { get; }

    /// <summary>Questions without answers (whitelisted DTO from the server).</summary>
    public IReadOnlyList<ExamQuestion> Questions { get; }

    // ---------------- Clock ----------------

    public TimeSpan Remaining
    {
        get
        {
            long left = Interlocked.Read(ref _deadlineTimestamp) - Stopwatch.GetTimestamp();
            return left <= 0 ? TimeSpan.Zero : TimeSpan.FromSeconds(left / (double)Stopwatch.Frequency);
        }
    }

    /// <summary>Whole seconds left, rounded up (shows 15:00 right after a 900s START_EXAM, 0 only at the deadline).</summary>
    public int RemainingSeconds => (int)Math.Ceiling(Remaining.TotalSeconds);

    /// <summary>Wall-clock view of the deadline (derived from the monotonic deadline).</summary>
    public DateTime DeadlineUtc => DateTime.UtcNow + Remaining;

    public bool IsTimeUp => RemainingSeconds <= 0;

    /// <summary>Re-sync with <c>remainingSeconds</c> of a re-sent START_EXAM (answers are kept).</summary>
    public void UpdateRemaining(int remainingSeconds)
    {
        long ticks = (long)Math.Max(0, remainingSeconds) * Stopwatch.Frequency;
        Interlocked.Exchange(ref _deadlineTimestamp, Stopwatch.GetTimestamp() + ticks);
    }

    // ---------------- Student ----------------

    public string? StudentCode
    {
        get { lock (_gate) return _studentCode; }
    }

    public string? StudentName
    {
        get { lock (_gate) return _studentName; }
    }

    public bool HasStudentInfo
    {
        get { lock (_gate) return _studentCode != null && _studentName != null; }
    }

    public static string NormalizeCode(string? code) => (code ?? string.Empty).Trim().ToUpperInvariant();

    public static string NormalizeName(string? name)
        => string.Join(' ', (name ?? string.Empty).Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));

    public static StudentInfoError ValidateStudent(string? code, string? name)
    {
        string c = NormalizeCode(code);
        string n = NormalizeName(name);
        if (c.Length == 0) return StudentInfoError.CodeMissing;
        if (c.Length > MaxStudentCodeLength) return StudentInfoError.CodeTooLong;
        if (n.Length == 0) return StudentInfoError.NameMissing;
        if (n.Length > MaxStudentNameLength) return StudentInfoError.NameTooLong;
        return StudentInfoError.None;
    }

    /// <summary>Stores normalised student info. Throws <see cref="ArgumentException"/> when invalid.</summary>
    public void SetStudent(string code, string name)
    {
        StudentInfoError error = ValidateStudent(code, name);
        if (error != StudentInfoError.None)
        {
            throw new ArgumentException($"Invalid student info: {error}");
        }

        lock (_gate)
        {
            _studentCode = NormalizeCode(code);
            _studentName = NormalizeName(name);
        }
    }

    // ---------------- Answers ----------------

    /// <summary>Records an answer (A–F). Ignored once the exam has been submitted.</summary>
    public bool SelectAnswer(int questionId, string letter)
    {
        if (letter is not { Length: 1 } || letter[0] < 'A' || letter[0] > 'F')
        {
            return false;
        }

        lock (_gate)
        {
            if (_state != SubmitState.Answering || !_questionIds.Contains(questionId))
            {
                return false;
            }

            _answers[questionId] = letter;
            return true;
        }
    }

    public string? GetAnswer(int questionId)
    {
        lock (_gate) return _answers.TryGetValue(questionId, out string? letter) ? letter : null;
    }

    public bool IsAnswered(int questionId) => GetAnswer(questionId) != null;

    public int AnsweredCount
    {
        get { lock (_gate) return _answers.Count; }
    }

    /// <summary>Snapshot of the selected answers (questionId → letter).</summary>
    public IReadOnlyDictionary<int, string> SelectedAnswers
    {
        get { lock (_gate) return new Dictionary<int, string>(_answers); }
    }

    // ---------------- Submission ----------------

    public SubmitState State
    {
        get { lock (_gate) return _state; }
    }

    public bool AutoSubmitted
    {
        get { lock (_gate) return _autoSubmitted; }
    }

    /// <summary>VM_DETECTED already reported for this examId (max once, docs/01 0x0021).</summary>
    public bool VmReported
    {
        get { lock (_gate) return _vmReported; }
        set { lock (_gate) _vmReported = value; }
    }

    /// <summary>
    /// Last reported multi-display state for this exam (docs/04 §10): MULTI_MONITOR is sent only on a 1 → &gt;1
    /// transition. Lives in the session (not the Kiosk form), so reopening the Kiosk after a Fail-safe with the
    /// second screen still attached does not report again.
    /// </summary>
    public bool MultiMonitorReported
    {
        get { lock (_gate) return _multiMonitorReported; }
        set { lock (_gate) _multiMonitorReported = value; }
    }

    /// <summary>SUBMIT_EXAM already sent on the current TCP connection (max once per connection).</summary>
    public bool SubmitSentOnThisConnection
    {
        get { lock (_gate) return _submitSentOnThisConnection; }
        set { lock (_gate) _submitSentOnThisConnection = value; }
    }

    /// <summary>True when the submission still has to be (re)sent on this connection.</summary>
    public bool NeedsSubmitOnThisConnection
    {
        get
        {
            lock (_gate)
            {
                return (_state is SubmitState.PendingSubmit or SubmitState.WaitingResult) && !_submitSentOnThisConnection;
            }
        }
    }

    /// <summary>Answering → PendingSubmit. Returns false if already submitted (so callers submit only once).</summary>
    public bool BeginSubmit(bool autoSubmitted)
    {
        lock (_gate)
        {
            if (_state != SubmitState.Answering)
            {
                return false;
            }

            _state = SubmitState.PendingSubmit;
            _autoSubmitted = autoSubmitted;
            return true;
        }
    }

    /// <summary>Call after SUBMIT_EXAM was written to the socket.</summary>
    public void MarkSubmitSent()
    {
        lock (_gate)
        {
            if (_state is SubmitState.PendingSubmit or SubmitState.WaitingResult)
            {
                _state = SubmitState.WaitingResult;
                _submitSentOnThisConnection = true;
            }
        }
    }

    /// <summary>EXAM_RESULT received.</summary>
    public void MarkDone()
    {
        lock (_gate) _state = SubmitState.Done;
    }

    /// <summary>Call when a new TCP connection is established (clears the once-per-connection flag).</summary>
    public void OnNewConnection()
    {
        lock (_gate) _submitSentOnThisConnection = false;
    }

    /// <summary>
    /// Builds the SUBMIT_EXAM body. Every question of the exam is listed once; unanswered → <c>selected = null</c>.
    /// Missing student info (auto-submit before the form was filled) → "UNKNOWN" + machine name (docs/01 0x0022).
    /// </summary>
    public SubmitExamPayload BuildSubmitPayload(string? machineName = null)
    {
        lock (_gate)
        {
            string code = _studentCode ?? UnknownStudentCode;
            string name = _studentName
                ?? (string.IsNullOrWhiteSpace(machineName) ? Environment.MachineName : machineName);
            SubmitAnswer[] answers = Questions
                .DistinctBy(q => q.Id)
                .Select(q => new SubmitAnswer(q.Id, _answers.TryGetValue(q.Id, out string? a) ? a : null))
                .ToArray();
            return new SubmitExamPayload(ExamId, code, name, _autoSubmitted, answers);
        }
    }

    /// <summary>
    /// EXAM_RESULT only carries the score. With the grading formula of docs/02 §5
    /// (score = round(correct * 10 / total, 2)) the correct count can be recovered exactly.
    /// </summary>
    public static int CorrectCountFromScore(decimal score, int totalQuestions)
    {
        if (totalQuestions <= 0)
        {
            return 0;
        }

        int correct = (int)Math.Round(score * totalQuestions / 10m, MidpointRounding.AwayFromZero);
        return Math.Clamp(correct, 0, totalQuestions);
    }
}
