using System.Drawing;
using System.Text;
using System.Text.Json;
using LabAgent.Net;
using LabAgent.Remote;

namespace LabAgent.Tests;

/// <summary>v1.18: adaptive remote-desktop quality (levels, governor, REMOTE_QUALITY, REMOTE_INFO.quality).</summary>
public class RemoteQualityV118Tests
{
    // ---------- level table (contract §1) ----------

    [Theory]
    [InlineData(0, 1920, 1080, 70, 85, 80, 33, 30, 4096)]
    [InlineData(1, 1600, 900, 65, 80, 75, 40, 25, 2560)]
    [InlineData(2, 1280, 720, 60, 75, 70, 50, 20, 1536)]
    [InlineData(3, 1024, 576, 50, 65, 60, 66, 15, 800)]
    [InlineData(4, 800, 450, 40, 55, 50, 83, 12, 400)]
    public void Profile_Table(int level, int bw, int bh, int qmin, int qmax, int qstart, int interval, int fps, int kb)
    {
        RemoteQualityProfile p = RemoteQualityProfile.For(level);
        Assert.Equal(level, p.Level);
        Assert.Equal(new Size(bw, bh), p.Box);
        Assert.Equal(qmin, p.MinQuality);
        Assert.Equal(qmax, p.MaxQuality);
        Assert.Equal(qstart, p.StartQuality);
        Assert.Equal(interval, p.FrameIntervalMs);
        Assert.Equal(fps, p.MaxFps);
        Assert.Equal(kb * 1024, p.MaxBytesPerSecond);
    }

    [Fact]
    public void Profile_Level0_EqualsV117Constants()
    {
        RemoteQualityProfile p = RemoteQualityProfile.For(0);
        Assert.Equal(new Size(ScreenCapturer.Width, ScreenCapturer.Height), p.Box);
        Assert.Equal(ScreenCapturer.InitialQuality, p.StartQuality);
        Assert.Equal(ScreenCapturer.MinQuality, p.MinQuality);
        Assert.Equal(ScreenCapturer.MaxQuality, p.MaxQuality);
        Assert.Equal(ScreenCapturer.FrameIntervalMs, p.FrameIntervalMs);
        Assert.Equal(ScreenCapturer.MaxBytesPerSecond, p.MaxBytesPerSecond);
        Assert.Equal(ScreenCapturer.HighWaterBytes, p.HighWaterBytes(new Size(1366, 768))); // never scaled at level 0
        Assert.Equal(ScreenCapturer.LowWaterBytes, p.LowWaterBytes(new Size(800, 600)));
    }

    [Theory]
    [InlineData(-3, 0)]
    [InlineData(7, 4)]
    public void Profile_LevelClamped(int level, int expected) => Assert.Equal(expected, RemoteQualityProfile.For(level).Level);

    [Theory]
    [InlineData(2, 1280, 720, 160, 80)]   // 360 KB × 0.444 = 160 KB
    [InlineData(3, 1024, 576, 102, 51)]   // × 0.284
    [InlineData(4, 800, 450, 62, 31)]     // × 0.174
    [InlineData(4, 200, 100, 24, 12)]     // minimum 24 / 12 KB
    public void Profile_WaterMarks_ScaleWithArea(int level, int w, int h, int highKb, int lowKb)
    {
        RemoteQualityProfile p = RemoteQualityProfile.For(level);
        Assert.Equal(highKb, p.HighWaterBytes(new Size(w, h)) / 1024);
        Assert.Equal(lowKb, p.LowWaterBytes(new Size(w, h)) / 1024);
    }

    [Theory]
    [InlineData(2560, 1440, 1, 1600, 900)]
    [InlineData(1920, 1080, 2, 1280, 720)]
    [InlineData(1920, 1200, 2, 1152, 720)]   // 16:10 keeps its ratio
    [InlineData(1920, 1080, 4, 800, 450)]
    [InlineData(1366, 768, 3, 1024, 576)]
    [InlineData(1024, 768, 2, 960, 720)]
    [InlineData(800, 600, 3, 768, 576)]
    [InlineData(640, 480, 4, 600, 450)]
    [InlineData(1280, 720, 2, 1280, 720)]    // equal to the box → native
    [InlineData(1024, 600, 1, 1024, 600)]    // smaller than the box → never upscaled
    public void FitSize_LevelBox(int sw, int sh, int level, int ew, int eh)
    {
        Size s = ScreenCapturer.FitSize(new Size(sw, sh), RemoteQualityProfile.For(level).Box);
        Assert.Equal(new Size(ew, eh), s);
        Assert.Equal(0, s.Width % 2);
        Assert.Equal(0, s.Height % 2);
    }

    [Fact]
    public void FitSize_InvalidScreen_ReturnsBox()
        => Assert.Equal(new Size(800, 450), ScreenCapturer.FitSize(Size.Empty, RemoteQualityProfile.For(4).Box));

    [Theory]
    [InlineData(70, 200 * 1024, 65)]   // > 160 KB at 1280×720 → −5
    [InlineData(60, 200 * 1024, 60)]   // min 60
    [InlineData(70, 50 * 1024, 75)]    // < 80 KB → +5
    [InlineData(75, 10 * 1024, 75)]    // max 75
    [InlineData(70, 100 * 1024, 70)]
    public void AdaptQuality_Level2(int quality, int bytes, int expected)
        => Assert.Equal(expected, ScreenCapturer.AdaptQuality(quality, bytes, RemoteQualityProfile.For(2), new Size(1280, 720)));

    [Fact]
    public void AdaptQuality_Level0_SameAsV117()
    {
        foreach (int bytes in new[] { 10, 100, 250, 400 })
        {
            foreach (int q in new[] { 70, 75, 80, 85 })
            {
                Assert.Equal(ScreenCapturer.AdaptQuality(q, bytes * 1024),
                    ScreenCapturer.AdaptQuality(q, bytes * 1024, RemoteQualityProfile.For(0), new Size(1920, 1080)));
            }
        }
    }

    [Theory]
    [InlineData(400 * 1024, 0, 300, 4, 700)]   // level 4 budget spent after 300 ms → wait 700 ms
    [InlineData(400 * 1024 - 1, 0, 300, 4, 0)]
    [InlineData(1536 * 1024, 0, 500, 2, 500)]
    [InlineData(900 * 1024, 0, 500, 0, 0)]     // level 0: 2.5 MB/s, still under
    public void BudgetWaitMs_PerLevel(long bytes, long start, long now, int level, int expected)
        => Assert.Equal(expected, ScreenCapturer.BudgetWaitMs(bytes, start, now, RemoteQualityProfile.For(level).MaxBytesPerSecond));

    // ---------- modes ----------

    [Theory]
    [InlineData("AUTO", RemoteQualityMode.Auto)]
    [InlineData("HIGH", RemoteQualityMode.High)]
    [InlineData("BALANCED", RemoteQualityMode.Balanced)]
    [InlineData("LOW", RemoteQualityMode.Low)]
    [InlineData("low", RemoteQualityMode.Low)]
    [InlineData("ULTRA", RemoteQualityMode.Auto)]
    [InlineData("", RemoteQualityMode.Auto)]
    [InlineData(null, RemoteQualityMode.Auto)]
    public void Mode_Parse(string? wire, RemoteQualityMode expected) => Assert.Equal(expected, RemoteQualityModes.Parse(wire));

    [Fact]
    public void Mode_ToWire_RoundTrips()
    {
        foreach (RemoteQualityMode m in Enum.GetValues<RemoteQualityMode>())
        {
            Assert.Equal(m, RemoteQualityModes.Parse(RemoteQualityModes.ToWire(m)));
        }
    }

    // ---------- governor (contract §4) ----------

    [Theory]
    [InlineData(RemoteQualityMode.Auto, 2, 0, 2)]
    [InlineData(RemoteQualityMode.Auto, 1, 3, 3)]
    [InlineData(RemoteQualityMode.High, 0, 4, 0)]       // fixed modes ignore the local level
    [InlineData(RemoteQualityMode.Balanced, 2, 4, 2)]
    [InlineData(RemoteQualityMode.Low, 4, 0, 4)]
    public void Effective(RemoteQualityMode mode, int server, int local, int expected)
        => Assert.Equal(expected, RemoteQualityGovernor.Effective(mode, server, local));

    [Theory]
    [InlineData(3, 0, 300.0, WindowVerdict.Inconclusive)]  // < 4 frames: static screen
    [InlineData(2, 1, 0.0, WindowVerdict.Inconclusive)]
    [InlineData(4, 0, 280.0, WindowVerdict.Bad)]           // avg 70 ms
    [InlineData(4, 0, 276.0, WindowVerdict.Neutral)]       // avg 69 ms
    [InlineData(7, 3, 0.0, WindowVerdict.Bad)]             // 30 % dropped
    [InlineData(0, 5, 0.0, WindowVerdict.Bad)]             // everything dropped
    [InlineData(20, 1, 400.0, WindowVerdict.Good)]         // avg 20 ms, 4.8 % dropped
    [InlineData(19, 1, 100.0, WindowVerdict.Good)]         // exactly 5 % dropped is still good
    [InlineData(18, 2, 100.0, WindowVerdict.Neutral)]      // 10 % dropped
    [InlineData(10, 0, 210.0, WindowVerdict.Neutral)]      // avg 21 ms
    public void Judge(int sent, int dropped, double writeMsSum, WindowVerdict expected)
        => Assert.Equal(expected, RemoteQualityGovernor.Judge(sent, dropped, writeMsSum));

    private static void SendFrames(RemoteQualityGovernor g, long from, int count, double writeMs, int dropped = 0)
    {
        for (int i = 0; i < count; i++)
        {
            g.RecordSent(50_000, writeMs, from + i * 10);
        }

        for (int i = 0; i < dropped; i++)
        {
            g.RecordDropped(from + (count + i) * 10);
        }
    }

    [Fact]
    public void Governor_BadWindow_StepsDown_OneLevelPerWindow()
    {
        var g = new RemoteQualityGovernor();
        g.BeginSession(0);
        SendFrames(g, 0, 10, 120);
        Assert.Equal(0, g.LocalLevel);   // window not closed yet
        g.Tick(1999);
        Assert.Equal(0, g.LocalLevel);
        g.Tick(2000);
        Assert.Equal(1, g.LocalLevel);
        Assert.Equal(1, g.EffectiveLevel);

        for (int w = 1; w <= 6; w++)
        {
            SendFrames(g, 2000 * w, 10, 0, dropped: 10);
            g.Tick(2000 * (w + 1));
        }

        Assert.Equal(4, g.LocalLevel);   // max 4
    }

    [Fact]
    public void Governor_FewFrames_NoConclusion_KeepsGoodStreak()
    {
        var g = new RemoteQualityGovernor();
        g.BeginSession(0);
        SendFrames(g, 0, 10, 300);
        g.Tick(2000);                    // bad → 1
        SendFrames(g, 2000, 10, 5);
        g.Tick(4000);                    // good 1
        Assert.Equal(1, g.GoodWindows);
        SendFrames(g, 4000, 3, 500);     // 3 frames only, even if slow
        g.Tick(6000);
        Assert.Equal(1, g.LocalLevel);
        Assert.Equal(1, g.GoodWindows);
    }

    [Fact]
    public void Governor_ThreeGoodWindows_StepUp()
    {
        var g = new RemoteQualityGovernor();
        g.BeginSession(0);
        SendFrames(g, 0, 10, 100);
        g.Tick(2000);
        SendFrames(g, 2000, 10, 100);
        g.Tick(4000);
        Assert.Equal(2, g.LocalLevel);

        // v1.19: level 1 failed at t=4000 → stepping back into it within 60 s needs 8 good windows; after 60 s → 3.
        const long T = 4000 + RemoteQualityGovernor.FailMemoryMs;
        g.Tick(T); // idle window (inconclusive)
        SendFrames(g, T, 10, 5);
        g.Tick(T + 2000);
        SendFrames(g, T + 2000, 10, 5);
        g.Tick(T + 4000);
        Assert.Equal(2, g.LocalLevel);
        Assert.Equal(2, g.GoodWindows);
        SendFrames(g, T + 4000, 10, 5);
        g.Tick(T + 6000);
        Assert.Equal(1, g.LocalLevel);
        Assert.Equal(0, g.GoodWindows);
    }

    [Fact]
    public void Governor_NeutralWindow_ResetsGoodStreak()
    {
        var g = new RemoteQualityGovernor();
        g.BeginSession(0);
        SendFrames(g, 0, 10, 100);
        g.Tick(2000);
        SendFrames(g, 2000, 10, 5);
        g.Tick(4000);
        SendFrames(g, 4000, 10, 5);
        g.Tick(6000);
        Assert.Equal(2, g.GoodWindows);
        SendFrames(g, 6000, 10, 40);     // 40 ms: neither good nor bad
        g.Tick(8000);
        Assert.Equal(0, g.GoodWindows);
        Assert.Equal(1, g.LocalLevel);
    }

    [Fact]
    public void Governor_LocalLevelNeverBelowZero()
    {
        var g = new RemoteQualityGovernor();
        g.BeginSession(0);
        for (int w = 0; w < 6; w++)
        {
            SendFrames(g, 2000 * w, 10, 1);
            g.Tick(2000 * (w + 1));
        }

        Assert.Equal(0, g.LocalLevel);
    }

    [Fact]
    public void Governor_Auto_MaxOfServerAndLocal_FixedModesIgnoreLocal()
    {
        var g = new RemoteQualityGovernor();
        g.BeginSession(0);
        SendFrames(g, 0, 10, 100);
        g.Tick(2000);                                    // local 1
        g.SetServer(RemoteQualityMode.Auto, 3, 2100);
        Assert.Equal(new RemoteQualityState(RemoteQualityMode.Auto, 3, 3, 1), g.Snapshot());
        g.SetServer(RemoteQualityMode.Auto, 0, 2200);
        Assert.Equal(1, g.EffectiveLevel);
        g.SetServer(RemoteQualityMode.High, 0, 2300);
        Assert.Equal(0, g.EffectiveLevel);               // local still computed, not applied
        Assert.Equal(1, g.LocalLevel);
        g.SetServer(RemoteQualityMode.Low, 9, 2400);     // clamped
        Assert.Equal(new RemoteQualityState(RemoteQualityMode.Low, 4, 4, 1), g.Snapshot());
    }

    [Fact]
    public void Governor_NewSession_ResetsLocal()
    {
        var g = new RemoteQualityGovernor();
        g.BeginSession(0);
        SendFrames(g, 0, 10, 300);
        g.Tick(2000);
        SendFrames(g, 2000, 10, 5);
        g.Tick(4000);
        Assert.Equal(1, g.LocalLevel);
        Assert.Equal(1, g.GoodWindows);
        g.BeginSession(60_000);
        Assert.Equal(0, g.LocalLevel);
        Assert.Equal(0, g.GoodWindows);
        Assert.Equal(new RemoteQualityState(RemoteQualityMode.Auto, 0, 0, 0), g.Snapshot());
    }

    [Fact]
    public void Governor_NewSession_StartsWithFreshCounters()
    {
        var g = new RemoteQualityGovernor();
        g.BeginSession(0);
        SendFrames(g, 0, 10, 300);           // bad frames of the old session …
        g.BeginSession(1500);                // … are forgotten
        SendFrames(g, 1500, 10, 5);
        g.Tick(3500);
        Assert.Equal(0, g.LocalLevel);
        Assert.Equal(1, g.GoodWindows);
    }

    [Theory]
    [InlineData(10_000, 14_000, 2)]   // received 4 s before START_REMOTE → applied
    [InlineData(10_000, 15_000, 2)]   // exactly 5 s
    [InlineData(10_000, 15_001, 0)]   // older → level 0 / AUTO
    public void Governor_RememberedWithin5s(long receivedAt, long startAt, int expectedLevel)
    {
        var g = new RemoteQualityGovernor();
        g.SetServer(RemoteQualityMode.Balanced, 2, receivedAt);
        g.BeginSession(startAt);
        RemoteQualityState s = g.Snapshot();
        Assert.Equal(expectedLevel, s.Level);
        Assert.Equal(expectedLevel == 0 ? RemoteQualityMode.Auto : RemoteQualityMode.Balanced, s.Mode);
    }

    [Fact]
    public void Governor_AfterSession_PacketDuringStreamingNotReusedLater()
    {
        var g = new RemoteQualityGovernor();
        g.BeginSession(0);
        g.SetServer(RemoteQualityMode.Auto, 3, 1000);
        Assert.Equal(3, g.EffectiveLevel);   // applies to the running session at once
        g.BeginSession(30_000);              // next session much later → back to 0
        Assert.Equal(0, g.EffectiveLevel);
    }

    [Fact]
    public void Governor_PacketAfterStart_AppliesImmediately()
    {
        var g = new RemoteQualityGovernor();
        g.BeginSession(5000);
        g.SetServer(RemoteQualityMode.Auto, 2, 5010);
        Assert.Equal(2, g.EffectiveLevel);
    }

    [Fact]
    public void Governor_WindowRollsOnFrames_Too()
    {
        var g = new RemoteQualityGovernor();
        g.BeginSession(0);
        SendFrames(g, 0, 10, 90);
        g.RecordSent(1000, 1, 2500);   // closes the bad window, opens a new one with this frame
        Assert.Equal(1, g.LocalLevel);
    }

    // ---------- REMOTE_INFO throttle ----------

    [Fact]
    public void Throttle_OnePerSecond_LastStateWins()
    {
        var t = new RemoteInfoThrottle();
        Assert.False(t.TryTake(0));        // nothing pending
        t.MarkChanged();
        Assert.True(t.TryTake(100));       // first change: at once
        t.MarkChanged();
        t.MarkChanged();
        Assert.False(t.TryTake(600));      // < 1 s since the last send
        Assert.True(t.Pending);
        Assert.True(t.TryTake(1100));      // coalesced into one send
        Assert.False(t.TryTake(5000));
    }

    // ---------- REMOTE_QUALITY payload ----------

    [Fact]
    public void Opcode_Registered()
    {
        Assert.Equal(0x001C, Opcodes.RemoteQuality);
        Assert.Equal("REMOTE_QUALITY", Opcodes.Name(Opcodes.RemoteQuality));
    }

    [Theory]
    [InlineData("{\"mode\":\"AUTO\",\"level\":2}", RemoteQualityMode.Auto, 2)]
    [InlineData("{\"mode\":\"LOW\",\"level\":4}", RemoteQualityMode.Low, 4)]
    [InlineData("{\"mode\":\"BALANCED\",\"level\":2.0}", RemoteQualityMode.Balanced, 2)]
    [InlineData("{\"mode\":\"HIGH\",\"level\":9}", RemoteQualityMode.High, 4)]       // clamped
    [InlineData("{\"mode\":\"AUTO\",\"level\":-2}", RemoteQualityMode.Auto, 0)]
    [InlineData("{\"mode\":\"AUTO\",\"level\":1e30}", RemoteQualityMode.Auto, 4)]
    [InlineData("{\"mode\":\"WHAT\",\"level\":1}", RemoteQualityMode.Auto, 1)]       // unknown mode → AUTO
    [InlineData("{\"level\":3}", RemoteQualityMode.Auto, 3)]                         // missing mode → AUTO
    [InlineData("{\"mode\":7,\"level\":3}", RemoteQualityMode.Auto, 3)]
    public void RemoteQuality_Parse_Valid(string json, RemoteQualityMode mode, int level)
    {
        Assert.True(RemoteQualityPayload.TryRead(Encoding.UTF8.GetBytes(json), out RemoteQualityMode m, out int l));
        Assert.Equal(mode, m);
        Assert.Equal(level, l);
    }

    [Theory]
    [InlineData("")]
    [InlineData("{}")]
    [InlineData("{\"mode\":\"LOW\"}")]               // missing level
    [InlineData("{\"mode\":\"LOW\",\"level\":\"2\"}")] // wrong type
    [InlineData("{\"mode\":\"LOW\",\"level\":null}")]
    [InlineData("{\"mode\":\"LOW\",\"level\":2.5}")]
    [InlineData("[1,2]")]
    [InlineData("{not json")]
    public void RemoteQuality_Parse_Invalid_Ignored(string json)
        => Assert.False(RemoteQualityPayload.TryRead(Encoding.UTF8.GetBytes(json), out _, out _));

    [Fact]
    public void RemoteQuality_Serialize_CamelCase()
    {
        string json = Encoding.UTF8.GetString(ProtocolJson.Serialize(new RemoteQualityPayload("AUTO", 2)));
        Assert.Equal("{\"mode\":\"AUTO\",\"level\":2}", json);
    }

    // ---------- REMOTE_INFO.quality ----------

    private static readonly MonitorInfo Primary = new(@"\\.\DISPLAY1", new Rectangle(0, 0, 1920, 1080), true);

    [Fact]
    public void RemoteInfo_WithoutQuality_SameJsonAsV117()
    {
        string json = Encoding.UTF8.GetString(ProtocolJson.Serialize(RemoteMonitors.ToPayload(new[] { Primary }, 0)));
        Assert.DoesNotContain("quality", json);
        Assert.Equal("{\"monitors\":[{\"index\":0,\"name\":\"\\\\\\\\.\\\\DISPLAY1\",\"width\":1920,\"height\":1080,\"primary\":true}],\"current\":0}", json);
    }

    [Fact]
    public void RemoteInfo_WithQuality_Shape()
    {
        RemoteQualityInfo q = RemoteQualityInfo.From(new RemoteQualityState(RemoteQualityMode.Auto, 3, 2, 3),
            new Size(1024, 576), RemoteQualityProfile.For(3).MaxFps);
        using JsonDocument doc = JsonDocument.Parse(ProtocolJson.Serialize(RemoteMonitors.ToPayload(new[] { Primary }, 0, q)));
        JsonElement j = doc.RootElement.GetProperty("quality");
        Assert.Equal("AUTO", j.GetProperty("mode").GetString());
        Assert.Equal(3, j.GetProperty("level").GetInt32());
        Assert.Equal(2, j.GetProperty("serverLevel").GetInt32());
        Assert.Equal(3, j.GetProperty("localLevel").GetInt32());
        Assert.Equal(1024, j.GetProperty("width").GetInt32());
        Assert.Equal(576, j.GetProperty("height").GetInt32());
        Assert.Equal(15, j.GetProperty("maxFps").GetInt32());
        Assert.Equal(0, doc.RootElement.GetProperty("current").GetInt32());
    }

    [Fact]
    public void RemoteInfo_QualityRoundTrips()
    {
        var q = new RemoteQualityInfo("LOW", 4, 4, 1, 800, 450, 10);
        RemoteInfoPayload? back = ProtocolJson.Parse<RemoteInfoPayload>(
            ProtocolJson.Serialize(RemoteMonitors.ToPayload(new[] { Primary }, 0, q)));
        Assert.Equal(q, back!.Quality);
    }
}
