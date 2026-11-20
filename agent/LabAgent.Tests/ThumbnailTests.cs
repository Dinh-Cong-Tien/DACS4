using System.Drawing;
using LabAgent.Net;
using LabAgent.Remote;
using Xunit;

namespace LabAgent.Tests;

/// <summary>START_THUMBNAILS / THUMBNAIL_FRAME pure logic (docs/01 §3). Never captures the screen.</summary>
public class ThumbnailTests
{
    [Theory]
    [InlineData(2000, 320, 2000, 320)]
    [InlineData(10, 10, 1000, 160)]
    [InlineData(999_999, 4000, 10000, 480)]
    [InlineData(1000, 160, 1000, 160)]
    [InlineData(10000, 480, 10000, 480)]
    [InlineData(-5, -5, 1000, 160)]
    public void Clamp_KeepsParamsInRange(int interval, int width, int expectedInterval, int expectedWidth)
        => Assert.Equal(new ThumbnailSettings(expectedInterval, expectedWidth), ThumbnailCapturer.Clamp(interval, width));

    [Fact]
    public void Clamp_MissingFields_UseDefaults()
        => Assert.Equal(new ThumbnailSettings(2000, 320), ThumbnailCapturer.Clamp(null, null));

    [Fact]
    public void Payload_ParsesProtocolJson()
    {
        StartThumbnailsPayload? p = ProtocolJson.Parse<StartThumbnailsPayload>("{\"intervalMs\":2000,\"width\":320}"u8.ToArray());
        Assert.Equal(2000, p!.IntervalMs);
        Assert.Equal(320, p.Width);
        Assert.Null(ProtocolJson.TryParse<StartThumbnailsPayload>("{bad"u8.ToArray(), "START_THUMBNAILS"));
    }

    [Fact]
    public void Opcodes_MatchRegistry()
    {
        Assert.Equal(0x0014, Opcodes.StartThumbnails);
        Assert.Equal(0x0015, Opcodes.StopThumbnails);
        Assert.Equal(0x0016, Opcodes.ThumbnailFrame);
        Assert.Equal("THUMBNAIL_FRAME", Opcodes.Name(Opcodes.ThumbnailFrame));
    }

    [Theory]
    [InlineData(1920, 1080, 320, 180)]
    [InlineData(1280, 1024, 320, 256)]
    [InlineData(1366, 768, 160, 90)]
    [InlineData(1920, 1080, 480, 270)]
    [InlineData(0, 0, 320, 180)]
    public void ScaledSize_KeepsAspect(int sw, int sh, int width, int expectedH)
        => Assert.Equal(new Size(width, expectedH), ThumbnailCapturer.ScaledSize(new Size(sw, sh), width));

    [Fact]
    public void EncodeWithinLimit_SmallImage_UsesQuality50Once()
    {
        var tried = new List<int>();
        int q = ThumbnailCapturer.EncodeWithinLimit(quality => { tried.Add(quality); return 20_000; });
        Assert.Equal(50, q);
        Assert.Equal(new[] { 50 }, tried);
    }

    [Fact]
    public void EncodeWithinLimit_TooBig_FallsBackToLowerQuality()
    {
        var tried = new List<int>();
        int q = ThumbnailCapturer.EncodeWithinLimit(quality => { tried.Add(quality); return quality > 35 ? 70_000 : 60_000; });
        Assert.Equal(35, q);
        Assert.Equal(new[] { 50, 35 }, tried);
    }

    [Fact]
    public void EncodeWithinLimit_ExactlyLimit_Accepted()
        => Assert.Equal(50, ThumbnailCapturer.EncodeWithinLimit(_ => ThumbnailCapturer.MaxFrameBytes));

    [Fact]
    public void EncodeWithinLimit_NeverFits_Skips()
    {
        var tried = new List<int>();
        Assert.Equal(-1, ThumbnailCapturer.EncodeWithinLimit(quality => { tried.Add(quality); return ThumbnailCapturer.MaxFrameBytes + 1; }));
        Assert.Equal(ThumbnailCapturer.QualityLadder, tried);
    }

    private static byte[] Frame(byte fill) => Enumerable.Repeat(fill, FrameChangeDetector.GridW * FrameChangeDetector.GridH).ToArray();

    [Fact]
    public void Detector_ThumbnailKeyframe_Every10s()
    {
        var d = new FrameChangeDetector(ThumbnailCapturer.KeyframeMs);
        Assert.True(d.ShouldSend(Frame(50), 0));
        d.MarkSent(Frame(50), 0);
        Assert.False(d.ShouldSend(Frame(50), 2000));
        Assert.False(d.ShouldSend(Frame(50), 9999));
        Assert.True(d.ShouldSend(Frame(50), 10_000));
    }

    [Fact]
    public void Detector_ThumbnailChange_SentImmediately()
    {
        var d = new FrameChangeDetector(ThumbnailCapturer.KeyframeMs);
        d.MarkSent(Frame(50), 0);
        Assert.True(d.ShouldSend(Frame(90), 2000));
    }

    [Fact]
    public void Detector_DefaultKeyframe_StillOneSecond()
    {
        var d = new FrameChangeDetector();
        d.MarkSent(Frame(50), 0);
        Assert.True(d.ShouldSend(Frame(50), FrameChangeDetector.KeyframeMs));
    }

    [Fact]
    public void Detector_RejectsNonPositiveKeyframe()
        => Assert.Throws<ArgumentOutOfRangeException>(() => new FrameChangeDetector(0));

    [Fact]
    public void SampleLuma_WorksOnThumbnailSizes()
    {
        foreach (Size size in new[] { new Size(160, 90), new Size(320, 256), new Size(480, 270), new Size(160, 45) })
        {
            using var bmp = new Bitmap(size.Width, size.Height, System.Drawing.Imaging.PixelFormat.Format24bppRgb);
            using (var g = Graphics.FromImage(bmp)) g.Clear(Color.White);
            byte[] y = FrameChangeDetector.SampleLuma(bmp);
            Assert.Equal(FrameChangeDetector.GridW * FrameChangeDetector.GridH, y.Length);
            Assert.All(y, v => Assert.True(v >= 254));
        }
    }

    [Fact]
    public void StopWithoutStart_IsNoOp()
    {
        using var t = new ThumbnailCapturer();
        t.Stop("test");
        Assert.False(t.IsRunning);
        Assert.Null(t.Current);
    }
}
