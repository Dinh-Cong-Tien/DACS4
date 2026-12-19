using System.Runtime.InteropServices;
using System.Text;
using LabAgent.Net;

namespace LabAgent.Monitoring;

/// <summary>Win32 calls used by <see cref="ActivityProbe"/>; faked in tests (no real windows / input read there).</summary>
public interface IActivityPlatform
{
    /// <summary>Foreground window handle; <see cref="IntPtr.Zero"/> when none (e.g. Windows lock screen / secure desktop).</summary>
    IntPtr GetForegroundWindow();

    uint GetWindowProcessId(IntPtr hwnd);

    string GetWindowTitle(IntPtr hwnd);

    /// <summary>"Code.exe"; null when the name cannot be read (access denied, process gone).</summary>
    string? GetProcessName(uint pid);

    /// <summary><c>LASTINPUTINFO.dwTime</c> (32-bit tick); null when <c>GetLastInputInfo</c> fails.</summary>
    uint? GetLastInputTick();

    long TickCount64 { get; }

    /// <summary>
    /// v1.22: top-level app windows the user can switch to (visible, unowned, not cloaked / tool windows, with a title –
    /// what the taskbar shows, minimised ones included), in Z-order. Default: none (old fakes).
    /// </summary>
    IReadOnlyList<IntPtr> AppWindows() => Array.Empty<IntPtr>();

    /// <summary>v1.22: the agent's own process id – its windows are left out of <c>openApps</c>.</summary>
    uint OwnProcessId => (uint)Environment.ProcessId;
}

/// <summary>
/// v1.12 user activity for <c>METRICS_REPORT</c> (docs/04 §17): foreground app (<c>activeApp</c>) and seconds since the
/// last real or injected input (<c>idleSeconds</c>). Called from the metrics timer thread every 2 s; ≤ 1 ms, no UI.
/// </summary>
public sealed class ActivityProbe
{
    private readonly IActivityPlatform _platform;
    private uint _cachedPid;
    private string? _cachedName;

    public ActivityProbe(IActivityPlatform? platform = null) => _platform = platform ?? new Win32ActivityPlatform();

    /// <summary>Never throws: any failure → activeApp null / idle 0.</summary>
    public (ActiveAppDto? ActiveApp, long IdleSeconds) Sample()
    {
        ActiveAppDto? app = null;
        try
        {
            app = ReadActiveApp();
        }
        catch (Exception ex) when (ex is System.ComponentModel.Win32Exception or InvalidOperationException or ArgumentException or ExternalException)
        {
            Logging.Log.Debug("Active window probe failed: " + ex.Message);
        }

        long idle = 0;
        uint? last = _platform.GetLastInputTick();
        if (last is { } tick)
        {
            idle = IdleSeconds(tick, _platform.TickCount64);
        }

        return (app, idle);
    }

    private ActiveAppDto? ReadActiveApp()
    {
        IntPtr hwnd = _platform.GetForegroundWindow();
        if (hwnd == IntPtr.Zero)
        {
            return null;
        }

        uint pid = _platform.GetWindowProcessId(hwnd);
        string? name;
        if (pid == 0)
        {
            name = null;
        }
        else if (pid == _cachedPid && _cachedName != null)
        {
            name = _cachedName;
        }
        else
        {
            name = _platform.GetProcessName(pid);
            _cachedPid = pid;
            _cachedName = name;
        }

        return ActiveAppDto.Create(name, _platform.GetWindowTitle(hwnd));
    }

    /// <summary>v1.22: max windows in <c>METRICS_REPORT.openApps</c> (docs/01 §3 0x0003).</summary>
    public const int MaxOpenApps = 20;

    private readonly Dictionary<uint, string?> _names = new();

    /// <summary>
    /// v1.22 <c>openApps</c>: every app window open on the screen (not only the foreground one), foreground first, then
    /// Z-order; same process + title once; ≤ <see cref="MaxOpenApps"/>. Never throws: failure → empty list.
    /// </summary>
    public List<ActiveAppDto> OpenApps()
    {
        var result = new List<ActiveAppDto>();
        try
        {
            IntPtr fg = _platform.GetForegroundWindow();
            IReadOnlyList<IntPtr> windows = _platform.AppWindows();
            var ordered = new List<IntPtr>(windows.Count + 1);
            if (fg != IntPtr.Zero && windows.Contains(fg))
            {
                ordered.Add(fg);
            }

            ordered.AddRange(windows.Where(w => w != fg));
            uint own = _platform.OwnProcessId;
            var seen = new HashSet<(string?, string)>();
            var alive = new HashSet<uint>();
            foreach (IntPtr hwnd in ordered)
            {
                if (result.Count >= MaxOpenApps)
                {
                    break;
                }

                uint pid = _platform.GetWindowProcessId(hwnd);
                if (pid == 0 || pid == own)
                {
                    continue;
                }

                alive.Add(pid);
                if (!_names.TryGetValue(pid, out string? name))
                {
                    name = _platform.GetProcessName(pid);
                    _names[pid] = name;
                }

                ActiveAppDto app = ActiveAppDto.Create(name, _platform.GetWindowTitle(hwnd));
                if (app.Title.Length == 0 || !seen.Add((app.Process?.ToLowerInvariant(), app.Title)))
                {
                    continue;
                }

                result.Add(app);
            }

            foreach (uint gone in _names.Keys.Where(k => !alive.Contains(k)).ToList())
            {
                _names.Remove(gone); // pid reuse: forget processes whose windows are gone
            }
        }
        catch (Exception ex) when (ex is System.ComponentModel.Win32Exception or InvalidOperationException or ArgumentException or ExternalException)
        {
            Logging.Log.Debug("Open windows probe failed: " + ex.Message);
        }

        return result;
    }

    /// <summary>
    /// Pure: whole seconds between <c>dwTime</c> (32-bit <c>GetTickCount</c>) and now. The difference is taken on the low
    /// 32 bits of <see cref="Environment.TickCount64"/> with unsigned wrap-around, so it stays right across the
    /// 49.7-day roll-over of the 32-bit counter.
    /// </summary>
    public static long IdleSeconds(uint lastInputTick, long nowTick64)
    {
        uint now32 = unchecked((uint)nowTick64);
        uint elapsedMs = unchecked(now32 - lastInputTick);
        return elapsedMs / 1000;
    }
}

/// <summary>Real Win32 implementation (user32 / kernel32 P/Invoke).</summary>
internal sealed class Win32ActivityPlatform : IActivityPlatform
{
    private const uint PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;

    public long TickCount64 => Environment.TickCount64;

    public IntPtr GetForegroundWindow() => NativeGetForegroundWindow();

    public uint GetWindowProcessId(IntPtr hwnd)
    {
        GetWindowThreadProcessId(hwnd, out uint pid);
        return pid;
    }

    public string GetWindowTitle(IntPtr hwnd)
    {
        var sb = new StringBuilder(ActiveAppDto.MaxTitleLength + 2);
        int n = GetWindowTextW(hwnd, sb, sb.Capacity);
        return n <= 0 ? string.Empty : sb.ToString();
    }

    public string? GetProcessName(uint pid)
    {
        IntPtr h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
        if (h == IntPtr.Zero)
        {
            return null; // access denied (elevated / protected process) or gone
        }

        try
        {
            var sb = new StringBuilder(1024);
            int size = sb.Capacity;
            return QueryFullProcessImageNameW(h, 0, sb, ref size) && size > 0 ? Path.GetFileName(sb.ToString()) : null;
        }
        finally
        {
            CloseHandle(h);
        }
    }

    public IReadOnlyList<IntPtr> AppWindows()
    {
        var result = new List<IntPtr>();
        var cls = new StringBuilder(64);
        EnumWindowsProc callback = (hWnd, _) =>
        {
            if (!IsWindowVisible(hWnd) || GetWindow(hWnd, GW_OWNER) != IntPtr.Zero || IsCloaked(hWnd)
                || (GetWindowLongW(hWnd, GWL_EXSTYLE) & WS_EX_TOOLWINDOW) != 0 || GetWindowTextLengthW(hWnd) == 0)
            {
                return true;
            }

            cls.Clear();
            _ = GetClassNameW(hWnd, cls, cls.Capacity);
            string c = cls.ToString();
            if (c is not ("Progman" or "WorkerW" or "Shell_TrayWnd" or "Shell_SecondaryTrayWnd"))
            {
                result.Add(hWnd);
            }

            return true;
        };
        _ = EnumWindows(callback, IntPtr.Zero);
        GC.KeepAlive(callback);
        return result;
    }

    private static bool IsCloaked(IntPtr hWnd)
    {
        try
        {
            return DwmGetWindowAttribute(hWnd, DWMWA_CLOAKED, out int cloaked, sizeof(int)) == 0 && cloaked != 0;
        }
        catch (DllNotFoundException)
        {
            return false;
        }
    }

    private const uint GW_OWNER = 4;
    private const int GWL_EXSTYLE = -20;
    private const int WS_EX_TOOLWINDOW = 0x80;
    private const int DWMWA_CLOAKED = 14;

    private delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool IsWindowVisible(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern IntPtr GetWindow(IntPtr hWnd, uint uCmd);

    [DllImport("user32.dll")]
    private static extern int GetWindowLongW(IntPtr hWnd, int nIndex);

    [DllImport("user32.dll")]
    private static extern int GetWindowTextLengthW(IntPtr hWnd);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetClassNameW(IntPtr hWnd, StringBuilder name, int maxCount);

    [DllImport("dwmapi.dll")]
    private static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out int pvAttribute, int cbAttribute);

    public uint? GetLastInputTick()
    {
        var info = new LastInputInfo { Size = (uint)Marshal.SizeOf<LastInputInfo>() };
        return GetLastInputInfo(ref info) ? info.Time : null;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct LastInputInfo
    {
        public uint Size;
        public uint Time;
    }

    [DllImport("user32.dll", EntryPoint = "GetForegroundWindow")]
    private static extern IntPtr NativeGetForegroundWindow();

    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetWindowTextW(IntPtr hWnd, StringBuilder text, int maxCount);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool GetLastInputInfo(ref LastInputInfo info);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr OpenProcess(uint access, bool inherit, uint processId);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool QueryFullProcessImageNameW(IntPtr process, uint flags, StringBuilder name, ref int size);

    [DllImport("kernel32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool CloseHandle(IntPtr handle);
}
