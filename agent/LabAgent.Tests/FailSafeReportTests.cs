using System.Text;
using System.Text.Json;
using LabAgent.Core;
using LabAgent.Net;

namespace LabAgent.Tests;

/// <summary>v1.7 fail-safe depth (docs/07 §1c): report to the server, periodic hook refresh, student balloon.</summary>
[Collection("AgentTerms")] // reads AgentTerms.Current (TermsTests changes it)
public class FailSafeReportTests
{
    private static readonly DateTimeOffset T0 = new(2026, 11, 20, 9, 30, 15, TimeSpan.FromHours(7));

    [Fact]
    public void Journal_Empty_PeekNull()
    {
        Assert.Null(new FailSafeJournal().Peek());
    }

    [Fact]
    public void Journal_Record_ProducesReport()
    {
        var j = new FailSafeJournal();
        j.Record(T0, 17.26, ["LOCKED"]);
        FailSafeReportDto r = j.Peek()!;
        Assert.Equal("2026-11-20T09:30:15.000+07:00", r.At);
        Assert.Equal(17.3, r.SilenceSeconds);
        Assert.Equal(["LOCKED"], r.States);
        Assert.Equal(1, r.Count);
    }

    [Fact]
    public void Journal_TwoActivationsBeforeDelivery_MergeLatestAndCount()
    {
        var j = new FailSafeJournal();
        j.Record(T0, 15.2, ["LOCKED"]);
        j.Record(T0.AddMinutes(3), 40, ["EXAM"]);
        FailSafeReportDto r = j.Peek()!;
        Assert.Equal(2, r.Count);
        Assert.Equal(["EXAM"], r.States);
        Assert.Equal(40, r.SilenceSeconds);
    }

    [Fact]
    public void Journal_MarkDelivered_ClearsOnlyTheSentReport()
    {
        var j = new FailSafeJournal();
        j.Record(T0, 16, ["LOCKED"]);
        FailSafeReportDto sent = j.Peek()!;
        j.Record(T0.AddSeconds(30), 20, ["BROADCAST"]); // newer activation while the handshake was in flight
        j.MarkDelivered(sent);
        Assert.NotNull(j.Peek());                        // the newer one stays for the next handshake
        j.MarkDelivered(j.Peek());
        Assert.Null(j.Peek());
    }

    [Fact]
    public void Journal_MarkDeliveredNull_NoOp()
    {
        var j = new FailSafeJournal();
        j.Record(T0, 16, ["LOCKED"]);
        j.MarkDelivered(null);
        Assert.NotNull(j.Peek());
    }

    [Fact]
    public void Journal_NegativeSilenceClampedAndEmptyStatesUnknown()
    {
        var j = new FailSafeJournal();
        j.Record(T0, -3, []);
        Assert.Equal(0, j.Peek()!.SilenceSeconds);
        Assert.Equal(["UNKNOWN"], j.Peek()!.States);
    }

    [Fact]
    public void DescribeStates_PriorityOrder()
    {
        Assert.Equal(["EXAM", "LOCKED", "BROADCAST"], FailSafeJournal.DescribeStates(true, true, true));
        Assert.Equal(["BROADCAST"], FailSafeJournal.DescribeStates(false, false, true));
        Assert.Empty(FailSafeJournal.DescribeStates(false, false, false));
    }

    [Fact]
    public void Handshake_SerializesFailSafe_AndNullWhenAbsent()
    {
        var withReport = new HandshakeRequest("00:1A:2B:3C:4D:5E", "LAB01-PC05", "s", 1, "1.7.0", null, "sv1",
            new FailSafeReportDto("2026-11-20T09:30:15.000+07:00", 17.3, ["LOCKED", "BROADCAST"], 2));
        using JsonDocument doc = JsonDocument.Parse(Encoding.UTF8.GetString(ProtocolJson.Serialize(withReport)));
        JsonElement fs = doc.RootElement.GetProperty("failSafe");
        Assert.Equal(17.3, fs.GetProperty("silenceSeconds").GetDouble());
        Assert.Equal(2, fs.GetProperty("count").GetInt32());
        Assert.Equal("BROADCAST", fs.GetProperty("states")[1].GetString());

        var without = new HandshakeRequest("00:1A:2B:3C:4D:5E", "LAB01-PC05", "s", 1, "1.7.0", null, "sv1");
        using JsonDocument doc2 = JsonDocument.Parse(Encoding.UTF8.GetString(ProtocolJson.Serialize(without)));
        Assert.Equal(JsonValueKind.Null, doc2.RootElement.GetProperty("failSafe").ValueKind); // old servers ignore it
    }

    [Theory]
    [InlineData(true, true, 0, 30_000, true)]
    [InlineData(true, true, 0, 29_999, false)]
    [InlineData(false, true, 0, 60_000, false)]  // not locked
    [InlineData(true, false, 0, 60_000, false)]  // not installed (the retry path handles it)
    [InlineData(true, true, -1, 60_000, false)]  // clock not started yet
    public void ShouldRefreshHook_Rule(bool locked, bool installed, long last, long now, bool expected)
    {
        Assert.Equal(expected, FailSafeWatchdog.ShouldRefreshHook(locked, installed, last, now));
    }

    [Fact]
    public void Watchdog_ReinstallsHookEvery30sWhileLocked()
    {
        long now = 100_000;
        long lastPacket = now;
        var hook = new FakeHook();
        var state = new AgentState(hook) { IsScreenLocked = true };
        state.ApplyState();
        var ui = new ManualContext();
        using var watchdog = new FailSafeWatchdog(state, hook, () => lastPacket, ui, () => { }, () => now);

        watchdog.Check();                       // clock starts
        for (int i = 0; i < 29; i++)
        {
            now += 1_000;
            lastPacket = now;                   // server alive
            watchdog.Check();
        }

        Assert.Equal(0, ui.Pending);
        now += 1_000;
        lastPacket = now;
        watchdog.Check();                       // 30 s since the lock began
        Assert.Equal(1, ui.Pending);
        watchdog.Check();                       // one post at a time
        Assert.Equal(1, ui.Pending);
        ui.RunAll();
        Assert.Equal(1, hook.Reinstalls);
        Assert.True(hook.Blocking);

        state.IsScreenLocked = false;
        state.ApplyState();
        now += 60_000;
        lastPacket = now;
        watchdog.Check();                       // unlocked: no refresh
        Assert.Equal(0, ui.Pending);
    }

    [Fact]
    public void Watchdog_FailSafeStillWinsOverRefresh()
    {
        long now = 100_000;
        long lastPacket = now;
        var hook = new FakeHook();
        var state = new AgentState(hook) { IsScreenLocked = true };
        state.ApplyState();
        var ui = new ManualContext();
        int unlocks = 0;
        using var watchdog = new FailSafeWatchdog(state, hook, () => lastPacket, ui, () => unlocks++, () => now);
        watchdog.Check();
        now += 31_000;                          // silent for 31 s: fail-safe, not a refresh
        watchdog.Check();
        Assert.False(hook.Blocking);
        ui.RunAll();
        Assert.Equal(1, unlocks);
        Assert.Equal(0, hook.Reinstalls);
    }

    [Fact]
    public void BalloonText_NamesWhatWasReleased()
    {
        string t = FailSafeJournal.BalloonText(["EXAM", "LOCKED"]);
        Assert.Contains("15 giây", t);
        Assert.Contains("thoát chế độ thi", t);
        Assert.Contains("mở khóa màn hình", t);
        Assert.DoesNotContain("trình chiếu", t);
        Assert.Contains("trả lại quyền sử dụng", FailSafeJournal.BalloonText([]));
    }
}
