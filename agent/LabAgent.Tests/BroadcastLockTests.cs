using System.Net;
using LabAgent.Broadcast;
using LabAgent.Core;
using LabAgent.Security;

namespace LabAgent.Tests;

/// <summary>Records the DisableTaskMgr decisions of AgentState / the watchdog (no registry).</summary>
internal sealed class FakeTaskManagerPolicy : ITaskManagerPolicy
{
    public bool Locked { get; private set; }

    public int Releases { get; private set; }

    public void SetLocked(bool locked)
    {
        if (!locked)
        {
            Release();
            return;
        }

        Locked = true;
    }

    public void Release()
    {
        Locked = false;
        Releases++;
    }
}

/// <summary>Stands in for the real per-display viewer windows (no Forms are created).</summary>
internal sealed class FakeViewHost : IBroadcastViewHost
{
    public bool IsOpen { get; private set; }

    public int Opens { get; private set; }

    public int Closes { get; private set; }

    public int Rebuilds { get; private set; }

    public int ForegroundChecks { get; private set; }

    public bool Waiting { get; private set; }

    public bool Covers { get; set; } = true;

    public Image? Frame { get; private set; }

    public void Open()
    {
        IsOpen = true;
        Opens++;
        Waiting = true;
    }

    public void Close()
    {
        IsOpen = false;
        Closes++;
        Frame?.Dispose();
        Frame = null;
    }

    public void ShowFrame(Image image)
    {
        Frame?.Dispose();
        Frame = image;
    }

    public void SetWaiting(bool waiting) => Waiting = waiting;

    public bool CoversCurrentScreens() => Covers;

    public void Rebuild()
    {
        Rebuilds++;
        Covers = true;
    }

    public void EnsureForeground() => ForegroundChecks++;
}

/// <summary>Runs posted callbacks only when the test says so (stands in for the UI thread).</summary>
internal sealed class ManualContext : SynchronizationContext
{
    private readonly Queue<(SendOrPostCallback Callback, object? State)> _posts = new();

    public int Pending => _posts.Count;

    public override void Post(SendOrPostCallback d, object? state) => _posts.Enqueue((d, state));

    public override void Send(SendOrPostCallback d, object? state) => throw new InvalidOperationException("Invoke is forbidden");

    public void RunAll()
    {
        while (_posts.Count > 0)
        {
            (SendOrPostCallback callback, object? state) = _posts.Dequeue();
            callback(state);
        }
    }
}

/// <summary>In-memory HKCU (policy value + agent marker), optionally denying access.</summary>
internal sealed class FakePolicyRegistry : IPolicyRegistry
{
    public int? Value { get; set; }

    public string? Marker { get; set; }

    public bool DenyWrites { get; set; }

    public int Writes { get; private set; }

    public int? ReadDisableTaskMgr() => Value;

    public void WriteDisableTaskMgr(int value)
    {
        Deny();
        Writes++;
        Value = value;
    }

    public void DeleteDisableTaskMgr()
    {
        Deny();
        Value = null;
    }

    public string? ReadMarker() => Marker;

    public void WriteMarker(string value)
    {
        Deny();
        Marker = value;
    }

    public void DeleteMarker()
    {
        Deny();
        Marker = null;
    }

    private void Deny()
    {
        if (DenyWrites)
        {
            throw new UnauthorizedAccessException("denied by policy (test)");
        }
    }
}

public class BroadcastLockStateTests
{
    private static readonly BroadcastTarget Target = new(IPAddress.Parse("239.255.42.99"), 5005);

    [Theory]
    [InlineData(false, false, false, false)]
    [InlineData(false, false, true, true)]   // BROADCAST alone is input-locked
    [InlineData(true, false, false, true)]   // LOCKED
    [InlineData(false, true, false, true)]   // EXAM
    [InlineData(true, false, true, true)]    // LOCKED supersedes BROADCAST: still hooked
    [InlineData(false, true, true, true)]    // EXAM supersedes BROADCAST: still hooked
    public void UpdateHook_InstalledIffInputLocked(bool locked, bool kiosk, bool broadcast, bool expected)
    {
        var hook = new FakeHook();
        var policy = new FakeTaskManagerPolicy();
        var state = new AgentState(hook, policy)
        {
            IsScreenLocked = locked,
            IsKioskModeActive = kiosk,
            BroadcastRequested = broadcast ? Target : null,
        };
        state.ApplyState();
        Assert.Equal(expected, state.IsInputLocked);
        Assert.Equal(expected, hook.IsInstalled);
        Assert.Equal(expected, hook.Blocking);
        Assert.Equal(expected, policy.Locked);
    }

    [Theory]
    [InlineData(false, false, true, true)]
    [InlineData(true, false, true, false)]
    [InlineData(false, true, true, false)]
    [InlineData(false, false, false, false)]
    public void IsBroadcastLocked_OnlyWhenNotSuperseded(bool locked, bool kiosk, bool broadcast, bool expected)
    {
        var state = new AgentState(new FakeHook())
        {
            IsScreenLocked = locked,
            IsKioskModeActive = kiosk,
            BroadcastRequested = broadcast ? Target : null,
        };
        Assert.Equal(expected, state.IsBroadcastLocked);
    }

    [Fact]
    public void BroadcastStop_RemovesHookAndRestoresTaskManager()
    {
        var hook = new FakeHook();
        var policy = new FakeTaskManagerPolicy();
        var state = new AgentState(hook, policy) { BroadcastRequested = Target };
        state.ApplyState();
        Assert.True(hook.IsInstalled);

        state.BroadcastRequested = null;
        state.ApplyState();
        Assert.False(hook.IsInstalled);
        Assert.False(policy.Locked);
    }

    [Fact]
    public void BroadcastStopWhileLocked_KeepsHook()
    {
        var hook = new FakeHook();
        var state = new AgentState(hook) { BroadcastRequested = Target, IsScreenLocked = true };
        state.ApplyState();
        state.BroadcastRequested = null;
        state.ApplyState();
        Assert.True(hook.IsInstalled);
    }

    [Fact]
    public void BroadcastAfterFailSafeLowering_RearmsBlocking()
    {
        var hook = new FakeHook();
        var state = new AgentState(hook) { BroadcastRequested = Target };
        state.ApplyState();
        hook.Blocking = false;            // fail-safe timer thread
        state.ApplyState();               // reconnected: BROADCAST_START re-sent
        Assert.True(hook.Blocking);
    }

    [Fact]
    public void RefreshHook_ReinstallsDuringBroadcast()
    {
        var hook = new FakeHook();
        var state = new AgentState(hook) { BroadcastRequested = Target };
        state.ApplyState();
        state.RefreshHook();
        Assert.Equal(1, hook.Reinstalls);
    }

    [Theory]
    [InlineData(false, true, true)]
    [InlineData(true, true, false)]
    [InlineData(false, false, false)]
    public void HookRetry_IncludesBroadcast(bool installed, bool inputLocked, bool expected)
        => Assert.Equal(expected, FailSafeWatchdog.ShouldRetryHook(inputLocked, installed));
}

public class BroadcastViewerPresenterTests
{
    private static readonly BroadcastTarget Target = new(IPAddress.Parse("239.255.42.99"), 5005);
    private DateTime _now = new(2026, 11, 12, 8, 0, 0, DateTimeKind.Utc);

    private (AgentState State, FakeViewHost Host, BroadcastViewerPresenter Presenter) Create()
    {
        var state = new AgentState(new FakeHook());
        var host = new FakeViewHost();
        var presenter = new BroadcastViewerPresenter(state, host, () => _now);
        state.ApplyForms = () => presenter.Update();
        return (state, host, presenter);
    }

    [Fact]
    public void Start_ShowsImmediately_InWaitingState()
    {
        (AgentState state, FakeViewHost host, BroadcastViewerPresenter presenter) = Create();
        state.BroadcastRequested = Target;
        state.ApplyState();
        Assert.True(presenter.IsShown);
        Assert.Equal(1, host.Opens);
        Assert.True(host.Waiting);         // no frame yet
        Assert.Null(host.Frame);
    }

    [Fact]
    public void Frame_ClearsWaiting()
    {
        (AgentState state, FakeViewHost host, BroadcastViewerPresenter presenter) = Create();
        state.BroadcastRequested = Target;
        state.ApplyState();
        presenter.OnFrame(new Bitmap(4, 4));
        Assert.False(host.Waiting);
        Assert.NotNull(host.Frame);
        Assert.Equal(_now, presenter.LastFrameUtc);
    }

    [Fact]
    public void NoFrameFor5s_ShowsWaiting_NeverHides()
    {
        (AgentState state, FakeViewHost host, BroadcastViewerPresenter presenter) = Create();
        state.BroadcastRequested = Target;
        state.ApplyState();
        presenter.OnFrame(new Bitmap(4, 4));

        _now += TimeSpan.FromSeconds(5);
        presenter.Update();
        Assert.False(host.Waiting);        // exactly 5 s: still live

        _now += TimeSpan.FromSeconds(1);
        presenter.Update();
        Assert.True(host.Waiting);         // over the last frame
        Assert.NotNull(host.Frame);

        _now += TimeSpan.FromMinutes(30);
        presenter.Update();
        Assert.True(presenter.IsShown);    // never auto-hidden: the machine stays locked
        Assert.Equal(0, host.Closes);
        Assert.Equal(1, host.Opens);
    }

    [Fact]
    public void LockAndExam_Supersede_ThenLectureReturns()
    {
        (AgentState state, FakeViewHost host, BroadcastViewerPresenter presenter) = Create();
        state.BroadcastRequested = Target;
        state.ApplyState();

        state.IsScreenLocked = true;
        state.ApplyState();
        Assert.False(presenter.IsShown);
        Assert.NotNull(state.BroadcastRequested);
        presenter.OnFrame(new Bitmap(4, 4)); // frames while locked are dropped
        Assert.Null(host.Frame);

        state.IsScreenLocked = false;
        state.IsKioskModeActive = true;
        state.ApplyState();
        Assert.False(presenter.IsShown);

        state.IsKioskModeActive = false;
        state.ApplyState();
        Assert.True(presenter.IsShown);
        Assert.True(host.Waiting);
        Assert.Equal(2, host.Opens);
    }

    [Fact]
    public void Stop_Closes()
    {
        (AgentState state, FakeViewHost host, BroadcastViewerPresenter presenter) = Create();
        state.BroadcastRequested = Target;
        state.ApplyState();
        state.BroadcastRequested = null;
        state.ApplyState();
        Assert.False(presenter.IsShown);
        Assert.Equal(1, host.Closes);
    }

    [Fact]
    public void FailSafe_Closes()
    {
        (AgentState state, FakeViewHost _, BroadcastViewerPresenter presenter) = Create();
        state.BroadcastRequested = Target;
        state.ApplyState();
        state.ClearForFailSafe();
        state.ApplyState();
        Assert.False(presenter.IsShown);
    }

    [Fact]
    public void DisplayChange_Rebuilds_AndReportsBuild()
    {
        (AgentState state, FakeViewHost host, BroadcastViewerPresenter presenter) = Create();
        state.BroadcastRequested = Target;
        state.ApplyState();
        Assert.False(presenter.Update());  // nothing changed: only a foreground check
        Assert.True(host.ForegroundChecks > 0);

        host.Covers = false;               // projector plugged in
        Assert.True(presenter.Update());
        Assert.Equal(1, host.Rebuilds);
    }

    [Fact]
    public void FrameWithoutRequest_IsDisposedNotShown()
    {
        (AgentState _, FakeViewHost host, BroadcastViewerPresenter presenter) = Create();
        var bmp = new Bitmap(4, 4);
        presenter.OnFrame(bmp);
        Assert.Null(host.Frame);
        Assert.Throws<ArgumentException>(() => _ = bmp.Width); // disposed
    }

    [Theory]
    [InlineData(false, false, true, true)]
    [InlineData(true, false, true, false)]
    [InlineData(false, true, true, false)]
    [InlineData(false, false, false, false)]
    public void ShouldShow_Priority(bool kiosk, bool locked, bool requested, bool expected)
        => Assert.Equal(expected, BroadcastViewerPresenter.ShouldShow(kiosk, locked, requested));
}

public class BroadcastFailSafeTests
{
    private static readonly BroadcastTarget Target = new(IPAddress.Parse("239.255.42.99"), 5005);

    [Theory]
    [InlineData(15.0, true)]
    [InlineData(14.9, false)]
    public void ShouldTrigger_BroadcastLocked(double silence, bool expected)
    {
        const long now = 1_000_000;
        Assert.Equal(expected, FailSafeWatchdog.ShouldTrigger(false, false, true, now - (long)(silence * 1000), now));
        Assert.False(FailSafeWatchdog.ShouldTrigger(false, false, false, now - 600_000, now));
    }

    [Fact]
    public void Watchdog_ActsInBroadcastLock()
    {
        long now = 100_000;
        long lastPacket = now;
        var hook = new FakeHook();
        var policy = new FakeTaskManagerPolicy();
        var state = new AgentState(hook, policy) { BroadcastRequested = Target };
        state.ApplyState();
        var ui = new ManualContext();
        int unlocks = 0;
        using var watchdog = new FailSafeWatchdog(state, hook, () => lastPacket, ui, () =>
        {
            unlocks++;
            state.ClearForFailSafe();
            state.ApplyState();
        }, () => now, policy);

        now += 14_000;
        watchdog.Check();
        Assert.True(hook.Blocking);
        Assert.Equal(0, ui.Pending);

        now += 1_000;                      // 15 s of silence
        watchdog.Check();
        Assert.False(hook.Blocking);       // timer thread, immediately
        Assert.False(policy.Locked);       // Task Manager restored immediately
        Assert.Equal(1, ui.Pending);       // rest posted (never Invoke)

        ui.RunAll();
        Assert.Equal(1, unlocks);
        Assert.Null(state.BroadcastRequested);
        Assert.False(hook.IsInstalled);

        now += 5_000;
        watchdog.Check();                  // no longer input-locked: idle
        Assert.Equal(0, ui.Pending);
    }

    [Fact]
    public void Watchdog_ReconnectBeforePost_KeepsBroadcastLock()
    {
        long now = 100_000;
        long lastPacket = now;
        var hook = new FakeHook();
        var policy = new FakeTaskManagerPolicy();
        var state = new AgentState(hook, policy) { BroadcastRequested = Target };
        state.ApplyState();
        var ui = new ManualContext();
        int unlocks = 0;
        using var watchdog = new FailSafeWatchdog(state, hook, () => lastPacket, ui, () => unlocks++, () => now, policy);

        now += 16_000;
        watchdog.Check();
        lastPacket = now;                  // reconnected before the UI thread ran the post
        ui.RunAll();
        Assert.Equal(0, unlocks);
        Assert.True(hook.Blocking);        // ApplyState re-armed it
        Assert.True(policy.Locked);        // and re-disabled Task Manager
        Assert.NotNull(state.BroadcastRequested);
    }
}

public class TaskManagerPolicyGuardTests
{
    [Fact]
    public void Lock_SetsValue_UnlockRestoresAbsence()
    {
        var reg = new FakePolicyRegistry();
        var guard = new TaskManagerPolicyGuard(reg);
        guard.SetLocked(true);
        Assert.Equal(1, reg.Value);
        Assert.Equal(TaskManagerPolicyGuard.AbsentMarker, reg.Marker);

        guard.SetLocked(false);
        Assert.Null(reg.Value);
        Assert.Null(reg.Marker);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(1)]                        // set by the school's own policy: put back, never deleted
    public void Unlock_RestoresPreviousDword(int previous)
    {
        var reg = new FakePolicyRegistry { Value = previous };
        var guard = new TaskManagerPolicyGuard(reg);
        guard.SetLocked(true);
        Assert.Equal(1, reg.Value);
        guard.Release();
        Assert.Equal(previous, reg.Value);
        Assert.Null(reg.Marker);
    }

    [Fact]
    public void RepeatedLock_WritesOnce_RepeatedReleaseNoop()
    {
        var reg = new FakePolicyRegistry();
        var guard = new TaskManagerPolicyGuard(reg);
        guard.SetLocked(true);
        guard.SetLocked(true);
        guard.SetLocked(true);
        Assert.Equal(1, reg.Writes);
        guard.Release();
        reg.Value = 1;                     // someone else set it afterwards
        guard.Release();
        guard.SetLocked(false);
        Assert.Equal(1, reg.Value);        // not ours: untouched
    }

    [Fact]
    public void Release_WithoutLock_DoesNotTouchForeignValue()
    {
        var reg = new FakePolicyRegistry { Value = 1 };
        var guard = new TaskManagerPolicyGuard(reg);
        guard.Release();
        guard.RecoverStale();              // no marker: not ours
        Assert.Equal(1, reg.Value);
    }

    [Fact]
    public void CrashRecovery_RestoresFromMarker()
    {
        var reg = new FakePolicyRegistry();
        new TaskManagerPolicyGuard(reg).SetLocked(true); // agent "crashes" while locked
        Assert.Equal(1, reg.Value);

        var next = new TaskManagerPolicyGuard(reg);       // next start
        next.RecoverStale();
        Assert.Null(reg.Value);
        Assert.Null(reg.Marker);
    }

    [Fact]
    public void StaleMarker_KeptAsTrueOriginal_WhenLockingAgain()
    {
        var reg = new FakePolicyRegistry { Value = 1, Marker = "dword:0" }; // recovery could not run
        var guard = new TaskManagerPolicyGuard(reg);
        guard.SetLocked(true);
        Assert.Equal("dword:0", reg.Marker);
        guard.Release();
        Assert.Equal(0, reg.Value);
    }

    [Fact]
    public void AccessDenied_NeverThrows()
    {
        var reg = new FakePolicyRegistry { DenyWrites = true };
        var guard = new TaskManagerPolicyGuard(reg);
        guard.SetLocked(true);
        guard.Release();
        guard.RecoverStale();
        Assert.Null(reg.Value);
        Assert.False(guard.IsEngaged);
    }

    [Fact]
    public void CorruptMarker_RemovesValue()
    {
        var reg = new FakePolicyRegistry { Value = 1, Marker = "garbage" };
        new TaskManagerPolicyGuard(reg).RecoverStale();
        Assert.Null(reg.Value);
        Assert.Null(reg.Marker);
    }

    [Theory]
    [InlineData(null, "absent")]
    [InlineData(0, "dword:0")]
    [InlineData(1, "dword:1")]
    public void Marker_RoundTrips(int? previous, string marker)
    {
        Assert.Equal(marker, TaskManagerPolicyGuard.Encode(previous));
        Assert.True(TaskManagerPolicyGuard.TryDecode(marker, out int? decoded));
        Assert.Equal(previous, decoded);
    }

    [Fact]
    public void AgentState_DrivesPolicy_FailSafeRestores()
    {
        var reg = new FakePolicyRegistry();
        var guard = new TaskManagerPolicyGuard(reg);
        var state = new AgentState(new FakeHook(), guard) { IsScreenLocked = true };
        state.ApplyState();
        Assert.Equal(1, reg.Value);

        state.IsScreenLocked = false;      // lock → broadcast: stays disabled, no extra write
        state.BroadcastRequested = new BroadcastTarget(IPAddress.Parse("239.255.42.99"), 5005);
        state.ApplyState();
        Assert.Equal(1, reg.Value);
        Assert.Equal(1, reg.Writes);

        state.ClearForFailSafe();
        state.ApplyState();
        Assert.Null(reg.Value);
        Assert.Null(reg.Marker);
    }
}
