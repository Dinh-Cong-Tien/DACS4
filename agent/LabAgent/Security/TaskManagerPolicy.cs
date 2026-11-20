using System.Globalization;
using LabAgent.Core;
using LabAgent.Logging;
using Microsoft.Win32;

namespace LabAgent.Security;

/// <summary>
/// The two registry locations the <see cref="TaskManagerPolicyGuard"/> touches (abstracted so unit tests never write
/// the real registry). Implementations may throw (access denied, IO); the guard catches everything.
/// </summary>
public interface IPolicyRegistry
{
    /// <summary>Current <c>HKCU\...\Policies\System\DisableTaskMgr</c> (null = value absent).</summary>
    int? ReadDisableTaskMgr();

    void WriteDisableTaskMgr(int value);

    /// <summary>Deletes the value (no error when it is already absent).</summary>
    void DeleteDisableTaskMgr();

    /// <summary>Backup marker under <c>HKCU\Software\HybridLabMaster</c> (null = the agent has not set the policy).</summary>
    string? ReadMarker();

    void WriteMarker(string value);

    void DeleteMarker();
}

/// <summary>
/// Disables Task Manager (HKCU policy <c>DisableTaskMgr = 1</c>) while the agent is input-locked (LOCKED, Kiosk,
/// broadcast) — docs/07 §1b. Ctrl+Alt+Del cannot be intercepted from user mode; with the policy set, its
/// "Task Manager" entry (and Ctrl+Shift+Esc) is disabled.
/// <para>
/// Before the first write the previous state (value or absence) is persisted in a marker under
/// <c>HKCU\Software\HybridLabMaster</c>; restoring puts exactly that back and deletes the marker, so the agent only
/// ever undoes what it set. A crash leaves the marker behind → <see cref="RecoverStale"/> at the next start restores it.
/// </para>
/// Never throws (access denied by a GPO, IO errors → WARN). Thread-safe (UI thread + fail-safe timer thread).
/// Registry IO happens only on a transition (a few sub-millisecond operations).
/// </summary>
public sealed class TaskManagerPolicyGuard : ITaskManagerPolicy
{
    internal const string AbsentMarker = "absent";
    internal const string DwordPrefix = "dword:";

    private readonly IPolicyRegistry _registry;
    private readonly object _gate = new();
    private bool _engaged;

    public TaskManagerPolicyGuard(IPolicyRegistry registry)
    {
        _registry = registry ?? throw new ArgumentNullException(nameof(registry));
    }

    /// <summary>True between a <c>SetLocked(true)</c> and the next release (diagnostics / tests).</summary>
    public bool IsEngaged
    {
        get
        {
            lock (_gate)
            {
                return _engaged;
            }
        }
    }

    public void SetLocked(bool locked)
    {
        if (!locked)
        {
            Release();
            return;
        }

        lock (_gate)
        {
            if (_engaged)
            {
                return;
            }

            _engaged = true;
            try
            {
                // An existing marker holds the TRUE original (stale from a crash we could not clean): keep it.
                if (_registry.ReadMarker() == null)
                {
                    _registry.WriteMarker(Encode(_registry.ReadDisableTaskMgr()));
                }

                _registry.WriteDisableTaskMgr(1);
                Log.Info("Task Manager disabled (DisableTaskMgr = 1) while input-locked");
            }
            catch (Exception ex)
            {
                Log.Warn("Could not set DisableTaskMgr (Task Manager stays available)", ex);
            }
        }
    }

    public void Release()
    {
        lock (_gate)
        {
            if (!_engaged)
            {
                return;
            }

            _engaged = false;
            RestoreCore("Task Manager re-enabled");
        }
    }

    /// <summary>Agent start: undo a value left by a crashed / killed agent (only if our marker exists).</summary>
    public void RecoverStale()
    {
        lock (_gate)
        {
            _engaged = false;
            RestoreCore("Stale DisableTaskMgr left by a previous agent run restored");
        }
    }

    /// <summary>Marker text for a previous value (unit-tested).</summary>
    internal static string Encode(int? previous)
        => previous is { } v ? DwordPrefix + v.ToString(CultureInfo.InvariantCulture) : AbsentMarker;

    /// <summary>Parses a marker: (true, null) = was absent, (true, n) = was DWORD n, (false, _) = unreadable.</summary>
    internal static bool TryDecode(string marker, out int? previous)
    {
        previous = null;
        if (marker == AbsentMarker)
        {
            return true;
        }

        if (marker.StartsWith(DwordPrefix, StringComparison.Ordinal)
            && int.TryParse(marker.AsSpan(DwordPrefix.Length), NumberStyles.Integer, CultureInfo.InvariantCulture, out int v))
        {
            previous = v;
            return true;
        }

        return false;
    }

    private void RestoreCore(string what)
    {
        try
        {
            string? marker = _registry.ReadMarker();
            if (marker == null)
            {
                return; // the agent never set the policy (or it was already restored): leave the value alone
            }

            if (!TryDecode(marker, out int? previous))
            {
                Log.Warn($"Unreadable DisableTaskMgr backup '{marker}': removing the value the agent set");
            }

            if (previous is { } value)
            {
                _registry.WriteDisableTaskMgr(value);
            }
            else
            {
                _registry.DeleteDisableTaskMgr();
            }

            _registry.DeleteMarker();
            Log.Info($"{what} (previous: {(previous is { } p ? p.ToString(CultureInfo.InvariantCulture) : "absent")})");
        }
        catch (Exception ex)
        {
            Log.Warn("Could not restore DisableTaskMgr", ex);
        }
    }
}

/// <summary>The real HKCU registry (per user: the agent runs in the logged-on user's session, docs/04 §0).</summary>
public sealed class RegistryPolicyStore : IPolicyRegistry
{
    private const string PolicyKey = @"Software\Microsoft\Windows\CurrentVersion\Policies\System";
    private const string PolicyValue = "DisableTaskMgr";
    private const string AgentKey = @"Software\HybridLabMaster";
    private const string MarkerValue = "DisableTaskMgrBackup";

    public int? ReadDisableTaskMgr()
    {
        using RegistryKey? key = Registry.CurrentUser.OpenSubKey(PolicyKey, writable: false);
        return key?.GetValue(PolicyValue) switch
        {
            int i => i,
            string s when int.TryParse(s, NumberStyles.Integer, CultureInfo.InvariantCulture, out int i) => i,
            _ => null,
        };
    }

    public void WriteDisableTaskMgr(int value)
    {
        using RegistryKey key = Registry.CurrentUser.CreateSubKey(PolicyKey, writable: true);
        key.SetValue(PolicyValue, value, RegistryValueKind.DWord);
    }

    public void DeleteDisableTaskMgr()
    {
        using RegistryKey? key = Registry.CurrentUser.OpenSubKey(PolicyKey, writable: true);
        key?.DeleteValue(PolicyValue, throwOnMissingValue: false);
    }

    public string? ReadMarker()
    {
        using RegistryKey? key = Registry.CurrentUser.OpenSubKey(AgentKey, writable: false);
        return key?.GetValue(MarkerValue) as string;
    }

    public void WriteMarker(string value)
    {
        using RegistryKey key = Registry.CurrentUser.CreateSubKey(AgentKey, writable: true);
        key.SetValue(MarkerValue, value, RegistryValueKind.String);
    }

    public void DeleteMarker()
    {
        using RegistryKey? key = Registry.CurrentUser.OpenSubKey(AgentKey, writable: true);
        key?.DeleteValue(MarkerValue, throwOnMissingValue: false);
    }
}
