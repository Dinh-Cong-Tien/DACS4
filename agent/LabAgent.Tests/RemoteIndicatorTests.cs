using LabAgent.Remote;
using Xunit;

namespace LabAgent.Tests;

/// <summary>Remote Desktop transparency indicator (docs/04 §5.2): pure show/hide rules. Never opens the badge.</summary>
public class RemoteIndicatorTests
{
    [Theory]
    [InlineData(true, false, false, true, true)]
    [InlineData(false, false, false, true, false)]
    [InlineData(true, true, false, true, false)]
    [InlineData(true, false, true, true, false)]
    [InlineData(true, true, true, true, false)]
    [InlineData(true, false, false, false, false)]
    [InlineData(false, true, true, false, false)]
    public void ComputeBadgeVisible_Truth(bool remote, bool locked, bool kiosk, bool connected, bool expected)
        => Assert.Equal(expected, RemoteIndicatorState.ComputeBadgeVisible(remote, locked, kiosk, connected));

    [Fact]
    public void Initially_NothingShown()
    {
        var s = new RemoteIndicatorState();
        Assert.False(s.BadgeVisible);
        Assert.False(s.TrayActive);
        Assert.False(s.TryConsumeBalloon());
    }

    [Fact]
    public void StartRemote_ShowsBadgeTrayAndOneBalloon()
    {
        var s = new RemoteIndicatorState();
        s.SetConnected(true);
        s.StartRemote();
        Assert.True(s.BadgeVisible);
        Assert.True(s.TrayActive);
        Assert.True(s.TryConsumeBalloon());
        Assert.False(s.TryConsumeBalloon());
    }

    [Fact]
    public void StartRemote_ImpliesConnected()
    {
        var s = new RemoteIndicatorState();
        s.StartRemote();
        Assert.True(s.Connected);
        Assert.True(s.BadgeVisible);
    }

    [Fact]
    public void RepeatedStartRemote_DoesNotRearmBalloon()
    {
        var s = new RemoteIndicatorState();
        s.StartRemote();
        Assert.True(s.TryConsumeBalloon());
        s.StartRemote();
        Assert.False(s.TryConsumeBalloon());
        Assert.True(s.BadgeVisible);
    }

    [Fact]
    public void StopRemote_HidesEverything()
    {
        var s = new RemoteIndicatorState();
        s.StartRemote();
        s.StopRemote();
        Assert.False(s.BadgeVisible);
        Assert.False(s.TrayActive);
        Assert.False(s.TryConsumeBalloon());
    }

    [Fact]
    public void Disconnect_EndsSession_ReconnectDoesNotRevive()
    {
        var s = new RemoteIndicatorState();
        s.StartRemote();
        s.SetConnected(false);
        Assert.False(s.RemoteActive);
        Assert.False(s.BadgeVisible);
        Assert.False(s.TrayActive);

        s.SetConnected(true); // the server must send START_REMOTE again
        Assert.False(s.BadgeVisible);
        Assert.False(s.TrayActive);
    }

    [Fact]
    public void FailSafe_HidesIndicator()
    {
        var s = new RemoteIndicatorState();
        s.StartRemote();
        s.FailSafe();
        Assert.False(s.RemoteActive);
        Assert.False(s.BadgeVisible);
    }

    [Theory]
    [InlineData(true, false)]
    [InlineData(false, true)]
    [InlineData(true, true)]
    public void LockOrKiosk_HidesBadge_KeepsTray_RestoresAfter(bool locked, bool kiosk)
    {
        var s = new RemoteIndicatorState();
        s.StartRemote();
        s.SetScreenState(locked, kiosk);
        Assert.False(s.BadgeVisible);
        Assert.True(s.TrayActive);

        s.SetScreenState(false, false);
        Assert.True(s.BadgeVisible);
    }

    [Fact]
    public void SessionStartedWhileLocked_BalloonDeferredUntilNormal()
    {
        var s = new RemoteIndicatorState();
        s.SetScreenState(locked: true, kiosk: false);
        s.StartRemote();
        Assert.False(s.TryConsumeBalloon()); // never over the lock screen

        s.SetScreenState(false, false);
        Assert.True(s.TryConsumeBalloon());
        Assert.False(s.TryConsumeBalloon());
    }

    [Fact]
    public void SessionStoppedBeforeNormal_DropsPendingBalloon()
    {
        var s = new RemoteIndicatorState();
        s.SetScreenState(locked: false, kiosk: true);
        s.StartRemote();
        s.StopRemote();
        s.SetScreenState(false, false);
        Assert.False(s.TryConsumeBalloon());
    }

    [Fact]
    public void NewSession_GetsNewBalloon()
    {
        var s = new RemoteIndicatorState();
        s.StartRemote();
        Assert.True(s.TryConsumeBalloon());
        s.StopRemote();
        s.StartRemote();
        Assert.True(s.TryConsumeBalloon());
    }
}
