using LabAgent.Net;

namespace LabAgent.Chat;

/// <summary>Who wrote a <see cref="ChatEntry"/>.</summary>
public enum ChatSender
{
    Teacher,
    Me,
}

/// <summary>One line of the conversation. <see cref="Seq"/> = arrival order (the display order, never the clock).</summary>
public sealed record ChatEntry(long Seq, ChatSender Sender, string Text, string From, DateTimeOffset At,
    string? MessageId = null, string? ReplyTo = null);

/// <summary>
/// v1.11 (docs/04 §16): in-memory conversation of this Agent run – teacher messages received through
/// <c>SHOW_MESSAGE</c> and the user's own <c>STUDENT_MESSAGE</c>s. Nothing is persisted. Ordered by arrival, capped at
/// <see cref="MaxEntries"/> (oldest dropped). UI thread only; pure (no Forms, no network).
/// </summary>
public sealed class ChatLog
{
    public const int MaxEntries = 200;
    public const string MeLabel = "Bạn";

    private readonly List<ChatEntry> _entries = new();
    private long _seq;

    /// <summary>Raised after every change (UI thread).</summary>
    public event Action? Changed;

    public IReadOnlyList<ChatEntry> Entries => _entries.ToArray();

    public int Count => _entries.Count;

    /// <summary>
    /// A teacher message. The same <paramref name="messageId"/> twice (re-sent after a reconnect) is kept once;
    /// returns the existing entry then.
    /// </summary>
    public ChatEntry AddTeacher(string text, string from, DateTimeOffset at, string? messageId)
    {
        if (messageId != null && FindTeacher(messageId) is { } existing)
        {
            return existing;
        }

        return Add(new ChatEntry(++_seq, ChatSender.Teacher, text, from, at, messageId));
    }

    /// <summary>A message the user sent (already cleaned by <see cref="StudentMessagePayload.Create"/>).</summary>
    public ChatEntry AddOwn(string text, DateTimeOffset at, string? replyTo)
        => Add(new ChatEntry(++_seq, ChatSender.Me, text, MeLabel, at, null, replyTo));

    /// <summary>The latest teacher entry carrying <paramref name="messageId"/>, or null.</summary>
    public ChatEntry? FindTeacher(string? messageId)
    {
        if (string.IsNullOrEmpty(messageId))
        {
            return null;
        }

        for (int i = _entries.Count - 1; i >= 0; i--)
        {
            ChatEntry e = _entries[i];
            if (e.Sender == ChatSender.Teacher && e.MessageId == messageId)
            {
                return e;
            }
        }

        return null;
    }

    /// <summary>One-line preview of the teacher message being answered ("" when unknown).</summary>
    public string ReplySnippet(string? messageId, int maxLength = 80)
        => FindTeacher(messageId) is { } e ? ChatText.Snippet(e.Text, maxLength) : string.Empty;

    private ChatEntry Add(ChatEntry entry)
    {
        _entries.Add(entry);
        if (_entries.Count > MaxEntries)
        {
            _entries.RemoveRange(0, _entries.Count - MaxEntries);
        }

        Changed?.Invoke();
        return entry;
    }
}
