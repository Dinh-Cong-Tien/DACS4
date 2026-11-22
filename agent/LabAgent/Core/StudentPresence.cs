using System.Text;
using System.Text.RegularExpressions;
using LabAgent.Exam;
using LabAgent.Net;

namespace LabAgent.Core;

/// <summary>v1.8 <c>STUDENT_STATUS.state</c> (docs/01 §3 <c>0x0081</c>).</summary>
public enum StudentState
{
    /// <summary>Nobody of this machine is in the session (also: unknown / missing state).</summary>
    None,
    Pending,
    Admitted,
    Rejected,
}

/// <summary>The open session of this machine's room (sanitised).</summary>
public sealed record StudentSessionInfo(long Id, string Title, string? ClassName, string? Teacher);

/// <summary>Who is on this machine in the session (sanitised). Kept in memory only, never the PIN.</summary>
public sealed record StudentIdentity(string Code, string Name);

/// <summary>
/// A validated <c>STUDENT_STATUS</c>. Server is the authority: the Agent only displays this. Pure and immutable.
/// </summary>
public sealed record StudentStatus(StudentState State, StudentSessionInfo? Session, StudentIdentity? Student,
    string? Error = null, int RetryAfterSeconds = 0)
{
    public const int MaxTitleLength = 200;
    public const int MaxNameLength = 100;
    public const int MaxCodeLength = 20;
    public const int MaxErrorLength = 300;
    public const int MaxRetryAfterSeconds = 3600;

    /// <summary>No session open / disconnected / fail-safe.</summary>
    public static readonly StudentStatus NoSession = new(StudentState.None, null, null);

    public bool HasSession => Session != null;

    /// <summary>Unknown / missing values → <see cref="StudentState.None"/> (safe: only offers "join").</summary>
    public static StudentState ParseState(string? state) => state?.Trim().ToUpperInvariant() switch
    {
        "PENDING" => StudentState.Pending,
        "ADMITTED" => StudentState.Admitted,
        "REJECTED" => StudentState.Rejected,
        _ => StudentState.None,
    };

    /// <summary>
    /// Null payload → <see cref="NoSession"/>. Texts are trimmed, stripped of control characters and cut;
    /// <c>student</c> is dropped when the state is NONE or the code is empty; <c>retryAfterSeconds</c> → 0–3600 (rounded up).
    /// </summary>
    public static StudentStatus FromPayload(StudentStatusPayload? p)
    {
        if (p == null)
        {
            return NoSession;
        }

        StudentState state = ParseState(p.State);
        StudentSessionInfo? session = null;
        if (p.Session != null)
        {
            string title = Clean(p.Session.Title, MaxTitleLength);
            session = new StudentSessionInfo(p.Session.Id ?? 0, title, NullIfEmpty(Clean(p.Session.ClassName, MaxNameLength)),
                NullIfEmpty(Clean(p.Session.Teacher, MaxNameLength)));
        }

        StudentIdentity? student = null;
        if (state != StudentState.None && p.Student != null)
        {
            string code = Clean(p.Student.Code, MaxCodeLength);
            if (code.Length > 0)
            {
                student = new StudentIdentity(code, Clean(p.Student.Name, MaxNameLength));
            }
        }

        int retry = 0;
        if (p.RetryAfterSeconds is { } r && !double.IsNaN(r) && r > 0)
        {
            retry = (int)Math.Min(MaxRetryAfterSeconds, Math.Ceiling(r));
        }

        return new StudentStatus(state, session, student, NullIfEmpty(Clean(p.Error, MaxErrorLength)), retry);
    }

    /// <summary>
    /// Exam Kiosk prefill: the admitted user's code + name when they pass the Kiosk's own validation
    /// (<see cref="ExamSession.ValidateStudent"/>), otherwise null → manual entry as before.
    /// </summary>
    public static StudentIdentity? KioskPrefill(StudentStatus? status)
    {
        if (status is not { State: StudentState.Admitted, Student: { } s })
        {
            return null;
        }

        return ExamSession.ValidateStudent(s.Code, s.Name) == StudentInfoError.None
            ? new StudentIdentity(ExamSession.NormalizeCode(s.Code), ExamSession.NormalizeName(s.Name))
            : null;
    }

    internal static string Clean(string? text, int maxLength)
    {
        if (string.IsNullOrWhiteSpace(text))
        {
            return string.Empty;
        }

        var sb = new StringBuilder(text.Length);
        foreach (char c in text)
        {
            sb.Append(char.IsControl(c) ? ' ' : c);
        }

        string cleaned = string.Join(' ', sb.ToString().Split(' ', StringSplitOptions.RemoveEmptyEntries));
        if (cleaned.Length > maxLength)
        {
            int cut = maxLength;
            if (char.IsHighSurrogate(cleaned[cut - 1]))
            {
                cut--; // never split a surrogate pair
            }

            cleaned = cleaned[..cut].TrimEnd();
        }

        return cleaned;
    }

    private static string? NullIfEmpty(string s) => s.Length == 0 ? null : s;
}

/// <summary>
/// v1.8 holder of the last <c>STUDENT_STATUS</c>: read by the tray, the join window and the exam Kiosk prefill.
/// Thread-safe (immutable record swapped atomically). Reset to <see cref="StudentStatus.NoSession"/> on disconnect /
/// fail-safe; the server re-sends the status after the next handshake (StateRestorer).
/// </summary>
public sealed class StudentPresence
{
    private volatile StudentStatus _current = StudentStatus.NoSession;

    public StudentStatus Current => _current;

    /// <summary>The admitted user (null unless ADMITTED).</summary>
    public StudentIdentity? Admitted => _current is { State: StudentState.Admitted, Student: { } s } ? s : null;

    /// <summary>Stores <paramref name="next"/> and returns the previous status.</summary>
    public StudentStatus Update(StudentStatus next)
    {
        ArgumentNullException.ThrowIfNull(next);
        return Interlocked.Exchange(ref _current, next);
    }

    public StudentStatus Reset() => Update(StudentStatus.NoSession);
}

/// <summary>What the controller does with the join window / tray after a <c>STUDENT_STATUS</c>.</summary>
public sealed record JoinUiDecision(bool OpenWindow, bool CloseWindow, bool Greet, bool NotifyRejected);

/// <summary>
/// UI facts the decision depends on. <see cref="BlockingUiActive"/> = lock screen, exam Kiosk or lecture viewer
/// (never auto-open over those); <see cref="DismissedSessionId"/> = session whose window the user closed (or left).
/// </summary>
public sealed record JoinUiContext(bool BlockingUiActive, bool WindowOpen, long? DismissedSessionId, string? LastGreetedKey);

/// <summary>Tray action for the v1.8 menu item.</summary>
public enum StudentTrayAction
{
    None,
    Join,
    Leave,
}

/// <summary>The v1.8 tray menu item (null = hidden).</summary>
public sealed record StudentTrayItem(string Text, bool Enabled, StudentTrayAction Action);

/// <summary>Pure v1.8 rules: auto-open, tray item, client-side validation of the join forms.</summary>
public static class StudentJoinPolicy
{
    public const int MinPinLength = 4;
    public const int MaxPinLength = 6;
    public const int MinFullNameLength = 2;
    public const int MaxFullNameLength = 100;
    public const int MaxCodeInputLength = 20;

    private static readonly Regex StudentCodePattern = new("^[A-Za-z0-9._-]{1,20}$", RegexOptions.CultureInvariant);

    /// <summary>"sessionId|CODE" – the admitted user is greeted once per session (not again after a reconnect).</summary>
    public static string? GreetKey(StudentStatus s)
        => s is { State: StudentState.Admitted, Session: { } session, Student: { } student }
            ? $"{session.Id}|{student.Code.ToUpperInvariant()}"
            : null;

    public static JoinUiDecision Decide(StudentStatus previous, StudentStatus next, JoinUiContext ctx)
    {
        ArgumentNullException.ThrowIfNull(previous);
        ArgumentNullException.ThrowIfNull(next);
        ArgumentNullException.ThrowIfNull(ctx);

        bool close = next.Session == null || next.State == StudentState.Admitted;
        bool open = next.Session is { } session
            && next.State == StudentState.None
            && !ctx.WindowOpen
            && !ctx.BlockingUiActive
            && ctx.DismissedSessionId != session.Id;

        string? key = GreetKey(next);
        bool greet = key != null && key != ctx.LastGreetedKey;
        bool rejected = next.State == StudentState.Rejected && previous.State != StudentState.Rejected && !ctx.WindowOpen;
        return new JoinUiDecision(open, close, greet, rejected);
    }

    public static StudentTrayItem? TrayItem(StudentStatus status)
    {
        if (status.Session == null)
        {
            return null;
        }

        AgentTerms t = AgentTerms.Current;
        return status.State switch
        {
            StudentState.Pending => new StudentTrayItem("Đang chờ duyệt…", false, StudentTrayAction.None),
            StudentState.Admitted => new StudentTrayItem(
                status.Student is { } s ? $"Rời {t.Session} ({s.Code} – {s.Name})" : $"Rời {t.Session}",
                true, StudentTrayAction.Leave),
            _ => new StudentTrayItem($"Vào {t.Session}…", true, StudentTrayAction.Join),
        };
    }

    // ---------------- Client-side validation (the server re-validates everything) ----------------

    public static string NormalizeStudentCode(string? code) => (code ?? string.Empty).Trim();

    /// <summary>Activation / room code as typed, trimmed and upper-cased (the server strips '-' and spaces itself).</summary>
    public static string NormalizeJoinCode(string? code) => (code ?? string.Empty).Trim().ToUpperInvariant();

    public static string NormalizeFullName(string? name)
        => string.Join(' ', (name ?? string.Empty).Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));

    public static string? ValidateStudentCode(string? code)
    {
        string c = NormalizeStudentCode(code);
        string word = AgentTerms.Current.UserCode;
        if (c.Length == 0)
        {
            return $"Vui lòng nhập {word}.";
        }

        return StudentCodePattern.IsMatch(c) ? null : $"{AgentTerms.Cap(word)} chỉ gồm chữ, số, dấu chấm, gạch ngang (tối đa 20 ký tự).";
    }

    public static bool IsValidPin(string? pin)
        => pin is { Length: >= MinPinLength and <= MaxPinLength } && pin.All(c => c is >= '0' and <= '9');

    public static string? ValidatePin(string? pin)
        => string.IsNullOrEmpty(pin) ? "Vui lòng nhập mã PIN."
            : IsValidPin(pin) ? null : "Mã PIN gồm 4–6 chữ số.";

    /// <summary>"Kích hoạt lần đầu": the new PIN must be 4–6 digits and typed twice identically.</summary>
    public static string? ValidateNewPin(string? pin, string? confirm)
    {
        if (string.IsNullOrEmpty(pin))
        {
            return "Vui lòng chọn mã PIN (4–6 chữ số).";
        }

        if (!IsValidPin(pin))
        {
            return "Mã PIN gồm 4–6 chữ số.";
        }

        return string.Equals(pin, confirm, StringComparison.Ordinal) ? null : "Hai lần nhập mã PIN không khớp.";
    }

    /// <summary>Activation / room code: letters, digits, '-' and spaces only, at least one character (≤ 20 after normalising).</summary>
    public static string? ValidateJoinCode(string? code, string what)
    {
        string c = NormalizeJoinCode(code);
        string core = new(c.Where(ch => ch != '-' && !char.IsWhiteSpace(ch)).ToArray());
        if (core.Length == 0)
        {
            return $"Vui lòng nhập {what}.";
        }

        return core.Length <= MaxCodeInputLength && core.All(ch => ch is (>= 'A' and <= 'Z') or (>= '0' and <= '9'))
            ? null
            : $"{AgentTerms.Cap(what)} không hợp lệ.";
    }

    public static string? ValidateFullName(string? name)
    {
        string n = NormalizeFullName(name);
        if (n.Length == 0)
        {
            return "Vui lòng nhập họ và tên.";
        }

        return n.Length is >= MinFullNameLength and <= MaxFullNameLength ? null : "Họ và tên từ 2 đến 100 ký tự.";
    }

    /// <summary>Tab "Đã có tài khoản". Returns the request or the first error (and which field it concerns).</summary>
    public static JoinValidation BuildPin(string? code, string? pin)
    {
        if (ValidateStudentCode(code) is { } e1) return JoinValidation.Fail(e1, JoinField.StudentCode);
        if (ValidatePin(pin) is { } e2) return JoinValidation.Fail(e2, JoinField.Pin);
        return JoinValidation.Ok(StudentJoinRequest.ForPin(NormalizeStudentCode(code), pin!));
    }

    /// <summary>Tab "Kích hoạt lần đầu".</summary>
    public static JoinValidation BuildActivate(string? code, string? activationCode, string? pin, string? confirm)
    {
        if (ValidateStudentCode(code) is { } e1) return JoinValidation.Fail(e1, JoinField.StudentCode);
        if (ValidateJoinCode(activationCode, "mã kích hoạt lớp") is { } e2) return JoinValidation.Fail(e2, JoinField.ActivationCode);
        if (ValidateNewPin(pin, confirm) is { } e3)
        {
            return JoinValidation.Fail(e3, IsValidPin(pin) ? JoinField.PinConfirm : JoinField.Pin);
        }

        return JoinValidation.Ok(StudentJoinRequest.ForActivate(NormalizeStudentCode(code), NormalizeJoinCode(activationCode), pin!));
    }

    /// <summary>Tab "Vào bằng mã phòng".</summary>
    public static JoinValidation BuildCode(string? roomCode, string? code, string? fullName)
    {
        if (ValidateJoinCode(roomCode, "mã phòng") is { } e1) return JoinValidation.Fail(e1, JoinField.RoomCode);
        if (ValidateStudentCode(code) is { } e2) return JoinValidation.Fail(e2, JoinField.StudentCode);
        if (ValidateFullName(fullName) is { } e3) return JoinValidation.Fail(e3, JoinField.FullName);
        return JoinValidation.Ok(StudentJoinRequest.ForCode(NormalizeJoinCode(roomCode), NormalizeStudentCode(code), NormalizeFullName(fullName)));
    }
}

public enum JoinField
{
    None,
    StudentCode,
    Pin,
    PinConfirm,
    ActivationCode,
    RoomCode,
    FullName,
}

public sealed record JoinValidation(StudentJoinRequest? Request, string? Error, JoinField Field)
{
    public bool IsValid => Request != null;

    public static JoinValidation Ok(StudentJoinRequest request) => new(request, null, JoinField.None);

    public static JoinValidation Fail(string error, JoinField field) => new(null, error, field);
}
