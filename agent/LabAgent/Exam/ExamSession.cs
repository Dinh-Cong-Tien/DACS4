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

    /// <summary>v1.9: SUBMIT_EXAM <c>text</c> của câu SHORT tối đa 200 ký tự (docs/01 0x0022).</summary>
    public const int MaxTextAnswerLength = 200;

    private readonly object _gate = new();

    // questionId → đáp án KHÔNG rỗng: SINGLE/TRUE_FALSE "B", MULTIPLE "AC" (sắp xếp, không trùng), SHORT văn bản đã trim.
    private readonly Dictionary<int, string> _answers = new();
    private readonly Dictionary<int, QuestionKind> _kinds = new();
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
        foreach (ExamQuestion q in questions)
        {
            _kinds.TryAdd(q.Id, q.Kind); // trùng id → giữ câu đầu tiên (như BuildSubmitPayload)
        }

        HasTextQuestions = questions.Any(q => q.Kind == QuestionKind.Short);
        HasUniformPoints = questions.Select(q => q.EffectivePoints).Distinct().Count() <= 1;
        UpdateRemaining(remainingSeconds);
    }

    /// <summary>Creates a session from START_EXAM, sanitising null members.</summary>
    public static ExamSession FromStartExam(StartExamPayload payload)
    {
        ArgumentNullException.ThrowIfNull(payload);
        IReadOnlyList<ExamQuestion> source = payload.Questions ?? Array.Empty<ExamQuestion>();
        ExamQuestion[] questions = source
            .Where(q => q is not null)
            .Select(Sanitize)
            .ToArray();
        return new ExamSession(payload.ExamId, payload.Title ?? string.Empty, payload.DurationMinutes, questions, payload.RemainingSeconds);
    }

    /// <summary>
    /// Null members → empty; v1.9: SHORT → no options, TRUE_FALSE without options → "A. Đúng"/"B. Sai",
    /// blank image → null. Câu cũ (không có type/points/image) giữ nguyên.
    /// </summary>
    private static ExamQuestion Sanitize(ExamQuestion q)
    {
        QuestionKind kind = q.Kind;
        IReadOnlyList<string> options = kind switch
        {
            QuestionKind.Short => Array.Empty<string>(),
            QuestionKind.TrueFalse when q.Options is not { Count: > 0 } => ExamQuestion.TrueFalseOptions.ToArray(),
            _ => (q.Options ?? Array.Empty<string>()).Select(o => o ?? string.Empty).ToArray(),
        };
        return new ExamQuestion(
            q.Id,
            q.Question ?? string.Empty,
            options,
            q.Type,
            q.Points,
            string.IsNullOrWhiteSpace(q.Image) ? null : q.Image);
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

    /// <summary>v1.9: đề có ít nhất 1 câu SHORT (cần gõ phím ở màn hình câu hỏi).</summary>
    public bool HasTextQuestions { get; }

    /// <summary>
    /// v1.9: mọi câu cùng trọng số → số câu đúng suy ra chính xác từ điểm (<see cref="CorrectCountFromScore"/>).
    /// Trọng số khác nhau → không suy ra được.
    /// </summary>
    public bool HasUniformPoints { get; }

    /// <summary>
    /// Strict exam (v1.8.9 → v1.9): khóa TOÀN BỘ bàn phím vật lý khi đã qua màn hình nhập thông tin, trừ khi đề có câu
    /// SHORT (khi đó vẫn gõ được; phím tắt và input giả lập vẫn bị chặn như cũ).
    /// </summary>
    /// <summary>v1.22: bàn phím KHÔNG bị khóa khi làm bài (theo yêu cầu người dùng) – chỉ chặn phím thoát (Alt+Tab, Win…).</summary>
    public const bool LockKeyboardOnQuestions = false;

    public bool ShouldLockKeyboard(bool pastStudentInfo) => LockKeyboardOnQuestions && pastStudentInfo && !HasTextQuestions;

    public QuestionKind KindOf(int questionId)
        => _kinds.TryGetValue(questionId, out QuestionKind kind) ? kind : QuestionKind.Single;

    /// <summary>
    /// Records a SINGLE / TRUE_FALSE answer (A–F); on a MULTIPLE question it sets exactly that letter.
    /// Ignored once the exam has been submitted, for unknown ids and for SHORT questions.
    /// </summary>
    public bool SelectAnswer(int questionId, string letter)
    {
        if (letter is not { Length: 1 } || letter[0] < 'A' || letter[0] > 'F')
        {
            return false;
        }

        return Store(questionId, letter, QuestionKind.Single, QuestionKind.TrueFalse, QuestionKind.Multiple);
    }

    /// <summary>
    /// v1.9 MULTIPLE: sets the chosen letters (any order, duplicates allowed in the input) → stored sorted + distinct.
    /// Empty / null → blank. Rejects letters outside A–F and non-MULTIPLE questions.
    /// </summary>
    public bool SetMultipleAnswer(int questionId, IEnumerable<string>? letters)
        => SetMultipleAnswer(questionId, letters == null ? null : string.Concat(letters));

    /// <inheritdoc cref="SetMultipleAnswer(int, IEnumerable{string}?)"/>
    public bool SetMultipleAnswer(int questionId, string? letters)
    {
        string? normalized = NormalizeLetters(letters);
        if (letters != null && normalized == null && letters.Length > 0)
        {
            return false; // chứa ký tự lạ
        }

        return Store(questionId, normalized, QuestionKind.Multiple);
    }

    /// <summary>v1.9 SHORT: trimmed, cut to 200 chars; blank → no answer.</summary>
    public bool SetTextAnswer(int questionId, string? text)
        => Store(questionId, NormalizeText(text), QuestionKind.Short);

    /// <summary>Stored answer: a letter, sorted letters ("AC") or the SHORT text; null = blank.</summary>
    public string? GetAnswer(int questionId)
    {
        lock (_gate) return _answers.TryGetValue(questionId, out string? letter) ? letter : null;
    }

    public bool IsAnswered(int questionId) => GetAnswer(questionId) != null;

    /// <summary>Questions with a non-empty answer (blank answers are never stored).</summary>
    public int AnsweredCount
    {
        get { lock (_gate) return _answers.Count; }
    }

    /// <summary>"C, A, A" → "AC"; null when empty or when any char is not A–F (commas / spaces ignored).</summary>
    public static string? NormalizeLetters(string? letters)
    {
        if (string.IsNullOrEmpty(letters))
        {
            return null;
        }

        var set = new SortedSet<char>();
        foreach (char c in letters)
        {
            char u = char.ToUpperInvariant(c);
            if (u is >= 'A' and <= 'F')
            {
                set.Add(u);
            }
            else if (c is not (',' or ' '))
            {
                return null;
            }
        }

        return set.Count == 0 ? null : string.Concat(set);
    }

    /// <summary>Trim, keep at most 200 chars (never splitting a surrogate pair), blank → null.</summary>
    public static string? NormalizeText(string? text)
    {
        string t = (text ?? string.Empty).Trim();
        if (t.Length > MaxTextAnswerLength)
        {
            int cut = char.IsHighSurrogate(t[MaxTextAnswerLength - 1]) ? MaxTextAnswerLength - 1 : MaxTextAnswerLength;
            t = t[..cut].TrimEnd();
        }

        return t.Length == 0 ? null : t;
    }

    private bool Store(int questionId, string? value, params QuestionKind[] allowedKinds)
    {
        lock (_gate)
        {
            if (_state != SubmitState.Answering || !_questionIds.Contains(questionId)
                || Array.IndexOf(allowedKinds, KindOf(questionId)) < 0)
            {
                return false;
            }

            if (value == null)
            {
                _answers.Remove(questionId);
            }
            else
            {
                _answers[questionId] = value;
            }

            return true;
        }
    }

    /// <summary>Snapshot of the stored answers (questionId → letter / letters / text).</summary>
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
                .Select(q =>
                {
                    string? a = _answers.TryGetValue(q.Id, out string? v) ? v : null;
                    // v1.9: SHORT → selected null + text (bỏ khỏi JSON khi trống); các loại khác như cũ.
                    return q.Kind == QuestionKind.Short ? new SubmitAnswer(q.Id, null, a) : new SubmitAnswer(q.Id, a);
                })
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
