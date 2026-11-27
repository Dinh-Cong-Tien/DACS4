using System.Globalization;

namespace LabAgent.Core;

/// <summary>
/// v1.8.4 (docs/04 §3): texts of the tray balloon shown by the "đóng băng" screen lock, which no longer covers the
/// desktop. Pure so it is unit-tested without WinForms. Balloon text is limited by Windows (~255 chars) → trimmed.
/// </summary>
public static class LockNotice
{
    public const int MaxLength = 250;

    /// <summary>"Máy đang bị khóa bởi Nguyễn Văn A – bàn phím và chuột tạm ngưng. «message» · Tự mở khóa lúc 09:40".</summary>
    public static string LockedText(string? message, LockInfo? info, string? managerWord)
    {
        string who = info?.From ?? (string.IsNullOrWhiteSpace(managerWord) ? "người quản lý" : managerWord.Trim());
        string text = $"Máy đang bị khóa bởi {who} – bàn phím và chuột tạm ngưng, màn hình giữ nguyên.";
        if (!string.IsNullOrWhiteSpace(message))
        {
            text += " " + message.Trim();
        }

        if (info?.AutoUnlockAt is { } at)
        {
            text += $" · Tự mở khóa lúc {at.LocalDateTime.ToString("HH:mm", CultureInfo.InvariantCulture)}";
        }

        return text.Length <= MaxLength ? text : text[..(MaxLength - 1)] + "…";
    }

    public static string UnlockedText() => "Máy đã được mở khóa – bạn có thể dùng bàn phím và chuột bình thường.";
}
