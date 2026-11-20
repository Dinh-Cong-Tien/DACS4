using LabAgent.Net;
using LabAgent.Remote;

namespace LabAgent.Tests;

/// <summary>Change detection (docs/04 §5) and reconnect jitter (docs/04 §1).</summary>
public class AlgorithmTests
{
    private static byte[] Frame(byte fill) => Enumerable.Repeat(fill, FrameChangeDetector.GridW * FrameChangeDetector.GridH).ToArray();

    [Fact]
    public void FirstFrame_AlwaysSent()
        => Assert.True(new FrameChangeDetector().ShouldSend(Frame(10), 0));

    [Fact]
    public void StaticScreen_SkippedUntilKeyframe()
    {
        var d = new FrameChangeDetector();
        d.MarkSent(Frame(50), 0);
        Assert.False(d.ShouldSend(Frame(50), 66));
        Assert.False(d.ShouldSend(Frame(53), 132)); // noise ≤ 6
        Assert.True(d.ShouldSend(Frame(50), FrameChangeDetector.KeyframeMs));
        Assert.Equal(2, d.Skipped);
    }

    [Fact]
    public void CursorMove_IsDetected()
    {
        var d = new FrameChangeDetector();
        d.MarkSent(Frame(50), 0);
        byte[] f = Frame(50);
        f[1000] = 255;
        f[1001] = 255;
        Assert.True(d.ShouldSend(f, 66));
    }

    [Fact]
    public void SampleLuma_ReadsGrid()
    {
        using var bmp = new System.Drawing.Bitmap(1280, 720, System.Drawing.Imaging.PixelFormat.Format24bppRgb);
        using (var g = System.Drawing.Graphics.FromImage(bmp)) g.Clear(System.Drawing.Color.White);
        byte[] y = FrameChangeDetector.SampleLuma(bmp);
        Assert.Equal(160 * 90, y.Length);
        Assert.All(y, v => Assert.True(v >= 254));
    }

    [Fact]
    public void Jitter_StaysWithinOneSecond()
    {
        var rng = new Random(1);
        for (int i = 0; i < 1000; i++)
        {
            TimeSpan t = AgentClient.WithJitter(AgentClient.ReconnectDelay, rng);
            Assert.InRange(t.TotalMilliseconds, 3000, 3999);
        }
    }
}
