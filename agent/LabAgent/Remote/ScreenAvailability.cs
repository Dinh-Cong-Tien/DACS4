using System.Runtime.InteropServices;
using System.Text;

namespace LabAgent.Remote;

/// <summary>What one capture attempt showed (docs/04 §5 "màn hình không khả dụng").</summary>
public enum ScreenState
{
    /// <summary>A real, non-black image was captured.</summary>
    Available,

    /// <summary>Capture threw, or the input desktop is not "Default" (Win+L / UAC / Ctrl+Alt+Del).</summary>
    SecureDesktop,

    /// <summary>The image is effectively pure black (display off / sleep / DRM / display-affinity / exclusive fullscreen).</summary>
    Dark,
}

/// <summary>What the capture loop should do with the current tick.</summary>
public enum FrameAction
{
    /// <summary>Normal path: change detection → JPEG → send.</summary>
    SendCapture,

    /// <summary>Render the "screen unavailable" placeholder instead and send it (as a keyframe).</summary>
    SendPlaceholder,

    /// <summary>Send nothing this tick (debounce pending, or the placeholder was sent less than 1 s ago).</summary>
    Skip,
}

/// <summary>Kind of the current input desktop (<see cref="ScreenAvailability.ProbeInputDesktop"/>).</summary>
public enum InputDesktopKind
{
    /// <summary>"Default" — the user's normal desktop.</summary>
    Default,

    /// <summary>Another named desktop, e.g. "Winlogon" (lock / Ctrl+Alt+Del) or the UAC secure desktop.</summary>
    Secure,

    /// <summary>OpenInputDesktop failed (typical while the Winlogon desktop is active: access denied).</summary>
    Inaccessible,

    /// <summary>Probe itself failed unexpectedly — no information.</summary>
    Unknown,
}

/// <summary>Pure classification helpers + a cheap, leak-free secure-desktop probe.</summary>
public static class ScreenAvailability
{
    /// <summary>A sample with luma ≤ this counts as black (JPEG/scaler noise on a black screen stays ≤ 3).</summary>
    public const int BlackLumaMax = 3;

    /// <summary>True when EVERY sampled luma (160×90 grid of <see cref="FrameChangeDetector.SampleLuma"/>) is ≤ <see cref="BlackLumaMax"/>.</summary>
    public static bool IsEffectivelyBlack(ReadOnlySpan<byte> luma)
    {
        if (luma.IsEmpty)
        {
            return false;
        }

        foreach (byte y in luma)
        {
            if (y > BlackLumaMax)
            {
                return false;
            }
        }

        return true;
    }

    /// <summary>
    /// Pure rule. A secure input desktop or a failed capture → <see cref="ScreenState.SecureDesktop"/>; a black frame →
    /// <see cref="ScreenState.Dark"/>, unless the input desktop could not even be opened (Winlogon active) → secure;
    /// a non-black frame is always trusted (an inaccessible probe alone never hides a real image).
    /// </summary>
    public static ScreenState Classify(bool captureFailed, bool isBlack, InputDesktopKind desktop)
    {
        if (desktop == InputDesktopKind.Secure || captureFailed)
        {
            return ScreenState.SecureDesktop;
        }

        if (isBlack)
        {
            return desktop == InputDesktopKind.Inaccessible ? ScreenState.SecureDesktop : ScreenState.Dark;
        }

        return ScreenState.Available;
    }

    /// <summary>Pure: desktop name → kind ("Default" case-insensitive; null/empty → Unknown).</summary>
    public static InputDesktopKind KindFromName(string? name)
    {
        if (string.IsNullOrEmpty(name))
        {
            return InputDesktopKind.Unknown;
        }

        return string.Equals(name, "Default", StringComparison.OrdinalIgnoreCase) ? InputDesktopKind.Default : InputDesktopKind.Secure;
    }

    /// <summary>
    /// <c>OpenInputDesktop</c> + <c>GetUserObjectInformation(UOI_NAME)</c>; the handle is always closed. Never throws.
    /// Cost: two syscalls — fine at 15 fps.
    /// </summary>
    public static InputDesktopKind ProbeInputDesktop()
    {
        IntPtr desktop = IntPtr.Zero;
        try
        {
            desktop = OpenInputDesktop(0, false, DESKTOP_READOBJECTS);
            if (desktop == IntPtr.Zero)
            {
                return InputDesktopKind.Inaccessible;
            }

            var name = new byte[256];
            if (!GetUserObjectInformationW(desktop, UOI_NAME, name, name.Length, out int needed))
            {
                return InputDesktopKind.Unknown;
            }

            int bytes = Math.Clamp(needed, 0, name.Length);
            string text = Encoding.Unicode.GetString(name, 0, bytes).TrimEnd('\0');
            return KindFromName(text);
        }
        catch (Exception)
        {
            return InputDesktopKind.Unknown;
        }
        finally
        {
            if (desktop != IntPtr.Zero)
            {
                CloseDesktop(desktop);
            }
        }
    }

    private const uint DESKTOP_READOBJECTS = 0x0001;
    private const int UOI_NAME = 2;

    [DllImport("user32.dll", SetLastError = true)]
    private static extern IntPtr OpenInputDesktop(uint dwFlags, [MarshalAs(UnmanagedType.Bool)] bool fInherit, uint dwDesiredAccess);

    [DllImport("user32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool GetUserObjectInformationW(IntPtr hObj, int nIndex, [Out] byte[] pvInfo, int nLength, out int lpnLengthNeeded);

    [DllImport("user32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool CloseDesktop(IntPtr hDesktop);
}

/// <summary>
/// Debounce + pacing of the "screen unavailable" placeholder (pure, unit-tested; one instance per capture loop).
/// A bad state must be seen on ≥ <see cref="ConfirmCaptures"/> consecutive captures spanning ≥ <c>confirmMs</c>
/// before the placeholder replaces the image (a single transient black frame never flashes it). While shown, the
/// placeholder is re-sent at most every <c>placeholderIntervalMs</c> (immediately when the reason changes); the first
/// <see cref="ScreenState.Available"/> capture switches back to real frames at once and raises
/// <see cref="TakeRecovered"/> so the caller forces a keyframe.
/// </summary>
public sealed class ScreenAvailabilityTracker
{
    public const int ConfirmCaptures = 2;
    public const int DefaultConfirmMs = 1000;
    public const int DefaultPlaceholderIntervalMs = 1000;

    private readonly int _confirmMs;
    private readonly int _placeholderIntervalMs;
    private int _badStreak;
    private long _badSinceMs;
    private long _lastPlaceholderMs = long.MinValue / 2;
    private bool _recovered;

    public ScreenAvailabilityTracker(int confirmMs = DefaultConfirmMs, int placeholderIntervalMs = DefaultPlaceholderIntervalMs)
    {
        ArgumentOutOfRangeException.ThrowIfNegative(confirmMs);
        ArgumentOutOfRangeException.ThrowIfNegative(placeholderIntervalMs);
        _confirmMs = confirmMs;
        _placeholderIntervalMs = placeholderIntervalMs;
    }

    /// <summary>What the viewer is currently shown: <see cref="ScreenState.Available"/> or the placeholder reason.</summary>
    public ScreenState Shown { get; private set; } = ScreenState.Available;

    public FrameAction Observe(ScreenState observed, long nowMs)
    {
        if (observed == ScreenState.Available)
        {
            _badStreak = 0;
            if (Shown != ScreenState.Available)
            {
                Shown = ScreenState.Available;
                _recovered = true;
            }

            return FrameAction.SendCapture;
        }

        if (_badStreak++ == 0)
        {
            _badSinceMs = nowMs;
        }

        if (Shown == ScreenState.Available)
        {
            if (_badStreak < ConfirmCaptures || nowMs - _badSinceMs < _confirmMs)
            {
                return FrameAction.Skip; // debounce: keep the last real frame for now
            }
        }

        if (Shown != observed)
        {
            Shown = observed;
            _lastPlaceholderMs = long.MinValue / 2; // new reason → show it now
        }

        return nowMs - _lastPlaceholderMs >= _placeholderIntervalMs ? FrameAction.SendPlaceholder : FrameAction.Skip;
    }

    /// <summary>Call only when the placeholder was actually sent (a dropped send is retried next tick).</summary>
    public void MarkPlaceholderSent(long nowMs) => _lastPlaceholderMs = nowMs;

    /// <summary>True once after switching back to real frames (caller forces a keyframe). Clears the flag.</summary>
    public bool TakeRecovered()
    {
        bool r = _recovered;
        _recovered = false;
        return r;
    }
}
