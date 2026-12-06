using System.Drawing.Drawing2D;
using System.Drawing.Text;
using System.Globalization;

namespace LabAgent.Remote;

/// <summary>
/// Draws the "screen unavailable" placeholder (docs/04 §5) onto the capture loop's own output bitmap, so it has exactly
/// the size of a normal frame / thumbnail and goes through the same JPEG path. Dark slate background, centered
/// Vietnamese message, small timestamp line. Sizes scale with the bitmap height (fonts in pixels → DPI independent).
/// </summary>
public static class PlaceholderRenderer
{
    public const string SecureDesktopMessage = "Máy trạm đang ở màn hình bảo mật của Windows (khóa máy / UAC / Ctrl+Alt+Del)";
    public const string DarkMessage = "Màn hình máy trạm đang tắt, ở chế độ ngủ, hoặc nội dung được bảo vệ (không cho phép chụp)";

    private static readonly Color Background = Color.FromArgb(30, 41, 59);   // slate-800
    private static readonly Color Accent = Color.FromArgb(251, 191, 36);     // amber-400
    private static readonly Color Foreground = Color.FromArgb(241, 245, 249); // slate-100
    private static readonly Color Muted = Color.FromArgb(148, 163, 184);     // slate-400

    /// <summary>v1.8.9: cửa sổ bài thi chặn chụp màn hình (ExamCaptureShield) → ảnh đen là do bảo vệ đề, không phải máy tắt.</summary>
    public const string ExamMessage = "Đang làm bài kiểm tra – màn hình bài thi được bảo vệ, không cho chụp / chia sẻ";

    public static string MessageFor(ScreenState state) => state == ScreenState.SecureDesktop ? SecureDesktopMessage : ExamCaptureShield.Active ? ExamMessage : DarkMessage;

    /// <summary>Renders the placeholder for <paramref name="state"/> over the whole <paramref name="target"/>.</summary>
    public static void Render(Bitmap target, ScreenState state, DateTime now)
    {
        ArgumentNullException.ThrowIfNull(target);
        int w = target.Width;
        int h = target.Height;

        using Graphics g = Graphics.FromImage(target);
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;
        g.Clear(Background);

        float unit = Math.Max(1f, h / 720f); // 1 at 1280×720
        float mainPx = Math.Max(7f, 34f * unit);
        float smallPx = Math.Max(6f, 22f * unit);

        // Accent bar above the text
        float barW = w * 0.12f;
        float barH = Math.Max(2f, 6f * unit);
        float textW = w * 0.82f;

        using var mainFont = new Font("Segoe UI", mainPx, FontStyle.Bold, GraphicsUnit.Pixel);
        using var smallFont = new Font("Segoe UI", smallPx, FontStyle.Regular, GraphicsUnit.Pixel);
        using var centered = new StringFormat { Alignment = StringAlignment.Center, LineAlignment = StringAlignment.Near, Trimming = StringTrimming.EllipsisWord };

        string message = MessageFor(state);
        string stamp = "Cập nhật lúc " + now.ToString("HH:mm:ss", CultureInfo.InvariantCulture);

        SizeF mainSize = g.MeasureString(message, mainFont, (int)textW, centered);
        SizeF stampSize = g.MeasureString(stamp, smallFont, (int)textW, centered);
        float gap = Math.Max(2f, 18f * unit);
        float blockH = barH + gap + mainSize.Height + gap + stampSize.Height;
        float top = Math.Max(0f, (h - blockH) / 2f);

        using (var accent = new SolidBrush(Accent))
        {
            g.FillRectangle(accent, (w - barW) / 2f, top, barW, barH);
        }

        float y = top + barH + gap;
        using (var fg = new SolidBrush(Foreground))
        {
            g.DrawString(message, mainFont, fg, new RectangleF((w - textW) / 2f, y, textW, mainSize.Height + 1), centered);
        }

        y += mainSize.Height + gap;
        using (var muted = new SolidBrush(Muted))
        {
            g.DrawString(stamp, smallFont, muted, new RectangleF((w - textW) / 2f, y, textW, stampSize.Height + 1), centered);
        }
    }
}
