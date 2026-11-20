using System.Collections.Concurrent;
using System.Globalization;
using System.Text;

namespace LabAgent.Logging;

/// <summary>
/// Thread-safe asynchronous file logger: <c>%LOCALAPPDATA%\HybridLabMaster\logs\agent-yyyyMMdd.log</c>, 7 files kept
/// (docs/04 §0). Callers only enqueue a line (no IO on the caller's thread — the UI thread owns the keyboard hook and
/// must never block on disk, docs/04 §2 rule 6); one background thread writes the file. The queue is bounded:
/// when full, new lines are dropped and counted. Any IO failure is swallowed — logging must never stop the agent.
/// </summary>
public static class Log
{
    /// <summary>Maximum queued lines before new ones are dropped.</summary>
    public const int MaxQueuedLines = 10_000;

    private const int KeepFiles = 7;
    private static readonly ConcurrentQueue<(DateTime Time, string Text)> Queue = new();
    private static readonly AutoResetEvent Signal = new(false);
    private static readonly object StartGate = new();
    private static Thread? _writer;
    private static int _queued;
    private static long _dropped;
    private static volatile bool _disabled;
    private static string? _directory;
    private static string? _currentDay;

    /// <summary>Unit tests turn file output off.</summary>
    public static bool FileOutputEnabled { get; set; } = true;

    /// <summary>Lines dropped because the queue was full (diagnostics / tests).</summary>
    public static long DroppedLines => Interlocked.Read(ref _dropped);

    public static void Debug(string message) => Write("DEBUG", message, null);

    public static void Info(string message) => Write("INFO", message, null);

    public static void Warn(string message, Exception? ex = null) => Write("WARN", message, ex);

    public static void Error(string message, Exception? ex = null) => Write("ERROR", message, ex);

    /// <summary>
    /// Waits (at most <paramref name="timeout"/>) until every queued line has been written. Called on exit.
    /// Returns false on timeout.
    /// </summary>
    public static bool Flush(TimeSpan timeout)
    {
        if (_writer == null)
        {
            return true;
        }

        DateTime until = DateTime.UtcNow + timeout;
        Signal.Set();
        while (Volatile.Read(ref _queued) > 0)
        {
            if (DateTime.UtcNow >= until)
            {
                return false;
            }

            Thread.Sleep(10);
        }

        return true;
    }

    private static void Write(string level, string message, Exception? ex)
    {
        DateTime now = DateTime.Now;
        var line = new StringBuilder(128)
            .Append(now.ToString("yyyy-MM-dd HH:mm:ss.fff", CultureInfo.InvariantCulture))
            .Append(" [").Append(level).Append("] ")
            .Append('[').Append(Environment.CurrentManagedThreadId.ToString(CultureInfo.InvariantCulture)).Append("] ")
            .Append(message);
        if (ex != null)
        {
            line.Append(" | ").Append(ex.GetType().Name).Append(": ").Append(ex.Message);
        }

        string text = line.ToString();
        System.Diagnostics.Debug.WriteLine(text);
        if (!FileOutputEnabled || _disabled)
        {
            return;
        }

        if (Interlocked.Increment(ref _queued) > MaxQueuedLines)
        {
            Interlocked.Decrement(ref _queued);
            Interlocked.Increment(ref _dropped);
            return;
        }

        Queue.Enqueue((now, text));
        EnsureWriter();
        Signal.Set();
    }

    private static void EnsureWriter()
    {
        if (_writer != null)
        {
            return;
        }

        lock (StartGate)
        {
            if (_writer != null)
            {
                return;
            }

            var thread = new Thread(WriterLoop)
            {
                IsBackground = true,
                Name = "LogWriter",
                Priority = ThreadPriority.BelowNormal,
            };
            thread.Start();
            _writer = thread;
            AppDomain.CurrentDomain.ProcessExit += (_, _) => Flush(TimeSpan.FromSeconds(1));
        }
    }

    private static void WriterLoop()
    {
        var batch = new StringBuilder(4096);
        while (true)
        {
            Signal.WaitOne(1000);
            while (!Queue.IsEmpty)
            {
                batch.Clear();
                string? day = null;
                int taken = 0;
                while (taken < 500 && Queue.TryPeek(out var item))
                {
                    string itemDay = item.Time.ToString("yyyyMMdd", CultureInfo.InvariantCulture);
                    if (day != null && itemDay != day)
                    {
                        break; // midnight: write the rest into the next day's file
                    }

                    Queue.TryDequeue(out _);
                    day = itemDay;
                    batch.Append(item.Text).Append(Environment.NewLine);
                    taken++;
                }

                if (day != null)
                {
                    WriteBatch(day, batch.ToString());
                }

                Interlocked.Add(ref _queued, -taken);
            }
        }
    }

    private static void WriteBatch(string day, string text)
    {
        if (_disabled)
        {
            return;
        }

        try
        {
            _directory ??= Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "HybridLabMaster", "logs");
            if (_currentDay != day)
            {
                Directory.CreateDirectory(_directory);
                _currentDay = day;
                Cleanup();
            }

            File.AppendAllText(Path.Combine(_directory, $"agent-{day}.log"), text, Encoding.UTF8);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or System.Security.SecurityException or NotSupportedException or ArgumentException)
        {
            // Logger failure must not crash the agent; give up on file output if the directory is unusable.
            if (_currentDay == null)
            {
                _disabled = true;
            }
        }
    }

    private static void Cleanup()
    {
        try
        {
            foreach (string old in Directory.GetFiles(_directory!, "agent-*.log")
                         .OrderByDescending(f => f, StringComparer.OrdinalIgnoreCase)
                         .Skip(KeepFiles))
            {
                File.Delete(old);
            }
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            // ignore
        }
    }
}
