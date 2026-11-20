using System.Diagnostics;
using LabAgent.Logging;

namespace LabAgent.Monitoring;

/// <summary>
/// REBOOT / SHUTDOWN (docs/04 §8) through <c>shutdown.exe</c>. v1.7: the teacher chooses the countdown
/// (<c>delaySeconds</c> 0–600, default 5) so students can save their work, and <c>CANCEL_POWER</c> aborts it with
/// <c>shutdown /a</c>. The Windows comment shows the teacher and the reason in the system notification as well.
/// </summary>
public static class PowerCommands
{
    public static void Reboot(int delaySeconds = 5, string? comment = null) => Run(BuildArguments(true, delaySeconds, comment));

    public static void Shutdown(int delaySeconds = 5, string? comment = null) => Run(BuildArguments(false, delaySeconds, comment));

    /// <summary>v1.7 CANCEL_POWER: abort a pending shutdown / restart (no-op error when nothing is pending).</summary>
    public static void Abort() => Run("/a");

    /// <summary>
    /// Pure (unit-tested): <c>/r|/s /t N /c "…"</c>. N clamped to 0–600; the comment is cut to 200 chars and quotes /
    /// control characters are removed so it can never break out of the argument.
    /// </summary>
    public static string BuildArguments(bool reboot, int delaySeconds, string? comment)
    {
        int t = Math.Clamp(delaySeconds, 0, 600);
        string text = SanitizeComment(comment) is { Length: > 0 } c ? c
            : reboot ? "Hybrid LabMaster: khởi động lại" : "Hybrid LabMaster: tắt máy";
        return $"{(reboot ? "/r" : "/s")} /t {t} /c \"{text}\"";
    }

    public static string SanitizeComment(string? comment)
    {
        if (string.IsNullOrWhiteSpace(comment))
        {
            return string.Empty;
        }

        var chars = comment.Where(ch => ch != '"' && !char.IsControl(ch)).ToArray();
        string s = new string(chars).Trim();
        return s.Length > 200 ? s[..200] : s;
    }

    private static void Run(string arguments)
    {
        try
        {
            Log.Warn($"Power command: shutdown {arguments}");
            using Process? p = Process.Start(new ProcessStartInfo("shutdown", arguments)
            {
                CreateNoWindow = true,
                UseShellExecute = false,
            });
        }
        catch (Exception ex) when (ex is System.ComponentModel.Win32Exception or InvalidOperationException)
        {
            Log.Error("Power command failed", ex);
        }
    }
}
