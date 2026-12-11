namespace LabAgent.Core;

/// <summary>
/// docs/04 §1: timers measure elapsed time on the monotonic clock (<see cref="Environment.TickCount64"/>), never on
/// the wall clock — Windows time sync / a manual clock change must not stretch or cut a timeout. This exposes that
/// clock as a <see cref="DateTime"/> so the existing <c>Func&lt;DateTime&gt;</c>-based timers keep their shape:
/// only DIFFERENCES between two values are meaningful (the absolute value is not the time of day).
/// </summary>
public static class MonotonicClock
{
    /// <summary>Arbitrary fixed epoch, far enough from <see cref="DateTime.MinValue"/> that "never" fields compare as long ago.</summary>
    public static readonly DateTime Epoch = new(2000, 1, 1, 0, 0, 0, DateTimeKind.Utc);

    /// <summary>Monotonic "now" (DateTime-shaped). Use for elapsed-time comparisons only.</summary>
    public static DateTime Now => FromTickCount(Environment.TickCount64);

    /// <summary>Pure: maps a <see cref="Environment.TickCount64"/> reading to the DateTime-shaped monotonic scale.</summary>
    public static DateTime FromTickCount(long tickCountMs) => Epoch.AddMilliseconds(tickCountMs);
}
