using LabAgent.Core;
using LabAgent.Net;

namespace LabAgent.Chat;

/// <summary><c>HAND_STATE.reason</c> (docs/01 §3 0x0039).</summary>
public enum HandReason
{
    Unknown,
    Self,
    Teacher,
    SessionEnd,
    Sync,
}

/// <summary>The hand state shown by the Agent: raised + queue position (1 = first, 0 = not raised / unknown).</summary>
public sealed record HandStatus(bool Raised, int Position)
{
    public static readonly HandStatus Lowered = new(false, 0);
}

/// <summary>A validated <c>HAND_STATE</c>. Pure.</summary>
public sealed record HandUpdate(bool Raised, int Position, string? LoweredBy, HandReason Reason)
{
    public const int MaxPosition = 9999;
    public const int MaxLoweredByLength = 100;

    /// <summary>Null when the payload is missing or has no <c>raised</c>. Position clamped 0–9999 (0 when lowered).</summary>
    public static HandUpdate? FromPayload(HandStatePayload? payload)
    {
        if (payload?.Raised is not { } raised)
        {
            return null;
        }

        int position = 0;
        if (raised && payload.Position is { } p && !double.IsNaN(p))
        {
            position = (int)Math.Clamp(Math.Round(p, MidpointRounding.AwayFromZero), 0, MaxPosition);
        }

        string by = ChatText.Clean(payload.LoweredBy, MaxLoweredByLength, keepLineBreaks: false);
        return new HandUpdate(raised, position, by.Length == 0 ? null : by, ParseReason(payload.Reason));
    }

    public static HandReason ParseReason(string? reason) => reason?.Trim().ToUpperInvariant() switch
    {
        "SELF" => HandReason.Self,
        "TEACHER" => HandReason.Teacher,
        "SESSION_END" => HandReason.SessionEnd,
        "SYNC" => HandReason.Sync,
        _ => HandReason.Unknown,
    };
}

/// <summary>What the UI should do after a <c>HAND_STATE</c>: an optional short notice (tray balloon).</summary>
public sealed record HandEffect(string? Toast)
{
    public static readonly HandEffect None = new((string?)null);
}

/// <summary>
/// v1.11 (docs/04 §16) hand state of this machine. The Server is the authority: the Agent only changes its state on
/// <c>HAND_STATE</c> (never optimistically on click), and forgets it when the connection drops – the Server re-sends
/// <c>HAND_STATE</c> <c>SYNC</c> after the handshake. UI thread only; pure.
/// </summary>
public sealed class HandState
{
    public HandStatus Current { get; private set; } = HandStatus.Lowered;

    public HandEffect Apply(HandUpdate update, AgentTerms? terms = null)
    {
        bool wasRaised = Current.Raised;
        if (update.Raised)
        {
            Current = new HandStatus(true, update.Position);
            return HandEffect.None;
        }

        Current = HandStatus.Lowered;
        if (!wasRaised)
        {
            return HandEffect.None; // nothing was shown: no notice for a SYNC / repeat of "not raised"
        }

        AgentTerms t = terms ?? AgentTerms.Current;
        return update.Reason switch
        {
            HandReason.Teacher => new HandEffect(TeacherLoweredText(t)),
            HandReason.SessionEnd => new HandEffect($"{t.SessionCap} đã kết thúc – đã hạ tay."),
            _ => HandEffect.None, // SELF (the user's own click), SYNC, unknown
        };
    }

    /// <summary>Connection lost / fail-safe: forget the state until the Server's SYNC.</summary>
    public void Reset() => Current = HandStatus.Lowered;

    public static string TeacherLoweredText(AgentTerms t) => $"{t.ManagerCap} đã thấy yêu cầu của bạn";

    /// <summary>"✋ Đang chờ hỗ trợ · thứ N" (no " · thứ N" when the position is unknown).</summary>
    public static string BadgeText(HandStatus status)
        => status.Position > 0 ? $"✋ Đang chờ hỗ trợ · thứ {status.Position}" : "✋ Đang chờ hỗ trợ";
}

/// <summary>Result of a send attempt from the chat window / tray / badge.</summary>
public enum ChatSendResult
{
    Sent,
    Empty,
    Throttled,
    Offline,
    Blocked, // Kiosk exam
}

/// <summary>
/// Client-side throttle (docs/04 §16: "cách tin trước &lt; 2 s → không gửi"). Only a successful acquire counts as a
/// send. Times are monotonic milliseconds (<see cref="Environment.TickCount64"/>). Pure.
/// </summary>
public sealed class SendThrottle
{
    public const long DefaultIntervalMs = 2000;

    private readonly long _intervalMs;
    private long? _lastMs;

    public SendThrottle(long intervalMs = DefaultIntervalMs) => _intervalMs = intervalMs;

    public bool TryAcquire(long nowMs)
    {
        if (_lastMs is { } last && nowMs - last < _intervalMs)
        {
            return false;
        }

        _lastMs = nowMs;
        return true;
    }
}

/// <summary>Tray items "✋ Giơ tay" / "Hạ tay" and "Nhắn …".</summary>
public sealed record ChatTrayState(bool Visible, bool Enabled, string HandText, string ChatItemText)
{
    /// <summary>v1.22: second chat item – the conversation with the administrator (same visibility / enabled rules).</summary>
    public string AdminChatItemText => ChatTrayRules.AdminChatMenuText;
}

/// <summary>
/// v1.11 tray rules (docs/04 §16): hidden during a Kiosk exam, greyed out while not connected to the Server.
/// </summary>
public static class ChatTrayRules
{
    public const string RaiseText = "✋ Giơ tay";
    public const string LowerText = "Hạ tay";

    public static ChatTrayState Compute(bool connected, bool inExam, bool handRaised, AgentTerms? terms = null)
    {
        AgentTerms t = terms ?? AgentTerms.Current;
        return new ChatTrayState(!inExam, connected && !inExam, handRaised ? LowerText : RaiseText, ChatMenuText(t));
    }

    public static string ChatMenuText(AgentTerms t) => $"Nhắn {t.Manager}…";

    /// <summary>v1.22: tray item opening the separate conversation with the administrator.</summary>
    public static readonly string AdminChatMenuText = $"Nhắn {AgentTerms.AdminLabel}…";
}

/// <summary>Inline status texts of the chat window.</summary>
public static class ChatTexts
{
    public const string Throttled = "Gửi chậm lại một chút";
    public const string Offline = "Chưa kết nối máy chủ";
    public const string Blocked = "Không nhắn được khi đang làm bài thi";
}
