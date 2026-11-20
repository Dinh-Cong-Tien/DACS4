using System.Management;
using LabAgent.Logging;
using LabAgent.Net;

namespace LabAgent.Monitoring;

/// <summary>
/// Hardware specs sent once in HANDSHAKE_REQ.specs (task 2.2). WMI can take seconds the first time, so
/// <see cref="CollectAsync"/> runs on a background thread at startup and the result is cached.
/// </summary>
public static class HardwareSpecs
{
    public static Task<HardwareSpecsDto?> CollectAsync() => Task.Run(Collect);

    public static HardwareSpecsDto? Collect()
    {
        try
        {
            string os = QueryFirst("SELECT Caption, OSArchitecture FROM Win32_OperatingSystem", o =>
            {
                string caption = (o["Caption"]?.ToString() ?? "Windows").Trim();
                string arch = o["OSArchitecture"]?.ToString()?.Trim() ?? string.Empty;
                return arch.Length > 0 && !caption.Contains(arch, StringComparison.OrdinalIgnoreCase) ? $"{caption} {arch}" : caption;
            }) ?? Environment.OSVersion.VersionString;
            string cpu = QueryFirst("SELECT Name FROM Win32_Processor", o => o["Name"]?.ToString()?.Trim()) ?? "Unknown CPU";

            double ramGb = Math.Round(MetricCollector.GetTotalPhysicalMemory() / 1024.0 / 1024 / 1024, 1);
            double diskGb = 0;
            DriveInfo? drive = MetricCollector.GetSystemDrive();
            if (drive is { IsReady: true })
            {
                diskGb = Math.Round(drive.TotalSize / 1024.0 / 1024 / 1024, 1);
            }

            var specs = new HardwareSpecsDto(os, cpu, ramGb, diskGb);
            Log.Info($"Hardware specs: {specs}");
            return specs;
        }
        catch (Exception ex)
        {
            Log.Warn("Hardware specs collection failed", ex);
            return null;
        }
    }

    private static string? QueryFirst(string wql, Func<ManagementBaseObject, string?> map)
    {
        try
        {
            using var searcher = new ManagementObjectSearcher(wql);
            using ManagementObjectCollection results = searcher.Get();
            foreach (ManagementBaseObject obj in results)
            {
                using (obj)
                {
                    string? value = map(obj);
                    if (!string.IsNullOrWhiteSpace(value))
                    {
                        return value;
                    }
                }
            }
        }
        catch (Exception ex) when (ex is ManagementException or System.Runtime.InteropServices.COMException or UnauthorizedAccessException)
        {
            Log.Warn($"WMI query failed: {wql}", ex);
        }

        return null;
    }
}
