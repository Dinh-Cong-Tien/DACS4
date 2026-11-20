namespace LabAgent.Logging;

/// <summary>
/// Rate limiter for repetitive log lines (discovery replies every 2 s, reconnect failures every 3 s...): a key may be
/// logged at most once per <see cref="Interval"/>. Thread-safe; the key set is bounded (cleared when it grows large).
/// Uses the monotonic <see cref="Environment.TickCount64"/> clock unless a clock is injected (tests).
/// </summary>
public sealed class LogThrottle
{
    private const int MaxKeys = 256;

    private readonly Func<long> _clockMs;
    private readonly Dictionary<string, long> _last = new(StringComparer.Ordinal);

    public LogThrottle(TimeSpan interval, Func<long>? clockMs = null)
    {
        Interval = interval;
        _clockMs = clockMs ?? (static () => Environment.TickCount64);
    }

    public TimeSpan Interval { get; }

    /// <summary>True when <paramref name="key"/> was never logged or its last log is at least <see cref="Interval"/> old.</summary>
    public bool ShouldLog(string key)
    {
        long now = _clockMs();
        lock (_last)
        {
            if (_last.TryGetValue(key, out long last) && now - last < (long)Interval.TotalMilliseconds)
            {
                return false;
            }

            if (_last.Count >= MaxKeys)
            {
                _last.Clear(); // many distinct sources (scan / spoofed IPs): forget, never grow unbounded
            }

            _last[key] = now;
            return true;
        }
    }
}
