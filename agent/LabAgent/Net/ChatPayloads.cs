using System.Text;
using System.Text.Json.Serialization;

namespace LabAgent.Net;

/// <summary>
/// v1.11 <c>0x0037 STUDENT_MESSAGE</c> (A→S, docs/01 §3): the user messages the teacher. <c>text</c> 1–500 chars (trimmed,
/// cut by <see cref="Create"/>); <c>replyTo</c> = the teacher's <c>messageId</c> being answered; <c>studentCode</c> /
/// <c>studentName</c> from <c>STUDENT_STATUS</c> when admitted. Optional fields are omitted (not <c>null</c>) when empty.
/// </summary>
public sealed record StudentMessagePayload(
    [property: JsonPropertyName("text")] string Text,
    [property: JsonPropertyName("replyTo"), JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? ReplyTo,
    [property: JsonPropertyName("studentCode"), JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? StudentCode,
    [property: JsonPropertyName("studentName"), JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? StudentName,
    [property: JsonPropertyName("to"), JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? To = null)
{
    public const int MaxTextLength = 500;

    /// <summary>
    /// Null when nothing is left to send (empty / whitespace text). Line breaks are kept, other control characters
    /// removed, over-long text cut to 500 (never inside a surrogate pair). An invalid <paramref name="replyTo"/> is dropped.
    /// </summary>
    /// <param name="toAdmin">v1.22: message the administrator (<c>"to":"ADMIN"</c>) instead of the teacher (field omitted).</param>
    public static StudentMessagePayload? Create(string? text, string? replyTo, Core.StudentIdentity? student, bool toAdmin = false)
    {
        string t = ChatText.Clean(text, MaxTextLength, keepLineBreaks: true);
        if (t.Length == 0)
        {
            return null;
        }

        string? code = string.IsNullOrWhiteSpace(student?.Code) ? null : student!.Code.Trim();
        string? name = string.IsNullOrWhiteSpace(student?.Name) ? null : student!.Name.Trim();
        return new StudentMessagePayload(t, TeacherMessage.CleanMessageId(replyTo), code, name,
            toAdmin ? TeacherMessage.AdminAudience : null);
    }
}

/// <summary>
/// v1.11 <c>0x0038 HAND_RAISE</c> (A→S): <c>raised</c> true = "Giơ tay" (again → only updates the note), false = "Hạ tay".
/// <c>note</c> ≤ 100 chars, omitted when empty or when lowering.
/// </summary>
public sealed record HandRaisePayload(
    [property: JsonPropertyName("raised")] bool Raised,
    [property: JsonPropertyName("note"), JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? Note)
{
    public const int MaxNoteLength = 100;

    public static HandRaisePayload Create(bool raised, string? note)
    {
        string n = raised ? ChatText.Clean(note, MaxNoteLength, keepLineBreaks: false) : string.Empty;
        return new HandRaisePayload(raised, n.Length == 0 ? null : n);
    }
}

/// <summary>
/// v1.11 <c>0x0039 HAND_STATE</c> as received (S→A). <c>position</c> is read as a number so <c>2.0</c> is accepted too;
/// validated by <c>Chat.HandUpdate.FromPayload</c>.
/// </summary>
public sealed record HandStatePayload(
    [property: JsonPropertyName("raised")] bool? Raised,
    [property: JsonPropertyName("position")] double? Position,
    [property: JsonPropertyName("loweredBy")] string? LoweredBy,
    [property: JsonPropertyName("reason")] string? Reason);

/// <summary>Text clean-up shared by the v1.11 chat payloads. Pure.</summary>
public static class ChatText
{
    /// <summary>
    /// Trims, normalises line breaks (kept as '\n' or turned into spaces), turns tabs into spaces, removes other control
    /// characters and cuts to <paramref name="maxLength"/> without splitting a surrogate pair. Null / blank → "".
    /// </summary>
    public static string Clean(string? text, int maxLength, bool keepLineBreaks)
    {
        if (string.IsNullOrWhiteSpace(text))
        {
            return string.Empty;
        }

        var sb = new StringBuilder(text.Length);
        foreach (char c in text.Replace("\r\n", "\n").Replace('\r', '\n'))
        {
            if (c == '\n')
            {
                sb.Append(keepLineBreaks ? '\n' : ' ');
            }
            else if (c == '\t')
            {
                sb.Append(' ');
            }
            else if (!char.IsControl(c))
            {
                sb.Append(c);
            }
        }

        string cleaned = sb.ToString().Trim();
        if (cleaned.Length > maxLength)
        {
            int cut = maxLength;
            if (char.IsHighSurrogate(cleaned[cut - 1]))
            {
                cut--;
            }

            cleaned = cleaned[..cut].TrimEnd();
        }

        return cleaned;
    }

    /// <summary>One-line preview of <paramref name="text"/> (line breaks → spaces), "…" when cut.</summary>
    public static string Snippet(string? text, int maxLength)
    {
        string oneLine = Clean(text, int.MaxValue, keepLineBreaks: false);
        if (oneLine.Length <= maxLength)
        {
            return oneLine;
        }

        int cut = Math.Max(1, maxLength - 1);
        if (char.IsHighSurrogate(oneLine[cut - 1]))
        {
            cut--;
        }

        return oneLine[..cut].TrimEnd() + "…";
    }
}
