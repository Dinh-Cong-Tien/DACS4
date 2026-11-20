using System.Globalization;

namespace LabAgent.Core;

/// <summary>
/// v1.7 details shown under the lock-screen message (docs/04 §3): who locked the machine, when, and the countdown of a
/// time-limited lock (<c>LOCK_MACHINE.autoUnlockSeconds</c>). The Server performs the unlock; the countdown is only
/// informative (at 00:00 it reads "sắp mở khóa"). Pure / immutable so the text is unit-tested without WinForms.
/// </summary>
public sealed record LockInfo(string? From, DateTimeOffset LockedAt, DateTimeOffset? AutoUnlockAt)
{
    public const int MaxFromLength = 100;

    /// <summary>From a LOCK_MACHINE payload received at <paramref name="now"/> (bad / missing values → no countdown).</summary>
    public static LockInfo FromPayload(string? from, int? autoUnlockSeconds, DateTimeOffset now)
    {
        string? who = string.IsNullOrWhiteSpace(from) ? null : from.Trim();
        if (who is { Length: > MaxFromLength })
        {
            who = who[..MaxFromLength];
        }

        DateTimeOffset? at = autoUnlockSeconds is > 0 and <= 4 * 60 * 60 ? now.AddSeconds(autoUnlockSeconds.Value) : null;
        return new LockInfo(who, now, at);
    }

    /// <summary>"Khóa bởi Nguyễn Văn A lúc 09:30 · Tự mở khóa sau 04:59" (parts omitted when unknown).</summary>
    public string DetailText(DateTimeOffset now)
    {
        string head = From == null
            ? $"Khóa lúc {LockedAt.LocalDateTime.ToString("HH:mm", CultureInfo.InvariantCulture)}"
            : $"Khóa bởi {From} lúc {LockedAt.LocalDateTime.ToString("HH:mm", CultureInfo.InvariantCulture)}";
        if (AutoUnlockAt is not { } at)
        {
            return head;
        }

        TimeSpan left = at - now;
        if (left <= TimeSpan.Zero)
        {
            return head + " · Sắp mở khóa…";
        }

        string countdown = left.TotalHours >= 1
            ? $"{(int)left.TotalHours}:{left.Minutes:00}:{left.Seconds:00}"
            : $"{left.Minutes:00}:{left.Seconds:00}";
        return head + $" · Tự mở khóa sau {countdown} (lúc {at.LocalDateTime.ToString("HH:mm", CultureInfo.InvariantCulture)})";
    }
}
