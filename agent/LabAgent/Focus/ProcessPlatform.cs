using System.ComponentModel;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using LabAgent.Logging;

namespace LabAgent.Focus;

/// <summary>
/// One running process as seen by the focus mode. <see cref="Name"/> is lower case with <c>.exe</c>.
/// v1.22: <see cref="SystemComponent"/> = a Windows / driver component that merely runs in the user's session (image under
/// <c>%WINDIR%</c>, Windows Defender, or owned by another account such as SYSTEM) – never closed by the exam lockdown:
/// the student cannot have started it and killing it fails with ACCESS_DENIED (false "KHÔNG tắt được…" alarms).
/// </summary>
public sealed record ProcessEntry(int Pid, string Name, int SessionId, bool SystemComponent = false);

public enum KillStatus
{
    Killed,

    /// <summary>Exited meanwhile, or the PID now belongs to another program: nothing to report.</summary>
    Gone,

    Failed,
}

public readonly record struct KillOutcome(KillStatus Status, string? Error)
{
    public static KillOutcome Killed => new(KillStatus.Killed, null);

    public static KillOutcome Gone => new(KillStatus.Gone, null);

    public static KillOutcome Failed(string error) => new(KillStatus.Failed, error);
}

/// <summary>
/// The only part of the focus mode that touches real processes (docs/04 §13). Abstracted so unit tests use a fake
/// and never list, inspect or kill processes of the developer's machine.
/// </summary>
public interface IProcessPlatform
{
    IReadOnlyList<ProcessEntry> ListProcesses();

    /// <summary>
    /// PIDs that own a visible main window (same rule as <c>Process.MainWindowHandle</c>: unowned, visible top-level
    /// window), mapped to that window's title.
    /// </summary>
    IReadOnlyDictionary<int, string> VisibleMainWindows();

    /// <summary><c>Kill(entireProcessTree: true)</c> if <paramref name="pid"/> still runs <paramref name="expectedName"/>.</summary>
    KillOutcome Kill(int pid, string expectedName);
}

/// <summary>Thin Win32 / <see cref="Process"/> implementation (never unit-tested against the real machine).</summary>
internal sealed class WindowsProcessPlatform : IProcessPlatform
{
    public static string ToExeName(string processName) => processName.ToLowerInvariant() + ".exe";

    public IReadOnlyList<ProcessEntry> ListProcesses()
    {
        Process[] processes = Process.GetProcesses();
        var list = new List<ProcessEntry>(processes.Length);
        foreach (Process p in processes)
        {
            using (p)
            {
                try
                {
                    string name = ToExeName(p.ProcessName);
                    list.Add(new ProcessEntry(p.Id, name, p.SessionId, IsSystemComponentCached(p.Id, name)));
                }
                catch (Exception ex) when (ex is Win32Exception or InvalidOperationException or NotSupportedException)
                {
                    // exited or not accessible
                }
            }
        }

        lock (_systemCache)
        {
            if (_systemCache.Count > list.Count * 2 + 64)
            {
                var alive = new HashSet<int>(list.Select(e => e.Pid));
                foreach (int pid in _systemCache.Keys.Where(k => !alive.Contains(k)).ToList())
                {
                    _systemCache.Remove(pid);
                }
            }
        }

        return list;
    }

    // ------------------------------------------------------------------ v1.22: Windows / driver components

    private readonly Dictionary<int, (string Name, bool System)> _systemCache = new();

    private static readonly string WindowsDir = NormalizeDir(Environment.GetFolderPath(Environment.SpecialFolder.Windows));

    private static readonly string[] SystemDirs =
    {
        WindowsDir,
        NormalizeDir(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "Microsoft", "Windows Defender")),
        NormalizeDir(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "Windows Defender")),
    };

    private static string NormalizeDir(string dir) =>
        string.IsNullOrEmpty(dir) ? "|none|" : dir.TrimEnd('\\') + "\\";

    private bool IsSystemComponentCached(int pid, string name)
    {
        lock (_systemCache)
        {
            if (_systemCache.TryGetValue(pid, out var hit) && hit.Name == name)
            {
                return hit.System;
            }
        }

        bool system = IsSystemComponent(pid);
        lock (_systemCache)
        {
            _systemCache[pid] = (name, system);
        }

        return system;
    }

    /// <summary>
    /// Image under %WINDIR% / Windows Defender, or the process token's user differs from ours (SYSTEM, LOCAL SERVICE…),
    /// or we may not even query it (protected process). A tool the student started – even "Run as administrator" –
    /// runs under the student's own account outside those folders and is still closed / reported.
    /// </summary>
    private static bool IsSystemComponent(int pid)
    {
        IntPtr h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, (uint)pid);
        if (h == IntPtr.Zero)
        {
            return Marshal.GetLastWin32Error() == ERROR_ACCESS_DENIED;
        }

        try
        {
            var path = new StringBuilder(1024);
            int size = path.Capacity;
            if (QueryFullProcessImageName(h, 0, path, ref size))
            {
                string image = path.ToString(0, size);
                foreach (string dir in SystemDirs)
                {
                    if (image.StartsWith(dir, StringComparison.OrdinalIgnoreCase))
                    {
                        return true;
                    }
                }
            }

            if (!OpenProcessToken(h, TOKEN_QUERY, out IntPtr token))
            {
                return Marshal.GetLastWin32Error() == ERROR_ACCESS_DENIED;
            }

            try
            {
                using var identity = new System.Security.Principal.WindowsIdentity(token);
                using var me = System.Security.Principal.WindowsIdentity.GetCurrent();
                return identity.User != null && me.User != null && !identity.User.Equals(me.User);
            }
            finally
            {
                CloseHandle(token);
            }
        }
        catch (Exception ex)
        {
            Log.Debug($"Focus: system-component probe of PID {pid} failed: {ex.Message}");
            return false;
        }
        finally
        {
            CloseHandle(h);
        }
    }

    private const uint PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
    private const uint TOKEN_QUERY = 0x0008;
    private const int ERROR_ACCESS_DENIED = 5;

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr OpenProcess(uint dwDesiredAccess, bool bInheritHandle, uint dwProcessId);

    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern bool QueryFullProcessImageName(IntPtr hProcess, int dwFlags, StringBuilder lpExeName, ref int lpdwSize);

    [DllImport("advapi32.dll", SetLastError = true)]
    private static extern bool OpenProcessToken(IntPtr processHandle, uint desiredAccess, out IntPtr tokenHandle);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool CloseHandle(IntPtr handle);

    public IReadOnlyDictionary<int, string> VisibleMainWindows()
    {
        var result = new Dictionary<int, string>();
        var title = new StringBuilder(256);
        EnumWindowsProc callback = (hWnd, lParam) =>
        {
            try
            {
                if (!IsWindowVisible(hWnd) || GetWindow(hWnd, GW_OWNER) != IntPtr.Zero || IsCloaked(hWnd))
                {
                    return true;
                }

                _ = GetWindowThreadProcessId(hWnd, out uint pid);
                if (pid != 0 && !result.ContainsKey((int)pid))
                {
                    title.Clear();
                    // For another process's window GetWindowText reads the stored caption without sending
                    // WM_GETTEXT, so a hung application cannot block the scan.
                    _ = GetWindowText(hWnd, title, title.Capacity);
                    result[(int)pid] = title.ToString();
                }
            }
            catch (Exception ex)
            {
                Log.Debug($"Focus: window probe failed: {ex.Message}");
            }

            return true;
        };

        if (!EnumWindows(callback, IntPtr.Zero))
        {
            Log.Debug($"Focus: EnumWindows failed ({Marshal.GetLastWin32Error()})");
        }

        GC.KeepAlive(callback);
        return result;
    }

    public KillOutcome Kill(int pid, string expectedName)
    {
        Process process;
        try
        {
            process = Process.GetProcessById(pid);
        }
        catch (ArgumentException)
        {
            return KillOutcome.Gone;
        }

        using (process)
        {
            try
            {
                if (!string.Equals(ToExeName(process.ProcessName), expectedName, StringComparison.Ordinal))
                {
                    return KillOutcome.Gone; // PID reused by another program
                }
            }
            catch (InvalidOperationException)
            {
                return KillOutcome.Gone; // exited
            }

            try
            {
                process.Kill(entireProcessTree: true);
                return KillOutcome.Killed;
            }
            catch (Win32Exception ex)
            {
                return KillOutcome.Failed(ex.NativeErrorCode == 5 ? "Không đủ quyền (ACCESS_DENIED)" : Short($"Lỗi Win32 {ex.NativeErrorCode}: {ex.Message}"));
            }
            catch (InvalidOperationException ex)
            {
                if (HasExitedSafe(process))
                {
                    return KillOutcome.Gone;
                }

                // e.g. the tree contains the Agent itself (it was started from that program): .NET refuses.
                return KillOutcome.Failed(Short(ex.Message));
            }
            catch (AggregateException)
            {
                return KillOutcome.Failed("Không tắt được toàn bộ cây tiến trình");
            }
            catch (NotSupportedException ex)
            {
                return KillOutcome.Failed(Short(ex.Message));
            }
        }
    }

    private static bool HasExitedSafe(Process process)
    {
        try
        {
            return process.HasExited;
        }
        catch (Exception)
        {
            return false;
        }
    }

    private static string Short(string text) => text.Length <= 200 ? text : text[..200];

    private static bool IsCloaked(IntPtr hWnd)
    {
        try
        {
            return DwmGetWindowAttribute(hWnd, DWMWA_CLOAKED, out int cloaked, sizeof(int)) == 0 && cloaked != 0;
        }
        catch (Exception ex) when (ex is DllNotFoundException or EntryPointNotFoundException)
        {
            return false;
        }
    }

    // ---- Win32 ----

    private const uint GW_OWNER = 4;
    private const int DWMWA_CLOAKED = 14;

    private delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

    [DllImport("user32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool IsWindowVisible(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern IntPtr GetWindow(IntPtr hWnd, uint uCmd);

    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

    [DllImport("dwmapi.dll")]
    private static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out int pvAttribute, int cbAttribute);
}
