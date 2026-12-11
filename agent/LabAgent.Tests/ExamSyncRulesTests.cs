using System.Drawing;
using System.Net;
using LabAgent.Broadcast;
using LabAgent.Core;
using LabAgent.Exam;
using LabAgent.Net;
using LabAgent.UI;

namespace LabAgent.Tests;

/// <summary>Manually advanced UTC clock.</summary>
internal sealed class FakeClock
{
    public DateTime Now { get; set; } = new(2026, 11, 10, 8, 0, 0, DateTimeKind.Utc);

    public void Advance(double seconds) => Now = Now.AddSeconds(seconds);
}

public class AckWaitTrackerTests
{
    [Fact]
    public void NotTracking_DoesNothing()
    {
        var clock = new FakeClock();
        var ack = new AckWaitTracker(() => clock.Now);
        clock.Advance(60);
        Assert.Equal(AckAction.None, ack.Tick(counting: true));
    }

    [Fact]
    public void TenSecondsConnected_ForceResendOnce_ThenGiveUpAfterTenMore()
    {
        var clock = new FakeClock();
        var ack = new AckWaitTracker(() => clock.Now);
        ack.Start();

        clock.Advance(9.9);
        Assert.Equal(AckAction.None, ack.Tick(true));
        clock.Advance(0.1);
        Assert.Equal(AckAction.ForceResend, ack.Tick(true));

        clock.Advance(9.9);
        Assert.Equal(AckAction.None, ack.Tick(true));
        clock.Advance(0.1);
        Assert.Equal(AckAction.GiveUp, ack.Tick(true));

        Assert.False(ack.IsTracking);
        clock.Advance(30);
        Assert.Equal(AckAction.None, ack.Tick(true)); // gives up exactly once
    }

    [Fact]
    public void TimeOffline_DoesNotCount()
    {
        var clock = new FakeClock();
        var ack = new AckWaitTracker(() => clock.Now);
        ack.Start();

        clock.Advance(8);
        Assert.Equal(AckAction.None, ack.Tick(counting: false)); // disconnected: window restarts
        clock.Advance(8);
        Assert.Equal(AckAction.None, ack.Tick(true));
        clock.Advance(2);
        Assert.Equal(AckAction.ForceResend, ack.Tick(true));
    }

    [Fact]
    public void Reconnect_RestartsSequence()
    {
        var clock = new FakeClock();
        var ack = new AckWaitTracker(() => clock.Now);
        ack.Start();
        clock.Advance(10);
        Assert.Equal(AckAction.ForceResend, ack.Tick(true));

        ack.Restart(); // new connection
        clock.Advance(10);
        Assert.Equal(AckAction.ForceResend, ack.Tick(true)); // back to stage 0, not GiveUp
    }

    [Fact]
    public void Stop_EndsTracking()
    {
        var clock = new FakeClock();
        var ack = new AckWaitTracker(() => clock.Now);
        ack.Start();
        ack.Stop();
        clock.Advance(30);
        Assert.Equal(AckAction.None, ack.Tick(true));
    }
}

public class OrphanWatchTests
{
    [Fact]
    public void DueExactlyOnceAfterFiveSeconds()
    {
        var clock = new FakeClock();
        var watch = new OrphanWatch(() => clock.Now);
        watch.Arm();
        clock.Advance(4.9);
        Assert.False(watch.PollDue());
        clock.Advance(0.1);
        Assert.True(watch.PollDue());
        Assert.False(watch.PollDue());
        Assert.False(watch.IsArmed);
    }

    [Fact]
    public void StartOrEndExam_Disarms()
    {
        var clock = new FakeClock();
        var watch = new OrphanWatch(() => clock.Now);
        watch.Arm();
        clock.Advance(2);
        watch.Disarm();
        clock.Advance(10);
        Assert.False(watch.PollDue());
    }

    [Fact]
    public void Rearm_OnNewConnection_RestartsDelay()
    {
        var clock = new FakeClock();
        var watch = new OrphanWatch(() => clock.Now);
        watch.Arm();
        clock.Advance(4);
        watch.Arm();
        clock.Advance(4);
        Assert.False(watch.PollDue());
        clock.Advance(1);
        Assert.True(watch.PollDue());
    }

    [Fact]
    public void NeverArmed_NeverDue()
    {
        var clock = new FakeClock();
        var watch = new OrphanWatch(() => clock.Now);
        clock.Advance(100);
        Assert.False(watch.PollDue());
    }
}

public class ViolationQueueTests
{
    [Fact]
    public void TakeAll_SplitsCurrentAndStale_InOrder()
    {
        var q = new ViolationQueue();
        q.Enqueue(new ExamViolation(7, ExamViolation.FocusLost, "a"));
        q.Enqueue(new ExamViolation(6, ExamViolation.MultiMonitor, "old"));
        q.Enqueue(new ExamViolation(7, ExamViolation.MultiMonitor, "b"));

        var (send, discard) = q.TakeAll(id => id == 7);

        Assert.Equal(new[] { "a", "b" }, send.Select(v => v.Details));
        Assert.Single(discard);
        Assert.Equal(6, discard[0].ExamId);
        Assert.Equal(0, q.Count);
    }

    [Fact]
    public void Bounded_DropsOldest()
    {
        var q = new ViolationQueue();
        for (int i = 0; i < ViolationQueue.Capacity; i++)
        {
            Assert.Null(q.Enqueue(new ExamViolation(1, ExamViolation.FocusLost, i.ToString())));
        }

        ExamViolation? dropped = q.Enqueue(new ExamViolation(1, ExamViolation.FocusLost, "new"));
        Assert.Equal("0", dropped?.Details);
        Assert.Equal(ViolationQueue.Capacity, q.Count);
    }
}

public class SessionMultiMonitorTests
{
    [Fact]
    public void MultiMonitorReported_LivesInSession()
    {
        var session = ExamSession.FromStartExam(new StartExamPayload(7, "T", 15, 900,
            new[] { new ExamQuestion(1, "Q", new[] { "A. x", "B. y" }) }));
        Assert.False(session.MultiMonitorReported);
        session.MultiMonitorReported = true;
        Assert.True(session.MultiMonitorReported);
    }
}

public class GapFixRuleTests
{
    [Theory]
    [InlineData(true, false, false, true)]
    [InlineData(false, true, false, true)]
    [InlineData(true, true, true, false)]
    [InlineData(false, false, false, false)]
    public void HookRetry_OnlyWhenRequiredAndMissing(bool locked, bool kiosk, bool installed, bool expected)
        => Assert.Equal(expected, FailSafeWatchdog.ShouldRetryHook(locked, kiosk, installed));

    [Fact]
    public void LockScreens_BoundsMatch_IgnoresOrder_DetectsNewMonitor()
    {
        var a = new Rectangle(0, 0, 1920, 1080);
        var b = new Rectangle(1920, 0, 1280, 1024);
        Assert.True(LockScreenGroup.BoundsMatch(new[] { a, b }, new[] { b, a }));
        Assert.False(LockScreenGroup.BoundsMatch(new[] { a }, new[] { a, b }));
        Assert.False(LockScreenGroup.BoundsMatch(new[] { a, b }, new[] { a }));
        Assert.False(LockScreenGroup.BoundsMatch(new[] { a }, new[] { new Rectangle(0, 0, 1280, 720) }));
    }

    [Fact]
    public void Multicast_SameMembership_RequiresSameLocalIp()
    {
        IPAddress g = IPAddress.Parse("239.255.42.99");
        IPAddress ip1 = IPAddress.Parse("192.168.1.101");
        IPAddress ip2 = IPAddress.Parse("192.168.1.150");
        Assert.True(MulticastReceiver.IsSameMembership(g, 5005, ip1, g, 5005, IPAddress.Parse("192.168.1.101")));
        Assert.False(MulticastReceiver.IsSameMembership(g, 5005, ip1, g, 5005, ip2));
        Assert.False(MulticastReceiver.IsSameMembership(g, 5005, ip1, g, 5006, ip1));
        Assert.False(MulticastReceiver.IsSameMembership(null, 0, null, g, 5005, ip1));
        Assert.True(MulticastReceiver.IsSameMembership(g, 5005, null, g, 5005, null));
    }
}

/// <summary>docs/04 §1: exam / evidence / viewer timers default to the monotonic clock, not DateTime.UtcNow.</summary>
public class MonotonicClockTests
{
    [Fact]
    public void FromTickCount_DifferencesAreElapsedMilliseconds()
    {
        DateTime a = LabAgent.Core.MonotonicClock.FromTickCount(1_000);
        DateTime b = LabAgent.Core.MonotonicClock.FromTickCount(11_500);
        Assert.Equal(TimeSpan.FromMilliseconds(10_500), b - a);
    }

    [Fact]
    public void Now_FollowsTickCount64_NotTheWallClock()
    {
        long before = Environment.TickCount64;
        DateTime now = LabAgent.Core.MonotonicClock.Now;
        long after = Environment.TickCount64;
        Assert.InRange(now, LabAgent.Core.MonotonicClock.FromTickCount(before), LabAgent.Core.MonotonicClock.FromTickCount(after));
    }

    [Fact]
    public void NeverFields_CompareAsLongAgo()
        => Assert.True(LabAgent.Core.MonotonicClock.Now - DateTime.MinValue > TimeSpan.FromDays(365));
}
