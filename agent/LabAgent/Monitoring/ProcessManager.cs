using System.ComponentModel;
using System.Diagnostics;
using LabAgent.Focus;
using LabAgent.Logging;
using LabAgent.Net;

namespace LabAgent.Monitoring;

/// <summary>
/// Process list / kill (docs/04 §7, opcodes 0x0040–0x0043). v1.7: CPU % from two <c>TotalProcessorTime</c> samples
/// 0.5 s apart (background thread), main-window title, and the SAME protected list as focus mode
/// (<see cref="ProtectedProcesses"/>, 36 names + the agent itself) for both the list flag and kill refusal.
/// </summary>
public static class ProcessManager
{
    public const int TopCount = 30;

    /// <summary>A process above this CPU % is listed even when it is not among the top 30 by RAM (CPU hogs).</summary>
    public const double CpuHogPercent = 5.0;

    public static readonly TimeSpan CpuSampleWindow = TimeSpan.FromMilliseconds(500);
    public const int MaxTitleLength = 120;

    public const string Ok = "OK";
    public const string NotFound = "NOT_FOUND";
    public const string AccessDenied = "ACCESS_DENIED";
    public const string Protected = "PROTECTED_PROCESS";

    private static readonly int OwnPid = Environment.ProcessId;
    private static readonly string OwnName = GetOwnName();

    /// <summary>Raw sample of one process (pure data, used by the unit-tested selection / CPU maths).</summary>
    public sealed record Sample(int Pid, string Name, double MemoryMb, TimeSpan? Cpu);

    /// <summary>
    /// Top 30 by working set plus any process ≥ <see cref="CpuHogPercent"/> CPU, ordered by RAM. Blocks for
    /// <see cref="CpuSampleWindow"/>: call it off the UI thread (the dispatcher uses Task.Run).
    /// </summary>
    public static IReadOnlyList<ProcessInfoDto> ListTop()
    {
        Dictionary<int, Sample> first = TakeSamples().ToDictionary(s => s.Pid);
        long t0 = Stopwatch.GetTimestamp();
        Thread.Sleep(CpuSampleWindow);
        List<Sample> second = TakeSamples();
        double wallMs = Stopwatch.GetElapsedTime(t0).TotalMilliseconds;

        var rows = new List<(Sample S, double? Cpu)>(second.Count);
        foreach (Sample s in second)
        {
            double? cpu = first.TryGetValue(s.Pid, out Sample? before) && before.Name == s.Name
                ? CpuPercent(before.Cpu, s.Cpu, wallMs, Environment.ProcessorCount)
                : null;
            rows.Add((s, cpu));
        }

        return Select(rows, TopCount, CpuHogPercent)
            .Select(r => new ProcessInfoDto(r.S.Pid, r.S.Name + ".exe", r.S.MemoryMb, r.Cpu, WindowTitle(r.S.Pid),
                IsProtected(r.S.Pid, r.S.Name)))
            .ToArray();
    }

    /// <summary>
    /// Pure: % of the whole machine used by a process between two <c>TotalProcessorTime</c> readings
    /// (<paramref name="wallMs"/> apart, <paramref name="cores"/> logical CPUs), rounded to 0.1 and clamped 0–100.
    /// Null when either reading is missing (access denied) or the window is empty.
    /// </summary>
    public static double? CpuPercent(TimeSpan? cpuBefore, TimeSpan? cpuAfter, double wallMs, int cores)
    {
        if (cpuBefore is not { } a || cpuAfter is not { } b || wallMs <= 0 || cores <= 0)
        {
            return null;
        }

        double pct = (b - a).TotalMilliseconds / (wallMs * cores) * 100.0;
        return Math.Round(Math.Clamp(pct, 0, 100), 1);
    }

    /// <summary>
    /// Pure: top <paramref name="n"/> by memory ∪ every process ≥ <paramref name="cpuHog"/> %, ordered by memory
    /// descending (ties: higher CPU first).
    /// </summary>
    public static IReadOnlyList<(Sample S, double? Cpu)> Select(IReadOnlyList<(Sample S, double? Cpu)> rows, int n, double cpuHog)
    {
        var byMem = rows.OrderByDescending(r => r.S.MemoryMb).ThenByDescending(r => r.Cpu ?? 0).ToList();
        var chosen = new HashSet<int>(byMem.Take(n).Select(r => r.S.Pid));
        foreach (var r in rows)
        {
            if (r.Cpu >= cpuHog)
            {
                chosen.Add(r.S.Pid);
            }
        }

        return byMem.Where(r => chosen.Contains(r.S.Pid)).ToArray();
    }

    /// <summary>True for the agent itself and the shared protected list (never killed).</summary>
    public static bool IsProtected(int pid, string processName)
        => ProtectedProcesses.IsProtected(processName, pid, OwnPid, OwnName);

    /// <summary>Returns (success, message) with message ∈ OK, NOT_FOUND, ACCESS_DENIED, PROTECTED_PROCESS.</summary>
    public static (bool Success, string Message) Kill(int pid)
    {
        Process process;
        try
        {
            process = Process.GetProcessById(pid);
        }
        catch (ArgumentException)
        {
            return (false, NotFound);
        }

        using (process)
        {
            string name;
            try
            {
                name = process.ProcessName;
            }
            catch (InvalidOperationException)
            {
                return (false, NotFound);
            }

            if (IsProtected(pid, name))
            {
                return (false, Protected);
            }

            try
            {
                process.Kill(entireProcessTree: true);
                Log.Info($"Killed process {name} ({pid})");
                return (true, Ok);
            }
            catch (Win32Exception ex)
            {
                Log.Warn($"Kill {name} ({pid}) denied", ex);
                return (false, AccessDenied);
            }
            catch (InvalidOperationException)
            {
                return (false, NotFound); // already exited
            }
            catch (Exception ex) when (ex is NotSupportedException or AggregateException)
            {
                Log.Warn($"Kill {name} ({pid}) failed", ex);
                return (false, AccessDenied);
            }
        }
    }

    /// <summary>Pure: trims, collapses control characters, cuts to <see cref="MaxTitleLength"/>; empty → null.</summary>
    public static string? CleanTitle(string? title)
    {
        if (string.IsNullOrWhiteSpace(title))
        {
            return null;
        }

        string t = new string(title.Select(c => char.IsControl(c) ? ' ' : c).ToArray()).Trim();
        return t.Length == 0 ? null : t.Length > MaxTitleLength ? t[..MaxTitleLength] : t;
    }

    private static List<Sample> TakeSamples()
    {
        var list = new List<Sample>();
        foreach (Process p in Process.GetProcesses())
        {
            using (p)
            {
                try
                {
                    TimeSpan? cpu;
                    try
                    {
                        cpu = p.TotalProcessorTime;
                    }
                    catch (Exception ex) when (ex is Win32Exception or InvalidOperationException or NotSupportedException)
                    {
                        cpu = null; // protected / elevated process: memory still listed
                    }

                    list.Add(new Sample(p.Id, p.ProcessName, Math.Round(p.WorkingSet64 / 1024.0 / 1024.0, 1), cpu));
                }
                catch (Exception ex) when (ex is Win32Exception or InvalidOperationException or NotSupportedException)
                {
                    // exited or not accessible
                }
            }
        }

        return list;
    }

    private static string? WindowTitle(int pid)
    {
        try
        {
            using Process p = Process.GetProcessById(pid);
            return CleanTitle(p.MainWindowTitle);
        }
        catch (Exception ex) when (ex is ArgumentException or InvalidOperationException or Win32Exception or NotSupportedException)
        {
            return null;
        }
    }

    private static string GetOwnName()
    {
        try
        {
            using Process self = Process.GetCurrentProcess();
            return self.ProcessName;
        }
        catch (Exception)
        {
            return "LabAgent";
        }
    }
}
