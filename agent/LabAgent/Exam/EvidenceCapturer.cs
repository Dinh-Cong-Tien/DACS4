using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using LabAgent.Logging;
using LabAgent.Monitoring;
using LabAgent.Net;

namespace LabAgent.Exam;

/// <summary>One evidence screenshot: JPEG + what was in front at that moment.</summary>
public sealed record CapturedScreen(byte[] Jpeg, string? ForegroundProcess, string? ForegroundTitle, int Screens);

/// <summary>Takes one evidence screenshot. Called on a background thread only; faked in tests (never a real capture there).</summary>
public interface IEvidenceCapture
{
    /// <summary>Null when the screen cannot be captured (secure desktop, GDI error).</summary>
    CapturedScreen? Capture();
}

/// <summary>
/// v1.15 size rules for evidence images (docs/04 §18): longest side ≤ 1600 px, JPEG quality 60 → 45 → 30 while the
/// result is &gt; 1 MB, then keep downscaling (×0.75, quality 30) down to a 320 px longest side.
/// </summary>
public static class EvidenceJpeg
{
    public const int MaxLongSide = 1600;
    public const int MinLongSide = 320;
    public const int MaxBytes = 1024 * 1024;
    public const double DownscaleStep = 0.75;
    public static readonly int[] QualityLadder = { 60, 45, 30 };

    /// <summary>Pure: scale <paramref name="size"/> so its longest side is ≤ <paramref name="maxLongSide"/> (never upscale).</summary>
    public static Size Fit(Size size, int maxLongSide)
    {
        int w = Math.Max(1, size.Width);
        int h = Math.Max(1, size.Height);
        int longSide = Math.Max(w, h);
        if (longSide <= maxLongSide)
        {
            return new Size(w, h);
        }

        double scale = (double)maxLongSide / longSide;
        return new Size(Math.Max(1, (int)Math.Round(w * scale)), Math.Max(1, (int)Math.Round(h * scale)));
    }

    /// <summary>
    /// Pure strategy: <paramref name="encode"/>(size, quality) returns the JPEG. Tries 60/45/30 at the fitted size, then
    /// quality 30 at ever smaller sizes. Returns the first result ≤ <paramref name="maxBytes"/>, or the smallest attempt
    /// when even the minimum size is too big.
    /// </summary>
    public static (byte[] Jpeg, Size Size, int Quality) EncodeWithinLimit(Size source, Func<Size, int, byte[]> encode, int maxBytes = MaxBytes)
    {
        Size size = Fit(source, MaxLongSide);
        byte[]? last = null;
        int lastQuality = QualityLadder[^1];
        foreach (int q in QualityLadder)
        {
            last = encode(size, q);
            lastQuality = q;
            if (last.Length <= maxBytes)
            {
                return (last, size, q);
            }
        }

        while (Math.Max(size.Width, size.Height) > MinLongSide)
        {
            int nextLong = Math.Max(MinLongSide, (int)(Math.Max(size.Width, size.Height) * DownscaleStep));
            size = Fit(size, nextLong);
            last = encode(size, lastQuality);
            if (last.Length <= maxBytes)
            {
                return (last, size, lastQuality);
            }
        }

        return (last!, size, lastQuality);
    }

    /// <summary>Encodes <paramref name="source"/> under the rules above (used by the real capturer and the bitmap test).</summary>
    public static (byte[] Jpeg, Size Size, int Quality) Encode(Bitmap source, int maxBytes = MaxBytes)
    {
        ImageCodecInfo codec = ImageCodecInfo.GetImageEncoders().First(c => c.FormatID == ImageFormat.Jpeg.Guid);
        Bitmap? scaled = null;
        try
        {
            return EncodeWithinLimit(source.Size, (size, quality) =>
            {
                Bitmap image = source;
                if (size != source.Size)
                {
                    if (scaled == null || scaled.Size != size)
                    {
                        scaled?.Dispose();
                        scaled = new Bitmap(size.Width, size.Height, PixelFormat.Format24bppRgb);
                        using Graphics g = Graphics.FromImage(scaled);
                        g.InterpolationMode = InterpolationMode.HighQualityBilinear;
                        g.PixelOffsetMode = PixelOffsetMode.Half;
                        g.CompositingQuality = CompositingQuality.HighSpeed;
                        g.DrawImage(source, new Rectangle(0, 0, size.Width, size.Height));
                    }

                    image = scaled;
                }

                using var ms = new MemoryStream();
                using var parameters = new EncoderParameters(1);
                using var qualityParam = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, (long)quality);
                parameters.Param[0] = qualityParam;
                image.Save(ms, codec, parameters);
                return ms.ToArray();
            }, maxBytes);
        }
        finally
        {
            scaled?.Dispose();
        }
    }
}

/// <summary>
/// Real capturer: the whole virtual screen (every monitor, <see cref="SystemInformation.VirtualScreen"/>) via GDI
/// <c>CopyFromScreen</c> – a REAL picture, never the <c>PlaceholderRenderer</c> frame; the exam window itself is black
/// there (WDA_MONITOR, <see cref="Remote.ExamCaptureShield"/>), which is intended. Plus the foreground window's process
/// (≤ 120) and title (≤ 200) and the screen count. Background thread only.
/// </summary>
internal sealed class ScreenEvidenceCapture : IEvidenceCapture
{
    private readonly IActivityPlatform _platform;

    public ScreenEvidenceCapture(IActivityPlatform? platform = null) => _platform = platform ?? new Win32ActivityPlatform();

    public CapturedScreen? Capture()
    {
        (string? process, string? title) = ReadForeground();
        int screens = 1;
        try
        {
            screens = Math.Max(1, Screen.AllScreens.Length);
        }
        catch (Exception ex) when (ex is not OutOfMemoryException)
        {
            Log.Debug("Evidence: screen count failed: " + ex.Message);
        }

        Rectangle bounds = SystemInformation.VirtualScreen;
        if (bounds.Width <= 0 || bounds.Height <= 0)
        {
            return null;
        }

        try
        {
            using var full = new Bitmap(bounds.Width, bounds.Height, PixelFormat.Format24bppRgb);
            using (Graphics g = Graphics.FromImage(full))
            {
                g.CopyFromScreen(bounds.Left, bounds.Top, 0, 0, bounds.Size, CopyPixelOperation.SourceCopy);
            }

            (byte[] jpeg, _, _) = EvidenceJpeg.Encode(full);
            return new CapturedScreen(jpeg, process, title, screens);
        }
        catch (Exception ex) when (Remote.ScreenCapturer.IsTransientCaptureError(ex))
        {
            Log.Warn("Evidence screenshot failed (secure desktop / GDI): " + ex.Message);
            return null;
        }
    }

    private (string? Process, string? Title) ReadForeground()
    {
        try
        {
            IntPtr hwnd = _platform.GetForegroundWindow();
            if (hwnd == IntPtr.Zero)
            {
                return (null, null);
            }

            uint pid = _platform.GetWindowProcessId(hwnd);
            string? name = pid == 0 ? null : _platform.GetProcessName(pid);
            return (CleanOrNull(name, ViolationEvidenceMeta.MaxProcessLength), CleanOrNull(_platform.GetWindowTitle(hwnd), ViolationEvidenceMeta.MaxTitleLength));
        }
        catch (Exception ex) when (ex is not OutOfMemoryException)
        {
            Log.Debug("Evidence: foreground window probe failed: " + ex.Message);
            return (null, null);
        }
    }

    internal static string? CleanOrNull(string? text, int max)
    {
        string s = ChatText.Clean(text, max, keepLineBreaks: false);
        return s.Length == 0 ? null : s;
    }
}
