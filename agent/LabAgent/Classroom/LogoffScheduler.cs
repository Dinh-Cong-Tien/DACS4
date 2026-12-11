using System.Runtime.InteropServices;
using LabAgent.Logging;

namespace LabAgent.Classroom;

/// <summary>
/// v1.19 <c>LOGOFF</c> (docs/04 §19): <c>shutdown.exe</c> cannot delay a log-off, so the Agent keeps its own timer and
/// calls <c>ExitWindowsEx(EWX_LOGOFF | EWX_FORCEIFHUNG)</c> when it fires (apps get the normal "save?" chance; hung ones
/// are closed). <c>CANCEL_POWER</c> → <see cref="Cancel"/>. A newer LOGOFF replaces the pending one.
/// </summary>
public sealed class LogoffScheduler : IDisposable
{
    private const uint EwxLogoff = 0x00000000;
    private const uint EwxForceIfHung = 0x00000010;
    private const uint ShtdnReasonFlagPlanned = 0x80000000;

    private readonly Action _logoff;
    private readonly object _gate = new();
    private System.Threading.Timer? _timer;

    /// <param name="logoff">Test seam; default = ExitWindowsEx.</param>
    public LogoffScheduler(Action? logoff = null)
    {
        _logoff = logoff ?? ExitWindows;
    }

    public bool IsPending
    {
        get
        {
            lock (_gate)
            {
                return _timer != null;
            }
        }
    }

    public void Schedule(int delaySeconds)
    {
        int ms = Math.Clamp(delaySeconds, 0, 600) * 1000;
        lock (_gate)
        {
            _timer?.Dispose();
            System.Threading.Timer? t = null;
            t = new System.Threading.Timer(_ => Fire(t!), null, Timeout.Infinite, Timeout.Infinite);
            _timer = t;
            t.Change(ms, Timeout.Infinite);
        }

        Log.Warn($"LOGOFF scheduled in {ms / 1000} s");
    }

    /// <returns>true when a pending log-off was cancelled.</returns>
    public bool Cancel()
    {
        lock (_gate)
        {
            if (_timer == null)
            {
                return false;
            }

            _timer.Dispose();
            _timer = null;
        }

        Log.Info("LOGOFF cancelled");
        return true;
    }

    private void Fire(System.Threading.Timer t)
    {
        lock (_gate)
        {
            if (!ReferenceEquals(_timer, t))
            {
                return; // cancelled / replaced meanwhile
            }

            _timer.Dispose();
            _timer = null;
        }

        try
        {
            Log.Warn("LOGOFF: logging off the Windows session now");
            _logoff();
        }
        catch (Exception ex)
        {
            Log.Error("LOGOFF failed", ex);
        }
    }

    private static void ExitWindows()
    {
        if (!ExitWindowsEx(EwxLogoff | EwxForceIfHung, ShtdnReasonFlagPlanned))
        {
            Log.Warn($"ExitWindowsEx failed: {Marshal.GetLastWin32Error()}");
        }
    }

    [DllImport("user32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool ExitWindowsEx(uint uFlags, uint dwReason);

    public void Dispose() => Cancel();
}
