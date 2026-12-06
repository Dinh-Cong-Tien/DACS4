using LabAgent.Net;

namespace LabAgent.Remote;

/// <summary>One display: device name, bounds in virtual-desktop physical pixels (may be negative), primary flag.</summary>
public sealed record MonitorInfo(string Name, Rectangle Bounds, bool Primary);

/// <summary>
/// v1.12 multi-monitor Remote (docs/01 0x0017/0x0018, docs/04 §17). Pure layout / mapping helpers (unit-tested) plus
/// <see cref="Current"/> reading <see cref="Screen.AllScreens"/> (cached by WinForms until the display settings change).
/// </summary>
public static class RemoteMonitors
{
    /// <summary>Primary first, then the others left → right, top → bottom (stable indices for the teacher's picker).</summary>
    public static List<MonitorInfo> Order(IEnumerable<MonitorInfo> monitors)
        => monitors
            .OrderByDescending(m => m.Primary)
            .ThenBy(m => m.Bounds.Left)
            .ThenBy(m => m.Bounds.Top)
            .ThenBy(m => m.Name, StringComparer.OrdinalIgnoreCase)
            .ToList();

    /// <summary>The ordered displays of this machine; never empty (fallback 1920×1080 primary).</summary>
    public static List<MonitorInfo> Current()
    {
        try
        {
            List<MonitorInfo> list = Order(Screen.AllScreens.Select(s => new MonitorInfo(s.DeviceName, s.Bounds, s.Primary)));
            if (list.Count > 0)
            {
                return list;
            }
        }
        catch (Exception ex) when (ex is InvalidOperationException or System.ComponentModel.Win32Exception)
        {
            Logging.Log.Debug("Screen enumeration failed: " + ex.Message);
        }

        return new List<MonitorInfo> { new(@"\\.\DISPLAY1", new Rectangle(0, 0, 1920, 1080), true) };
    }

    /// <summary>Index that is actually streamed: out of range (display unplugged) → 0 (primary).</summary>
    public static int Resolve(int requested, int count) => requested >= 0 && requested < count ? requested : 0;

    /// <summary>Union of all display bounds (= SM_XVIRTUALSCREEN… virtual desktop).</summary>
    public static Rectangle VirtualBounds(IReadOnlyList<MonitorInfo> monitors)
    {
        if (monitors.Count == 0)
        {
            return Rectangle.Empty;
        }

        Rectangle r = monitors[0].Bounds;
        for (int i = 1; i < monitors.Count; i++)
        {
            r = Rectangle.Union(r, monitors[i].Bounds);
        }

        return r;
    }

    public static RemoteInfoPayload ToPayload(IReadOnlyList<MonitorInfo> monitors, int current, RemoteQualityInfo? quality = null)
        => new(monitors.Select((m, i) => new MonitorDto(i, m.Name, m.Bounds.Width, m.Bounds.Height, m.Primary)).ToList(),
            Resolve(current, monitors.Count), quality);

    /// <summary>Normalised [0,1] position on <paramref name="monitor"/> → pixel on the virtual desktop (clamped inside it).</summary>
    public static Point ToPixel(double? nx, double? ny, Rectangle monitor)
    {
        double x = Clamp01(nx);
        double y = Clamp01(ny);
        int px = monitor.Left + (int)Math.Round(x * Math.Max(0, monitor.Width - 1));
        int py = monitor.Top + (int)Math.Round(y * Math.Max(0, monitor.Height - 1));
        return new Point(px, py);
    }

    /// <summary>
    /// Pixel on the virtual desktop → <c>SendInput</c> absolute coordinates (0..65535) for
    /// <c>MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK</c>: 0 = left / top edge of the virtual desktop, 65535 = the
    /// last pixel. Works for displays left of / above the primary (negative coordinates).
    /// </summary>
    public static (int X, int Y) ToVirtualAbsolute(Point pixel, Rectangle virtualDesk)
    {
        int ax = Scale(pixel.X - virtualDesk.Left, virtualDesk.Width);
        int ay = Scale(pixel.Y - virtualDesk.Top, virtualDesk.Height);
        return (ax, ay);
    }

    /// <summary>Normalised position on the streamed display → absolute virtual-desktop SendInput coordinates.</summary>
    public static (int X, int Y) MapInput(double? nx, double? ny, Rectangle monitor, Rectangle virtualDesk)
        => ToVirtualAbsolute(ToPixel(nx, ny, monitor), virtualDesk);

    private static int Scale(int offset, int size)
    {
        if (size <= 1)
        {
            return 0;
        }

        double v = Math.Clamp(offset, 0, size - 1) * 65535.0 / (size - 1);
        return (int)Math.Round(v);
    }

    private static double Clamp01(double? value) => value is { } d && double.IsFinite(d) ? Math.Clamp(d, 0, 1) : 0;
}

/// <summary>Where remote input goes: the streamed display's bounds and the whole virtual desktop.</summary>
public readonly record struct InputTarget(Rectangle Monitor, Rectangle VirtualDesk);
