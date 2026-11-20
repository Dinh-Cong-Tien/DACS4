using LabAgent.Net;

namespace LabAgent.Core;

/// <summary>
/// Remembers fail-safe activations until the Server has been told (docs/07 §1c, v1.7). The watchdog unlocks while the
/// Server is unreachable, so the report travels in the NEXT <c>HANDSHAKE_REQ</c> (<c>failSafe</c> field); it is cleared
/// only once a handshake carrying it was ACCEPTED, so a rejected / dropped handshake re-sends it. Several activations
/// before a successful reconnect are merged: the latest time / silence / states win, <c>count</c> accumulates.
/// Thread-safe (UI thread records, the network thread peeks / acknowledges).
/// </summary>
public sealed class FailSafeJournal
{
    private readonly object _gate = new();
    private FailSafeReportDto? _pending;

    /// <summary>Records one activation. <paramref name="states"/> = what was locked (LOCKED / EXAM / BROADCAST).</summary>
    public void Record(DateTimeOffset at, double silenceSeconds, IReadOnlyList<string> states)
    {
        lock (_gate)
        {
            int count = (_pending?.Count ?? 0) + 1;
            _pending = new FailSafeReportDto(
                at.ToString("yyyy-MM-ddTHH:mm:ss.fffzzz", System.Globalization.CultureInfo.InvariantCulture),
                Math.Round(Math.Max(0, silenceSeconds), 1),
                states.Count == 0 ? ["UNKNOWN"] : states.ToArray(),
                count);
        }
    }

    /// <summary>The report to attach to the next handshake (null when nothing happened since the last delivery).</summary>
    public FailSafeReportDto? Peek()
    {
        lock (_gate)
        {
            return _pending;
        }
    }

    /// <summary>
    /// The handshake carrying <paramref name="delivered"/> was accepted: forget it, unless a newer activation replaced it
    /// meanwhile (reference check), which then stays pending for the following handshake.
    /// </summary>
    public void MarkDelivered(FailSafeReportDto? delivered)
    {
        if (delivered == null)
        {
            return;
        }

        lock (_gate)
        {
            if (ReferenceEquals(_pending, delivered))
            {
                _pending = null;
            }
        }
    }

    /// <summary>States that were input-locked when the watchdog fired (priority order, no duplicates).</summary>
    public static IReadOnlyList<string> DescribeStates(bool locked, bool kiosk, bool broadcast)
    {
        var states = new List<string>(3);
        if (kiosk)
        {
            states.Add("EXAM");
        }

        if (locked)
        {
            states.Add("LOCKED");
        }

        if (broadcast)
        {
            states.Add("BROADCAST");
        }

        return states;
    }

    /// <summary>Pure (unit-tested): balloon text for the states that were released.</summary>
    public static string BalloonText(IReadOnlyList<string> states)
    {
        var parts = new List<string>(3);
        if (states.Contains("EXAM"))
        {
            parts.Add("thoát chế độ thi (bài làm vẫn được giữ)");
        }

        if (states.Contains("LOCKED"))
        {
            parts.Add("mở khóa màn hình");
        }

        if (states.Contains("BROADCAST"))
        {
            parts.Add("đóng màn hình trình chiếu");
        }

        string what = parts.Count == 0 ? "trả lại quyền sử dụng" : string.Join(", ", parts);
        return $"Không liên lạc được máy chủ quá 15 giây nên máy đã tự {what}. " +
               $"Khi kết nối lại, {AgentTerms.Current.Manager} sẽ được báo và máy có thể bị khóa lại.";
    }
}
