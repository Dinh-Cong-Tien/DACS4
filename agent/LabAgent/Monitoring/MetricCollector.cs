using System.Diagnostics;
using System.Runtime.InteropServices;
using LabAgent.Logging;
using LabAgent.Net;

namespace LabAgent.Monitoring;

/// <summary>
/// CPU / RAM / system-disk usage in % (docs/04 §6, task 2.2). Called from the heartbeat loop every 2 s.
/// CPU = "Processor Information\% Processor Utility" (what Task Manager shows on Windows 8+ – busy time scaled by the
/// current clock vs. base clock, so turbo counts; can exceed 100 → clamped). Fallback "Processor\% Processor Time"
/// (busy-time only – reads 20–40 % lower than Task Manager on turbo CPUs) when the Utility counter is missing.
/// Both are averages over the interval since the previous read (≈ 2 s).
/// </summary>
public sealed class MetricCollector : IDisposable
{
    private readonly object _gate = new();
    private PerformanceCounter? _cpu;
    private bool _cpuFailed;

    public MetricCollector()
    {
        foreach ((string category, string counter) in CpuCounters)
        {
            try
            {
                _cpu = new PerformanceCounter(category, counter, "_Total", readOnly: true);
                _cpu.NextValue(); // the first NextValue() always returns 0
                CpuCounterName = category + "\\" + counter;
                Log.Info("CPU metric: " + CpuCounterName);
                return;
            }
            catch (Exception ex) when (ex is InvalidOperationException or UnauthorizedAccessException or System.ComponentModel.Win32Exception or PlatformNotSupportedException)
            {
                Log.Warn($"CPU counter {category}\\{counter} unavailable", ex);
                _cpu?.Dispose();
                _cpu = null;
            }
        }

        Log.Warn("No CPU performance counter available; CPU will be reported as 0");
        _cpuFailed = true;
    }

    /// <summary>Counters tried in order: Task-Manager-equivalent first, classic busy-time as fallback.</summary>
    public static readonly (string Category, string Counter)[] CpuCounters =
    {
        ("Processor Information", "% Processor Utility"),
        ("Processor", "% Processor Time"),
    };

    /// <summary>Counter actually used ("Processor Information\% Processor Utility"…), null when none.</summary>
    public string? CpuCounterName { get; private set; }

    public MetricsReport Collect()
    {
        lock (_gate)
        {
            double cpu = 0;
            if (_cpu != null && !_cpuFailed)
            {
                try
                {
                    cpu = _cpu.NextValue();
                }
                catch (Exception ex) when (ex is InvalidOperationException or System.ComponentModel.Win32Exception)
                {
                    Log.Warn("CPU counter read failed", ex);
                }
            }

            return new MetricsReport(Round(cpu), Round(GetMemoryLoad()), Round(GetSystemDiskUsedPercent()));
        }
    }

    public static double Round(double value) => Math.Round(Math.Clamp(double.IsFinite(value) ? value : 0, 0, 100), 1, MidpointRounding.AwayFromZero);

    /// <summary>Machine-wide physical memory load (NOT GC.GetGCMemoryInfo, which is this process only).</summary>
    public static double GetMemoryLoad()
    {
        var status = new MemoryStatusEx { Length = (uint)Marshal.SizeOf<MemoryStatusEx>() };
        return GlobalMemoryStatusEx(ref status) ? status.MemoryLoad : 0;
    }

    public static ulong GetTotalPhysicalMemory()
    {
        var status = new MemoryStatusEx { Length = (uint)Marshal.SizeOf<MemoryStatusEx>() };
        return GlobalMemoryStatusEx(ref status) ? status.TotalPhys : 0;
    }

    public static DriveInfo? GetSystemDrive()
    {
        try
        {
            string? root = Path.GetPathRoot(Environment.SystemDirectory);
            return string.IsNullOrEmpty(root) ? null : new DriveInfo(root);
        }
        catch (ArgumentException)
        {
            return null;
        }
    }

    public static double GetSystemDiskUsedPercent()
    {
        try
        {
            DriveInfo? drive = GetSystemDrive();
            if (drive == null || drive.TotalSize <= 0)
            {
                return 0;
            }

            return (drive.TotalSize - drive.AvailableFreeSpace) * 100.0 / drive.TotalSize;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            return 0;
        }
    }

    public void Dispose()
    {
        lock (_gate)
        {
            _cpu?.Dispose();
            _cpu = null;
        }
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct MemoryStatusEx
    {
        public uint Length;
        public uint MemoryLoad;
        public ulong TotalPhys;
        public ulong AvailPhys;
        public ulong TotalPageFile;
        public ulong AvailPageFile;
        public ulong TotalVirtual;
        public ulong AvailVirtual;
        public ulong AvailExtendedVirtual;
    }

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool GlobalMemoryStatusEx(ref MemoryStatusEx buffer);
}
