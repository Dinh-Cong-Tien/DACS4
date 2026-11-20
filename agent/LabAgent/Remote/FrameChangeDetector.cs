using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

namespace LabAgent.Remote;

/// <summary>
/// Skips remote-desktop frames whose content did not change (docs/04 §5).
///
/// <para><b>Algorithm.</b> Sample the 1280×720 frame on a 160×90 grid (every 8th pixel), convert each sample to
/// integer luma <c>Y = (77R + 150G + 29B) &gt;&gt; 8</c>, and compare with the last SENT frame. The frame counts as
/// changed when at least <see cref="MinChangedPixels"/> samples differ by more than <see cref="PixelDelta"/>
/// (tolerates JPEG/ClearType noise; a moving mouse cursor still changes several samples). Unchanged frames skip the
/// costly JPEG encode and the TCP send. A keyframe is still sent every <see cref="KeyframeMs"/> so the Admin modal's
/// 5-second "no frame" stall overlay never fires on a static screen. O(160·90) per tick.</para>
/// </summary>
public sealed class FrameChangeDetector
{
    public const int GridW = 160;
    public const int GridH = 90;
    public const int PixelDelta = 6;
    public const int MinChangedPixels = 2;
    public const int KeyframeMs = 1000;

    private readonly int _keyframeMs;
    private byte[]? _prev;
    private long _lastSentMs = long.MinValue / 2;

    /// <param name="keyframeMs">Maximum time between two sent frames (remote: 1 s; thumbnails: 10 s).</param>
    public FrameChangeDetector(int keyframeMs = KeyframeMs)
    {
        ArgumentOutOfRangeException.ThrowIfNegativeOrZero(keyframeMs);
        _keyframeMs = keyframeMs;
    }

    public int Skipped { get; private set; }

    /// <summary>Pure decision (unit-tested).</summary>
    public bool ShouldSend(byte[] luma, long nowMs)
    {
        if (_prev == null || _prev.Length != luma.Length || nowMs - _lastSentMs >= _keyframeMs)
        {
            return true;
        }
        int changed = 0;
        for (int i = 0; i < luma.Length; i++)
        {
            int d = luma[i] - _prev[i];
            if ((d > PixelDelta || d < -PixelDelta) && ++changed >= MinChangedPixels)
            {
                return true;
            }
        }
        Skipped++;
        return false;
    }

    public void MarkSent(byte[] luma, long nowMs)
    {
        _prev = luma;
        _lastSentMs = nowMs;
    }

    public void ResetCounters() => Skipped = 0;

    /// <summary>The next <see cref="ShouldSend"/> returns true (e.g. real frames resume after the "unavailable" placeholder).</summary>
    public void ForceKeyframe()
    {
        _prev = null;
        _lastSentMs = long.MinValue / 2;
    }

    /// <summary>Samples a 24bpp bitmap on the 160×90 grid into luma bytes.</summary>
    public static byte[] SampleLuma(Bitmap bmp)
    {
        var luma = new byte[GridW * GridH];
        BitmapData data = bmp.LockBits(new Rectangle(0, 0, bmp.Width, bmp.Height), ImageLockMode.ReadOnly, PixelFormat.Format24bppRgb);
        try
        {
            int stride = data.Stride;
            byte[] row = new byte[Math.Abs(stride)];
            int stepX = Math.Max(1, bmp.Width / GridW);
            int stepY = Math.Max(1, bmp.Height / GridH);
            for (int gy = 0; gy < GridH; gy++)
            {
                int y = Math.Min(bmp.Height - 1, gy * stepY + stepY / 2);
                Marshal.Copy(data.Scan0 + y * stride, row, 0, row.Length);
                for (int gx = 0; gx < GridW; gx++)
                {
                    int x = Math.Min(bmp.Width - 1, gx * stepX + stepX / 2) * 3; // BGR
                    luma[gy * GridW + gx] = (byte)((29 * row[x] + 150 * row[x + 1] + 77 * row[x + 2]) >> 8);
                }
            }
        }
        finally
        {
            bmp.UnlockBits(data);
        }
        return luma;
    }
}
