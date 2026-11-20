using LabAgent.Broadcast;
using LabAgent.Net;

namespace LabAgent.Tests;

/// <summary>v1.7 lecture reception report (METRICS_REPORT.broadcast).</summary>
public class BroadcastReceptionTests
{
    [Fact]
    public void Inactive_Null_AndResets()
    {
        var r = new BroadcastReception();
        Assert.Null(r.Sample(false, 1000, 0, 0, -1));
    }

    [Fact]
    public void NoFrameYet_NoSignal()
    {
        var r = new BroadcastReception();
        Assert.Equal("NO_SIGNAL", r.Sample(true, 1000, 0, 0, -1)!.State);
        Assert.Equal("NO_SIGNAL", r.Sample(true, 3000, 0, 0, -1)!.State);
    }

    [Fact]
    public void Healthy_FpsAndLoss()
    {
        var r = new BroadcastReception();
        r.Sample(true, 10_000, 100, 0, 9_990);
        BroadcastRxDto d = r.Sample(true, 12_000, 120, 1, 11_950)!; // 20 frames / 2 s, 1 dropped
        Assert.Equal(10, d.Fps);
        Assert.Equal(4.8, d.LossPercent);
        Assert.Equal(50, d.LastFrameAgeMs);
        Assert.Equal("OK", d.State);
    }

    [Fact]
    public void HeavyLoss_Degraded_StaleFrames_NoSignal()
    {
        var r = new BroadcastReception();
        r.Sample(true, 0, 0, 0, 0);
        Assert.Equal("DEGRADED", r.Sample(true, 2000, 6, 4, 1900)!.State);   // 40 % lost
        Assert.Equal("NO_SIGNAL", r.Sample(true, 9000, 6, 4, 1900)!.State);  // last frame 7 s ago
    }

    [Fact]
    public void CounterReset_NoNegativeDelta()
    {
        var r = new BroadcastReception();
        r.Sample(true, 0, 500, 50, 0);
        BroadcastRxDto d = r.Sample(true, 2000, 10, 0, 1990)!; // receiver restarted: totals smaller
        Assert.Equal(5, d.Fps);
        Assert.Equal(0, d.LossPercent);
    }

    [Fact]
    public void Metrics_OmitsBroadcastWhenNull()
    {
        string plain = System.Text.Encoding.UTF8.GetString(ProtocolJson.Serialize(new MetricsReport(25.5, 60, 40)));
        Assert.DoesNotContain("broadcast", plain);
        string with = System.Text.Encoding.UTF8.GetString(ProtocolJson.Serialize(
            new MetricsReport(1, 2, 3, new BroadcastRxDto(9.5, 1.2, 80, "OK"))));
        Assert.Contains("\"broadcast\":{\"fps\":9.5,\"lossPercent\":1.2,\"lastFrameAgeMs\":80,\"state\":\"OK\"}", with);
    }
}
