using System.Runtime.InteropServices;
using LabAgent.Logging;

namespace LabAgent.Remote;

/// <summary>
/// Keep-awake decision while the teacher is watching (docs/04 §5): a Remote session or the thumbnail grid is active →
/// <c>ES_CONTINUOUS | ES_DISPLAY_REQUIRED | ES_SYSTEM_REQUIRED</c> (display and machine never sleep from inactivity);
/// otherwise <c>ES_CONTINUOUS</c> only (normal power policy). Pure state machine, unit-tested; the native call is
/// injected so tests never touch the real power state.
///
/// <para><b>Threading:</b> <c>SetThreadExecutionState</c> is per thread and is reset when the thread dies, so every
/// <see cref="Apply"/> must run on ONE long-lived thread — the agent calls it on the UI thread only.</para>
/// </summary>
public sealed class KeepAwake
{
    public const uint EsContinuous = 0x80000000;
    public const uint EsSystemRequired = 0x00000001;
    public const uint EsDisplayRequired = 0x00000002;

    public const uint AwakeFlags = EsContinuous | EsDisplayRequired | EsSystemRequired;
    public const uint ReleasedFlags = EsContinuous;

    private readonly Func<uint, uint> _setThreadExecutionState;

    /// <param name="setThreadExecutionState">Native call (returns the previous state, 0 on failure); default = Win32.</param>
    public KeepAwake(Func<uint, uint>? setThreadExecutionState = null)
    {
        _setThreadExecutionState = setThreadExecutionState ?? NativeSetThreadExecutionState;
    }

    /// <summary>True while the awake request is in force.</summary>
    public bool IsAwake { get; private set; }

    /// <summary>Pure rule: keep the display on only while connected AND (remote OR thumbnails) is running.</summary>
    public static bool ShouldKeepAwake(bool remoteActive, bool thumbnailsActive, bool connected)
        => connected && (remoteActive || thumbnailsActive);

    public static uint FlagsFor(bool awake) => awake ? AwakeFlags : ReleasedFlags;

    /// <summary>
    /// Applies the desired state; calls the native function only on a change. A failed call (returns 0) leaves the
    /// state unchanged so the next call retries. Returns true when a native call succeeded.
    /// </summary>
    public bool Apply(bool awake)
    {
        if (awake == IsAwake)
        {
            return false;
        }

        uint previous;
        try
        {
            previous = _setThreadExecutionState(FlagsFor(awake));
        }
        catch (Exception ex)
        {
            Log.Warn("SetThreadExecutionState failed", ex);
            return false;
        }

        if (previous == 0)
        {
            Log.Warn($"SetThreadExecutionState(0x{FlagsFor(awake):X8}) returned 0");
            return false;
        }

        IsAwake = awake;
        Log.Info(awake ? "Keep-awake ON (teacher is watching: display/sleep timeouts suspended)" : "Keep-awake OFF");
        return true;
    }

    /// <summary>Disconnect / fail-safe / exit: back to the normal power policy.</summary>
    public bool Release() => Apply(false);

    [DllImport("kernel32.dll")]
    private static extern uint SetThreadExecutionState(uint esFlags);

    private static uint NativeSetThreadExecutionState(uint flags) => SetThreadExecutionState(flags);
}
