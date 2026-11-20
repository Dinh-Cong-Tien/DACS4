using System.Drawing;
using System.Drawing.Imaging;
using LabAgent.Remote;
using Xunit;

namespace LabAgent.Tests;

/// <summary>
/// "Screen unavailable" placeholder + keep-awake (docs/04 §5 / §5.1). Synthetic bitmaps only — never captures the
/// screen, never changes the real power state (the native call is faked).
/// </summary>
public class ScreenAvailabilityTests
{
    // ------------------------------------------------------------------ black detection

    private static Bitmap Solid(int w, int h, Color c)
    {
        var bmp = new Bitmap(w, h, PixelFormat.Format24bppRgb);
        using Graphics g = Graphics.FromImage(bmp);
        g.Clear(c);
        return bmp;
    }

    [Fact]
    public void PureBlack_IsUnavailable()
    {
        using Bitmap bmp = Solid(1280, 720, Color.Black);
        Assert.True(ScreenAvailability.IsEffectivelyBlack(FrameChangeDetector.SampleLuma(bmp)));
    }

    [Fact]
    public void NearBlackNoise_WithinThreshold_IsUnavailable()
    {
        using Bitmap bmp = Solid(1280, 720, Color.FromArgb(3, 3, 3));
        Assert.True(ScreenAvailability.IsEffectivelyBlack(FrameChangeDetector.SampleLuma(bmp)));
    }

    [Fact]
    public void DarkDesktopWithTaskbar_IsAvailable()
    {
        using Bitmap bmp = Solid(1280, 720, Color.FromArgb(2, 2, 2)); // near-black wallpaper
        using (Graphics g = Graphics.FromImage(bmp))
        using (var taskbar = new SolidBrush(Color.FromArgb(32, 32, 32)))
        {
            g.FillRectangle(taskbar, 0, 720 - 48, 1280, 48);
        }

        Assert.False(ScreenAvailability.IsEffectivelyBlack(FrameChangeDetector.SampleLuma(bmp)));
    }

    [Fact]
    public void DarkButNotBlackDesktop_IsAvailable()
    {
        using Bitmap bmp = Solid(1280, 720, Color.FromArgb(12, 14, 20));
        Assert.False(ScreenAvailability.IsEffectivelyBlack(FrameChangeDetector.SampleLuma(bmp)));
    }

    [Fact]
    public void RandomNoise_IsAvailable()
    {
        var rng = new Random(42);
        byte[] luma = new byte[FrameChangeDetector.GridW * FrameChangeDetector.GridH];
        rng.NextBytes(luma);
        Assert.False(ScreenAvailability.IsEffectivelyBlack(luma));
    }

    [Fact]
    public void SingleBrightSample_IsAvailable()
    {
        byte[] luma = new byte[FrameChangeDetector.GridW * FrameChangeDetector.GridH];
        luma[^1] = ScreenAvailability.BlackLumaMax + 1;
        Assert.False(ScreenAvailability.IsEffectivelyBlack(luma));
        Assert.False(ScreenAvailability.IsEffectivelyBlack(ReadOnlySpan<byte>.Empty));
    }

    // ------------------------------------------------------------------ classification

    [Theory]
    [InlineData(false, false, InputDesktopKind.Default, ScreenState.Available)]
    [InlineData(false, true, InputDesktopKind.Default, ScreenState.Dark)]
    [InlineData(true, false, InputDesktopKind.Default, ScreenState.SecureDesktop)]
    [InlineData(false, false, InputDesktopKind.Secure, ScreenState.SecureDesktop)]
    [InlineData(false, true, InputDesktopKind.Inaccessible, ScreenState.SecureDesktop)]
    [InlineData(false, false, InputDesktopKind.Inaccessible, ScreenState.Available)]
    [InlineData(false, true, InputDesktopKind.Unknown, ScreenState.Dark)]
    [InlineData(false, false, InputDesktopKind.Unknown, ScreenState.Available)]
    public void Classify_Rules(bool failed, bool black, InputDesktopKind desktop, ScreenState expected)
        => Assert.Equal(expected, ScreenAvailability.Classify(failed, black, desktop));

    [Theory]
    [InlineData("Default", InputDesktopKind.Default)]
    [InlineData("default", InputDesktopKind.Default)]
    [InlineData("Winlogon", InputDesktopKind.Secure)]
    [InlineData("Screen-saver", InputDesktopKind.Secure)]
    [InlineData("", InputDesktopKind.Unknown)]
    [InlineData(null, InputDesktopKind.Unknown)]
    public void DesktopName_Kind(string? name, InputDesktopKind expected)
        => Assert.Equal(expected, ScreenAvailability.KindFromName(name));

    // ------------------------------------------------------------------ debounce + pacing

    [Fact]
    public void SingleTransientBlackFrame_DoesNotShowPlaceholder()
    {
        var t = new ScreenAvailabilityTracker();
        Assert.Equal(FrameAction.SendCapture, t.Observe(ScreenState.Available, 0));
        Assert.Equal(FrameAction.Skip, t.Observe(ScreenState.Dark, 66));
        Assert.Equal(FrameAction.SendCapture, t.Observe(ScreenState.Available, 132));
        Assert.Equal(ScreenState.Available, t.Shown);
        Assert.False(t.TakeRecovered()); // placeholder was never shown
    }

    [Fact]
    public void Debounce_NeedsTwoCapturesAndConfirmTime()
    {
        var t = new ScreenAvailabilityTracker(confirmMs: 1000);
        Assert.Equal(FrameAction.Skip, t.Observe(ScreenState.Dark, 0));
        Assert.Equal(FrameAction.Skip, t.Observe(ScreenState.Dark, 250));   // 2 captures but < 1 s
        Assert.Equal(FrameAction.Skip, t.Observe(ScreenState.Dark, 750));
        Assert.Equal(FrameAction.SendPlaceholder, t.Observe(ScreenState.Dark, 1000));
        Assert.Equal(ScreenState.Dark, t.Shown);
    }

    [Fact]
    public void Debounce_ThumbnailCadence_TwoTicksSuffice()
    {
        var t = new ScreenAvailabilityTracker();
        Assert.Equal(FrameAction.Skip, t.Observe(ScreenState.SecureDesktop, 0));
        Assert.Equal(FrameAction.SendPlaceholder, t.Observe(ScreenState.SecureDesktop, 2000));
    }

    [Fact]
    public void Placeholder_AtMostOncePerSecond_AndRetriedWhenDropped()
    {
        var t = new ScreenAvailabilityTracker(confirmMs: 0);
        t.Observe(ScreenState.Dark, 0);
        Assert.Equal(FrameAction.SendPlaceholder, t.Observe(ScreenState.Dark, 10));
        // send dropped (not marked) → retried next tick
        Assert.Equal(FrameAction.SendPlaceholder, t.Observe(ScreenState.Dark, 260));
        t.MarkPlaceholderSent(260);
        Assert.Equal(FrameAction.Skip, t.Observe(ScreenState.Dark, 510));
        Assert.Equal(FrameAction.Skip, t.Observe(ScreenState.Dark, 1259));
        Assert.Equal(FrameAction.SendPlaceholder, t.Observe(ScreenState.Dark, 1260));
    }

    [Fact]
    public void ReasonChange_SendsNewPlaceholderImmediately()
    {
        var t = new ScreenAvailabilityTracker(confirmMs: 0);
        t.Observe(ScreenState.Dark, 0);
        Assert.Equal(FrameAction.SendPlaceholder, t.Observe(ScreenState.Dark, 10));
        t.MarkPlaceholderSent(10);
        Assert.Equal(FrameAction.SendPlaceholder, t.Observe(ScreenState.SecureDesktop, 100));
        Assert.Equal(ScreenState.SecureDesktop, t.Shown);
    }

    [Fact]
    public void Recovery_IsImmediate_AndSignalsKeyframeOnce()
    {
        var t = new ScreenAvailabilityTracker(confirmMs: 0);
        t.Observe(ScreenState.Dark, 0);
        t.Observe(ScreenState.Dark, 10);
        t.MarkPlaceholderSent(10);
        Assert.Equal(FrameAction.SendCapture, t.Observe(ScreenState.Available, 20));
        Assert.Equal(ScreenState.Available, t.Shown);
        Assert.True(t.TakeRecovered());
        Assert.False(t.TakeRecovered());
        // bad again → debounce restarts
        Assert.Equal(FrameAction.Skip, t.Observe(ScreenState.Dark, 30));
    }

    [Fact]
    public void ForceKeyframe_MakesNextFrameSend()
    {
        var d = new FrameChangeDetector();
        byte[] luma = new byte[FrameChangeDetector.GridW * FrameChangeDetector.GridH];
        Assert.True(d.ShouldSend(luma, 0));
        d.MarkSent(luma, 0);
        Assert.False(d.ShouldSend(luma, 100));
        d.ForceKeyframe();
        Assert.True(d.ShouldSend(luma, 200));
    }

    // ------------------------------------------------------------------ placeholder rendering

    private static ImageCodecInfo Jpeg => ImageCodecInfo.GetImageEncoders().First(c => c.FormatID == ImageFormat.Jpeg.Guid);

    private static byte[] EncodeJpeg(Bitmap bmp, int quality)
    {
        using var ms = new MemoryStream();
        using var p = new EncoderParameters(1);
        using var q = new EncoderParameter(Encoder.Quality, (long)quality);
        p.Param[0] = q;
        bmp.Save(ms, Jpeg, p);
        return ms.ToArray();
    }

    [Theory]
    [InlineData(ScreenState.SecureDesktop)]
    [InlineData(ScreenState.Dark)]
    public void Placeholder_RemoteSize_IsValidJpeg_NotBlack_UnderHighWater(ScreenState state)
    {
        using var bmp = new Bitmap(ScreenCapturer.Width, ScreenCapturer.Height, PixelFormat.Format24bppRgb);
        PlaceholderRenderer.Render(bmp, state, new DateTime(2026, 11, 12, 9, 30, 15));

        // Never mistaken for a black screen itself, and has visible text (not a flat fill)
        byte[] luma = FrameChangeDetector.SampleLuma(bmp);
        Assert.False(ScreenAvailability.IsEffectivelyBlack(luma));
        Assert.True(luma.Max() - luma.Min() > 60);

        byte[] jpeg = EncodeJpeg(bmp, ScreenCapturer.MaxQuality);
        Assert.Equal(0xFF, jpeg[0]);
        Assert.Equal(0xD8, jpeg[1]);
        Assert.True(jpeg.Length <= ScreenCapturer.HighWaterBytes, $"{jpeg.Length} B");
        using var decoded = Image.FromStream(new MemoryStream(jpeg));
        Assert.Equal(ScreenCapturer.Width, decoded.Width);
        Assert.Equal(ScreenCapturer.Height, decoded.Height);
    }

    [Theory]
    [InlineData(160)]
    [InlineData(320)]
    [InlineData(480)]
    public void Placeholder_ThumbnailSizes_FitIn64KB(int width)
    {
        Size size = ThumbnailCapturer.ScaledSize(new Size(1920, 1080), width);
        using var bmp = new Bitmap(size.Width, size.Height, PixelFormat.Format24bppRgb);
        PlaceholderRenderer.Render(bmp, ScreenState.Dark, DateTime.Now);

        byte[]? last = null;
        int quality = ThumbnailCapturer.EncodeWithinLimit(q => (last = EncodeJpeg(bmp, q)).Length);
        Assert.Equal(ThumbnailCapturer.QualityLadder[0], quality); // fits at the first (best) quality
        Assert.True(last!.Length <= ThumbnailCapturer.MaxFrameBytes);
        using var decoded = Image.FromStream(new MemoryStream(last));
        Assert.Equal(size, decoded.Size);
    }

    [Fact]
    public void Placeholder_Messages_MatchReasons()
    {
        Assert.Contains("màn hình bảo mật", PlaceholderRenderer.MessageFor(ScreenState.SecureDesktop));
        Assert.Contains("đang tắt", PlaceholderRenderer.MessageFor(ScreenState.Dark));
    }

    // ------------------------------------------------------------------ keep-awake

    [Theory]
    [InlineData(true, false, true, true)]
    [InlineData(false, true, true, true)]
    [InlineData(true, true, true, true)]
    [InlineData(false, false, true, false)]
    [InlineData(true, true, false, false)]
    public void KeepAwake_Rule(bool remote, bool thumbs, bool connected, bool expected)
        => Assert.Equal(expected, KeepAwake.ShouldKeepAwake(remote, thumbs, connected));

    [Fact]
    public void KeepAwake_CallsNativeOnlyOnChange_WithRightFlags()
    {
        var calls = new List<uint>();
        var k = new KeepAwake(f => { calls.Add(f); return KeepAwake.EsContinuous; });

        Assert.False(k.Apply(false)); // initial state already released → no call
        Assert.True(k.Apply(true));
        Assert.False(k.Apply(true));  // idempotent
        Assert.True(k.IsAwake);
        Assert.True(k.Release());
        Assert.False(k.Release());
        Assert.False(k.IsAwake);

        Assert.Equal(new[] { 0x80000003u, 0x80000000u }, calls);
    }

    [Fact]
    public void KeepAwake_NativeFailure_KeepsStateAndRetries()
    {
        int n = 0;
        var k = new KeepAwake(_ => ++n == 1 ? 0u : KeepAwake.EsContinuous);
        Assert.False(k.Apply(true)); // returned 0 → failure
        Assert.False(k.IsAwake);
        Assert.True(k.Apply(true));  // retried
        Assert.True(k.IsAwake);

        var throwing = new KeepAwake(_ => throw new InvalidOperationException("boom"));
        Assert.False(throwing.Apply(true));
        Assert.False(throwing.IsAwake);
    }
}
