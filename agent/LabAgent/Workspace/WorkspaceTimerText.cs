using System.Globalization;

namespace LabAgent.Workspace;

/// <summary>Colour of the timer window (docs/04 §15).</summary>
public enum WorkspaceTone
{
    Normal,
    Warning, // ≤ 5 minutes left: orange
    Overdue, // past the deadline: red
    Done,    // submitted: green
    Error,   // download / submit failed
}

/// <summary>What the timer window shows: big line (countdown / state), small status line, tone.</summary>
public sealed record WorkspaceTimerDisplay(string Main, string? Status, WorkspaceTone Tone);

/// <summary>v1.10 pure texts of <c>UI/WorkspaceTimerForm</c> (docs/04 §15) – tested without any Form.</summary>
public static class WorkspaceTimerText
{
    public static readonly TimeSpan WarningThreshold = TimeSpan.FromMinutes(5);
    public const string OverdueText = "Đã hết giờ – chờ giảng viên thu bài";
    public const string PreparingText = "Đang nhận đề…";
    public const string DownloadFailedText = "Nhận đề lỗi – báo giảng viên";
    public const string SubmittingText = "Đang nộp bài…";
    public const string SubmitFailedText = "Nộp bài lỗi – giảng viên sẽ thu lại";

    /// <summary>"mm:ss", or "h:mm:ss" from one hour on (negative → 00:00).</summary>
    public static string FormatRemaining(TimeSpan remaining)
    {
        if (remaining < TimeSpan.Zero)
        {
            remaining = TimeSpan.Zero;
        }

        long total = (long)Math.Ceiling(remaining.TotalSeconds); // 59.2 s left shows 01:00 → 00:59, never 00:00 early
        long h = total / 3600, m = total % 3600 / 60, s = total % 60;
        return h > 0
            ? string.Create(CultureInfo.InvariantCulture, $"{h}:{m:00}:{s:00}")
            : string.Create(CultureInfo.InvariantCulture, $"{m:00}:{s:00}");
    }

    /// <summary>Whole minutes past the deadline (floor, ≥ 0).</summary>
    public static int LateMinutes(DateTimeOffset deadline, DateTimeOffset now)
        => now <= deadline ? 0 : (int)Math.Min(int.MaxValue, Math.Floor((now - deadline).TotalMinutes));

    public static WorkspaceTimerDisplay Compute(WorkspaceView view, DateTimeOffset now)
    {
        switch (view.Phase)
        {
            case WorkspacePhase.Submitted:
            {
                string at = (view.SubmittedAt ?? now).ToLocalTime().ToString("HH:mm", CultureInfo.InvariantCulture);
                return new WorkspaceTimerDisplay($"Đã nộp lúc {at} ✓", view.Detail, WorkspaceTone.Done);
            }

            case WorkspacePhase.Submitting:
                return new WorkspaceTimerDisplay(SubmittingText, null, WorkspaceTone.Normal);
        }

        string? status = view.Phase switch
        {
            WorkspacePhase.Preparing => PreparingText,
            WorkspacePhase.DownloadFailed => DownloadFailedText,
            WorkspacePhase.SubmitFailed => SubmitFailedText,
            _ => null,
        };
        bool failed = view.Phase is WorkspacePhase.DownloadFailed or WorkspacePhase.SubmitFailed;

        if (view.Deadline is not { } deadline)
        {
            return new WorkspaceTimerDisplay("Không giới hạn thời gian", status, failed ? WorkspaceTone.Error : WorkspaceTone.Normal);
        }

        TimeSpan remaining = deadline - now;
        if (remaining <= TimeSpan.Zero)
        {
            int late = LateMinutes(deadline, now);
            string lateText = late >= 1 ? $"Trễ {late} phút" : "Vừa hết giờ";
            return new WorkspaceTimerDisplay(OverdueText, status != null ? $"{lateText} · {status}" : lateText, WorkspaceTone.Overdue);
        }

        WorkspaceTone tone = failed ? WorkspaceTone.Error : remaining <= WarningThreshold ? WorkspaceTone.Warning : WorkspaceTone.Normal;
        return new WorkspaceTimerDisplay($"Còn {FormatRemaining(remaining)}", status, tone);
    }
}
