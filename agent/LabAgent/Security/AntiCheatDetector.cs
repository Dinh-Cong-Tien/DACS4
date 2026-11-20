using System.Management;
using LabAgent.Logging;

namespace LabAgent.Security;

/// <summary>Result of <see cref="AntiCheatDetector.CheckBeforeExam"/>.</summary>
public readonly record struct PreExamCheck(bool IsVm, int ScreenCount);

/// <summary>
/// Anti-VM via WMI (docs/04 §9, task 5.3). The check runs ONCE on a background thread at startup and is cached —
/// WMI must never run on the UI thread (it owns the keyboard hook). WMI errors → "not a VM".
/// </summary>
public sealed class AntiCheatDetector
{
    private readonly Task<bool> _isVm;

    public AntiCheatDetector()
    {
        _isVm = Task.Run(IsVirtualMachine);
    }

    /// <summary>Cached VM result (completes within a few seconds of startup).</summary>
    public Task<bool> IsVmTask => _isVm;

    /// <summary>
    /// Cached VM flag + current screen count. If WMI has not finished yet (agent just started) it is treated as
    /// "not a VM" rather than blocking the UI thread.
    /// </summary>
    public PreExamCheck CheckBeforeExam()
        => new(_isVm.IsCompletedSuccessfully && _isVm.Result, DisplayMonitor.CurrentScreenCount());

    public static bool IsVirtualMachine()
    {
        try
        {
            using var searcher = new ManagementObjectSearcher("SELECT Manufacturer, Model FROM Win32_ComputerSystem");
            using ManagementObjectCollection results = searcher.Get();
            foreach (ManagementBaseObject obj in results)
            {
                using (obj)
                {
                    string manufacturer = obj["Manufacturer"]?.ToString() ?? string.Empty;
                    string model = obj["Model"]?.ToString() ?? string.Empty;
                    bool vm = IsVmSignature(manufacturer, model);
                    Log.Info($"VM check: Manufacturer='{manufacturer}', Model='{model}' → {(vm ? "VIRTUAL MACHINE" : "physical")}");
                    if (vm)
                    {
                        return true;
                    }
                }
            }
        }
        catch (Exception ex)
        {
            Log.Warn("VM check failed (WMI); assuming physical machine", ex);
        }

        return false;
    }

    /// <summary>docs/04 §9 rules. Hyper-V only when Manufacturer is Microsoft AND Model contains "virtual" (Surface ≠ VM).</summary>
    public static bool IsVmSignature(string? manufacturer, string? model)
    {
        string m = (manufacturer ?? string.Empty).ToLowerInvariant();
        string mo = (model ?? string.Empty).ToLowerInvariant();
        return m.Contains("vmware") || mo.Contains("vmware")
            || mo.Contains("virtualbox") || m.Contains("innotek")
            || m.Contains("qemu") || mo.Contains("kvm") || m.Contains("xen")
            || m.Contains("parallels")
            || (m.Contains("microsoft corporation") && mo.Contains("virtual"));
    }
}
