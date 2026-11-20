using System.Diagnostics;
using System.Runtime.InteropServices;
using LabAgent.Logging;
using LabAgent.Net;

namespace LabAgent.Monitoring;

/// <summary>CPU / RAM / system-disk usage in % (docs/04 §6, task 2.2). Called from the heartbeat loop every 2 s.</summary>
public sealed class MetricCollector : IDisposable
{
    private readonly object _gate = new();
    private PerformanceCounter? _cpu;
    private bool _cpuFailed;

    public MetricCollector()
    {
        try
        {
            _cpu = new PerformanceCounter("Processor", "% Processor Time", "_Total", readOnly: true);
            _cpu.NextValue(); // the first NextValue() always returns 0
        }
        catch (Exception ex) when (ex is InvalidOperationException or UnauthorizedAccessException or System.ComponentModel.Win32Exception or PlatformNotSupportedException)
        {
            Log.Warn("CPU performance counter unavailable; CPU will be reported as 0", ex);
            _cpu?.Dispose();
            _cpu = null;
            _cpuFailed = true;
        }
    }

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
