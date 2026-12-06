using System.ComponentModel;
using System.Diagnostics;
using System.Drawing.Drawing2D;
using System.Globalization;
using System.Runtime.InteropServices;
using LabAgent.Net;

namespace LabAgent.UI;

/// <summary>
/// Teacher message toast for <c>0x0034 SHOW_MESSAGE</c> (docs/01 §3, docs/04 §3b). Bottom-right of the primary
/// screen's working area, always on top (also above the exam Kiosk and the lock screens), and it never takes
/// keyboard focus: <c>WS_EX_NOACTIVATE</c>, <see cref="ShowWithoutActivation"/>, <c>MA_NOACTIVATE</c> on clicks and
/// no child controls at all (a focusable control would activate the window and make the Kiosk report FOCUS_LOST).
/// Everything is painted by hand at the window's own DPI. Single instance: <see cref="ShowMessage"/> on a visible
/// popup replaces the content and restarts the countdown. It never touches <c>AgentState</c> or the keyboard hook.
/// </summary>
[DesignerCategory("Code")]
internal sealed class MessagePopupForm : Form
{
    private const int TickMs = 50;
    private const int ZOrderRefreshMs = 500;

    // ---- Palette (dark card) ----
    private static readonly Color CardBack = Color.FromArgb(0x11, 0x18, 0x27);
    private static readonly Color CardBorder = Color.FromArgb(0x37, 0x41, 0x51);
    private static readonly Color HoverBack = Color.FromArgb(0x1F, 0x29, 0x37);
    private static readonly Color TitleColor = Color.FromArgb(0xF9, 0xFA, 0xFB);
    private static readonly Color BodyColor = Color.FromArgb(0xE5, 0xE7, 0xEB);
    private static readonly Color MutedColor = Color.FromArgb(0x9C, 0xA3, 0xAF);
    // v1.7: one palette per level – INFO blue, WARNING amber, URGENT / power countdown red.
    private sealed record Palette(Color Accent, Color Button, Color ButtonHover, Color IconBack, Color IconFore);

    private static readonly Palette InfoPalette = new(Color.FromArgb(0x3B, 0x82, 0xF6), Color.FromArgb(0x25, 0x63, 0xEB),
        Color.FromArgb(0x1D, 0x4E, 0xD8), Color.FromArgb(0x1E, 0x3A, 0x8A), Color.FromArgb(0xBF, 0xDB, 0xFE));
    private static readonly Palette WarningPalette = new(Color.FromArgb(0xF5, 0x9E, 0x0B), Color.FromArgb(0xD9, 0x77, 0x06),
        Color.FromArgb(0xB4, 0x53, 0x09), Color.FromArgb(0x78, 0x35, 0x0F), Color.FromArgb(0xFD, 0xE6, 0x8A));
    private static readonly Palette UrgentPalette = new(Color.FromArgb(0xEF, 0x44, 0x44), Color.FromArgb(0xDC, 0x26, 0x26),
        Color.FromArgb(0xB9, 0x1C, 0x1C), Color.FromArgb(0x7F, 0x1D, 0x1D), Color.FromArgb(0xFE, 0xCA, 0xCA));

    private Palette Colors => _message.IsPower || _message.Level == MessageLevel.Urgent ? UrgentPalette
        : _message.Level == MessageLevel.Warning ? WarningPalette : InfoPalette;
    private static readonly Color ProgressTrack = Color.FromArgb(0x1F, 0x29, 0x37);

    private const TextFormatFlags SingleLine =
        TextFormatFlags.NoPrefix | TextFormatFlags.SingleLine | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPadding;
    private const TextFormatFlags Wrapping =
        TextFormatFlags.NoPrefix | TextFormatFlags.WordBreak | TextFormatFlags.TextBoxControl | TextFormatFlags.NoPadding;

    private readonly System.Windows.Forms.Timer _timer = new() { Interval = TickMs };
    private readonly Stopwatch _clock = new();
    private readonly Action<string>? _onAck;
    private readonly Action<string?>? _onReply;
    private readonly Func<bool>? _canReply;
    private bool _showReply;

    private TeacherMessage _message = new("", TeacherMessage.DefaultFrom, TeacherMessage.DefaultDurationSeconds);
    private string _receivedAt = "";
    private long _lastZOrderMs;
    private int _shownSeconds = -1;
    private bool _dwmRounded;

    // Fonts are created in pixels for the current DPI (rebuilt on DpiChanged).
    private float _fontScale;
    private Font? _titleFont;
    private Font? _metaFont;
    private Font? _bodyFont;
    private Font? _buttonFont;

    // Layout (device pixels).
    private int _accentWidth;
    private Rectangle _iconRect;
    private Rectangle _titleRect;
    private Rectangle _metaRect;
    private Rectangle _closeRect;
    private Rectangle _bodyRect;
    private Rectangle _countdownRect;
    private Rectangle _buttonRect;
    private Rectangle _replyRect;
    private Rectangle _progressRect;

    private Hover _hover;

    private enum Hover
    {
        None,
        CloseGlyph,
        CloseButton,
        ReplyButton,
    }

    /// <summary>v1.11 label of the extra button that opens the chat window (docs/04 §16).</summary>
    public const string ReplyText = "Trả lời";

    /// <param name="onAck">v1.7: called (UI thread) with the messageId when the student presses "Đã hiểu".</param>
    /// <param name="onReply">
    /// v1.11: shows a "Trả lời" button on teacher messages; called (UI thread) with the messageId (may be null). The
    /// popup stays open ("Đã hiểu" / ✕ / auto-close work exactly as before).
    /// </param>
    /// <param name="canReply">v1.11: whether "Trả lời" is offered right now (connected, not in a Kiosk exam).</param>
    public MessagePopupForm(Action<string>? onAck = null, Action<string?>? onReply = null, Func<bool>? canReply = null)
    {
        _onAck = onAck;
        _onReply = onReply;
        _canReply = canReply;
        SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer
               | ControlStyles.ResizeRedraw, true);
        SetStyle(ControlStyles.Selectable, false); // a click must never give this window focus
        AutoScaleMode = AutoScaleMode.None;        // laid out by hand from DeviceDpi
        FormBorderStyle = FormBorderStyle.None;
        ShowInTaskbar = false;
        ShowIcon = false;
        ControlBox = false;
        StartPosition = FormStartPosition.Manual;
        BackColor = CardBack;
        Text = $"Thông báo từ {Core.AgentTerms.Current.Manager}";
        _timer.Tick += (_, _) => OnTick();
    }

    protected override bool ShowWithoutActivation => true;

    protected override CreateParams CreateParams
    {
        get
        {
            const int WS_EX_TOPMOST = 0x00000008;
            const int WS_EX_TOOLWINDOW = 0x00000080;
            const int WS_EX_NOACTIVATE = 0x08000000;
            const int CS_DROPSHADOW = 0x00020000;
            CreateParams cp = base.CreateParams;
            cp.ExStyle |= WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE;
            cp.ClassStyle |= CS_DROPSHADOW;
            return cp;
        }
    }

    /// <summary>UI thread. Shows <paramref name="message"/>, or replaces the visible one and restarts the countdown.</summary>
    public void ShowMessage(TeacherMessage message)
    {
        _message = message;
        _receivedAt = DateTime.Now.ToString("HH:mm", CultureInfo.InvariantCulture);
        _shownSeconds = -1;
        _hover = Hover.None;

        if (!IsHandleCreated)
        {
            Location = Screen.PrimaryScreen?.WorkingArea.Location ?? Point.Empty; // creates on the primary display's DPI
            CreateHandle();
        }

        Relayout();
        _clock.Restart();
        _timer.Start();

        if (!Visible)
        {
            Show(); // SW_SHOWNOACTIVATE (ShowWithoutActivation)
        }

        BringToTopNoActivate();
        Invalidate();
    }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);

        // Windows 11: native rounded corners + a border in the card colour. Windows 10 rejects the attribute,
        // then the card keeps square corners and paints its own 1px border.
        int round = DWMWCP_ROUND;
        _dwmRounded = DwmSetWindowAttribute(Handle, DWMWA_WINDOW_CORNER_PREFERENCE, ref round, sizeof(int)) == 0;
        if (_dwmRounded)
        {
            int colorRef = CardBorder.R | (CardBorder.G << 8) | (CardBorder.B << 16);
            _ = DwmSetWindowAttribute(Handle, DWMWA_BORDER_COLOR, ref colorRef, sizeof(int));
        }
    }

    protected override void OnDpiChanged(DpiChangedEventArgs e)
    {
        base.OnDpiChanged(e);
        Relayout();
        Invalidate();
    }

    protected override void WndProc(ref Message m)
    {
        const int WM_MOUSEACTIVATE = 0x0021;
        const int MA_NOACTIVATE = 3;
        if (m.Msg == WM_MOUSEACTIVATE)
        {
            m.Result = MA_NOACTIVATE; // clicking "Đóng" must not steal focus from the Kiosk / the student's app
            return;
        }

        base.WndProc(ref m);
    }

    // =====================================================================
    // Countdown
    // =====================================================================

    private void OnTick()
    {
        double total = _message.DurationSeconds * 1000.0;
        double remaining = total - _clock.Elapsed.TotalMilliseconds;
        if (remaining <= 0 && _message.AutoCloses)
        {
            _timer.Stop();
            Close();
            return;
        }

        if (ReplyAvailable() != _showReply)
        {
            Relayout(); // connection / Kiosk changed while shown: add or remove "Trả lời"
            Invalidate();
        }

        Invalidate(_progressRect);
        int seconds = (int)Math.Ceiling(remaining / 1000.0);
        if (seconds != _shownSeconds)
        {
            _shownSeconds = seconds;
            Invalidate(_countdownRect);
        }

        // Another TopMost window of the agent (Kiosk / lock screen) that is (re)activated would cover the popup.
        long now = Environment.TickCount64;
        if (now - _lastZOrderMs >= ZOrderRefreshMs)
        {
            BringToTopNoActivate();
        }
    }

    private double RemainingFraction()
    {
        if (!_message.AutoCloses)
        {
            return 1; // URGENT: full bar until acknowledged
        }

        double total = _message.DurationSeconds * 1000.0;
        return Math.Clamp((total - _clock.Elapsed.TotalMilliseconds) / total, 0, 1);
    }

    private int RemainingSeconds()
    {
        double remaining = _message.DurationSeconds * 1000.0 - _clock.Elapsed.TotalMilliseconds;
        return Math.Max(0, (int)Math.Ceiling(remaining / 1000.0));
    }

    private void BringToTopNoActivate()
    {
        _lastZOrderMs = Environment.TickCount64;
        if (IsHandleCreated)
        {
            _ = SetWindowPos(Handle, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_NOOWNERZORDER);
        }
    }

    // =====================================================================
    // Layout (device pixels from DeviceDpi; logical values are 96-DPI pixels)
    // =====================================================================

    private void EnsureFonts(float scale)
    {
        if (_titleFont != null && Math.Abs(_fontScale - scale) < 0.001f)
        {
            return;
        }

        DisposeFonts();
        _fontScale = scale;
        _titleFont = new Font("Segoe UI Semibold", 14f * scale, GraphicsUnit.Pixel);
        _metaFont = new Font("Segoe UI", 12f * scale, GraphicsUnit.Pixel);
        _bodyFont = new Font("Segoe UI", 14.5f * scale, GraphicsUnit.Pixel);
        _buttonFont = new Font("Segoe UI Semibold", 13f * scale, GraphicsUnit.Pixel);
    }

    private void Relayout()
    {
        float s = DeviceDpi / 96f;
        int P(float logical) => (int)Math.Round(logical * s);
        EnsureFonts(s);

        Rectangle work = Screen.PrimaryScreen?.WorkingArea ?? new Rectangle(0, 0, 1280, 720);
        int width = Math.Min(P(384), work.Width - P(32));
        int pad = P(16);
        _accentWidth = P(4);
        int left = _accentWidth + pad;
        int right = width - pad;

        _iconRect = new Rectangle(left, pad, P(36), P(36));
        int closeSize = P(28);
        _closeRect = new Rectangle(width - P(10) - closeSize, P(10), closeSize, closeSize);

        int textLeft = _iconRect.Right + P(12);
        int textWidth = Math.Max(P(40), _closeRect.Left - P(6) - textLeft);
        int titleHeight = TextRenderer.MeasureText("Ây", _titleFont, Size.Empty, SingleLine).Height;
        int metaHeight = TextRenderer.MeasureText("Ây", _metaFont, Size.Empty, SingleLine).Height;
        int headerTextHeight = titleHeight + P(2) + metaHeight;
        int headerTop = _iconRect.Top + Math.Max(0, (_iconRect.Height - headerTextHeight) / 2);
        _titleRect = new Rectangle(textLeft, headerTop, textWidth, titleHeight);
        _metaRect = new Rectangle(textLeft, _titleRect.Bottom + P(2), textWidth, metaHeight);
        int headerBottom = Math.Max(_iconRect.Bottom, _metaRect.Bottom);

        int bodyWidth = right - left;
        Size measured = TextRenderer.MeasureText(_message.Message, _bodyFont, new Size(bodyWidth, int.MaxValue), Wrapping);
        int maxBody = Math.Max(P(60), work.Height / 2);
        _bodyRect = new Rectangle(left, headerBottom + P(14), bodyWidth, Math.Min(measured.Height, maxBody));

        Size buttonText = TextRenderer.MeasureText(_message.ButtonText, _buttonFont, Size.Empty, SingleLine);
        int buttonWidth = Math.Max(P(84), buttonText.Width + P(32));
        int buttonHeight = P(32);
        int footerTop = _bodyRect.Bottom + P(18);
        _buttonRect = new Rectangle(right - buttonWidth, footerTop, buttonWidth, buttonHeight);
        _showReply = ReplyAvailable();
        int footerRight = _buttonRect.Left;
        if (_showReply)
        {
            Size replyText = TextRenderer.MeasureText(ReplyText, _buttonFont, Size.Empty, SingleLine);
            int replyWidth = replyText.Width + P(28);
            _replyRect = new Rectangle(_buttonRect.Left - P(8) - replyWidth, footerTop, replyWidth, buttonHeight);
            footerRight = _replyRect.Left;
        }
        else
        {
            _replyRect = Rectangle.Empty;
        }

        _countdownRect = new Rectangle(left, footerTop, Math.Max(0, footerRight - P(12) - left), buttonHeight);

        int progressHeight = Math.Max(2, P(3));
        int height = _buttonRect.Bottom + pad + progressHeight;
        _progressRect = new Rectangle(0, height - progressHeight, width, progressHeight);

        int margin = P(16);
        Bounds = new Rectangle(work.Right - margin - width, work.Bottom - margin - height, width, height);
    }

    // =====================================================================
    // Painting
    // =====================================================================

    protected override void OnPaint(PaintEventArgs e)
    {
        Graphics g = e.Graphics;
        g.Clear(CardBack);
        if (_titleFont == null || _metaFont == null || _bodyFont == null || _buttonFont == null)
        {
            return;
        }

        float s = DeviceDpi / 96f;

        Palette pal = Colors;
        using (var accent = new SolidBrush(pal.Accent))
        {
            g.FillRectangle(accent, 0, 0, _accentWidth, ClientSize.Height - _progressRect.Height);
        }

        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.PixelOffsetMode = PixelOffsetMode.HighQuality;
        DrawIcon(g, _iconRect, s, pal);
        if (!_message.RequiresAck)
        {
            DrawCloseGlyph(g, _closeRect, s);
        }

        DrawButton(g, _buttonRect, s, pal);
        if (_showReply)
        {
            DrawReplyButton(g, _replyRect, s);
        }

        g.SmoothingMode = SmoothingMode.None;
        g.PixelOffsetMode = PixelOffsetMode.Default;

        TextRenderer.DrawText(g, _message.Title, _titleFont, _titleRect, TitleColor, SingleLine);
        TextRenderer.DrawText(g, $"{_message.From}  ·  {_receivedAt}", _metaFont, _metaRect, MutedColor, SingleLine);
        TextRenderer.DrawText(g, _message.Message, _bodyFont, _bodyRect, BodyColor, Wrapping | TextFormatFlags.EndEllipsis);
        TextRenderer.DrawText(g, _message.FooterText(RemainingSeconds()), _metaFont, _countdownRect,
            _message.IsPower ? pal.IconFore : MutedColor, SingleLine | TextFormatFlags.VerticalCenter);

        // Countdown bar: shrinks from the right.
        using (var track = new SolidBrush(ProgressTrack))
        using (var fill = new SolidBrush(pal.Accent))
        {
            g.FillRectangle(track, _progressRect);
            int filled = (int)Math.Round(_progressRect.Width * RemainingFraction());
            if (filled > 0)
            {
                g.FillRectangle(fill, _progressRect.X, _progressRect.Y, filled, _progressRect.Height);
            }
        }

        if (!_dwmRounded)
        {
            using var border = new Pen(CardBorder);
            g.DrawRectangle(border, 0, 0, ClientSize.Width - 1, ClientSize.Height - 1);
        }
    }

    /// <summary>Speech bubble with three dots in a filled circle.</summary>
    private static void DrawIcon(Graphics g, Rectangle r, float s, Palette pal)
    {
        using var back = new SolidBrush(pal.IconBack);
        using var fore = new SolidBrush(pal.IconFore);
        using var dot = new SolidBrush(pal.IconBack);
        g.FillEllipse(back, r);

        float w = r.Width * 0.52f;
        float h = r.Height * 0.38f;
        var bubble = new RectangleF(r.X + (r.Width - w) / 2f, r.Y + r.Height * 0.27f, w, h);
        using (GraphicsPath path = RoundedRect(bubble, h * 0.32f))
        {
            g.FillPath(fore, path);
        }

        PointF[] tail =
        {
            new(bubble.Left + w * 0.22f, bubble.Bottom - 1f),
            new(bubble.Left + w * 0.48f, bubble.Bottom - 1f),
            new(bubble.Left + w * 0.18f, bubble.Bottom + h * 0.42f),
        };
        g.FillPolygon(fore, tail);

        float d = Math.Max(2f, 3.2f * s);
        float cy = bubble.Top + h / 2f - d / 2f;
        for (int i = -1; i <= 1; i++)
        {
            float cx = bubble.Left + w / 2f + i * d * 1.9f - d / 2f;
            g.FillEllipse(dot, cx, cy, d, d);
        }
    }

    private void DrawCloseGlyph(Graphics g, Rectangle r, float s)
    {
        if (_hover == Hover.CloseGlyph)
        {
            using var hover = new SolidBrush(HoverBack);
            using GraphicsPath path = RoundedRect(r, 6f * s);
            g.FillPath(hover, path);
        }

        using var pen = new Pen(_hover == Hover.CloseGlyph ? TitleColor : MutedColor, Math.Max(1.2f, 1.6f * s))
        {
            StartCap = LineCap.Round,
            EndCap = LineCap.Round,
        };
        float half = 5f * s;
        float cx = r.X + r.Width / 2f;
        float cy = r.Y + r.Height / 2f;
        g.DrawLine(pen, cx - half, cy - half, cx + half, cy + half);
        g.DrawLine(pen, cx - half, cy + half, cx + half, cy - half);
    }

    private void DrawButton(Graphics g, Rectangle r, float s, Palette pal)
    {
        using var back = new SolidBrush(_hover == Hover.CloseButton ? pal.ButtonHover : pal.Button);
        using (GraphicsPath path = RoundedRect(r, 6f * s))
        {
            g.FillPath(back, path);
        }

        TextRenderer.DrawText(g, _message.ButtonText, _buttonFont, r, Color.White,
            SingleLine | TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter);
    }

    /// <summary>v1.11 secondary (outlined) "Trả lời" button.</summary>
    private void DrawReplyButton(Graphics g, Rectangle r, float s)
    {
        using (GraphicsPath path = RoundedRect(new RectangleF(r.X + 0.5f, r.Y + 0.5f, r.Width - 1f, r.Height - 1f), 6f * s))
        {
            if (_hover == Hover.ReplyButton)
            {
                using var hover = new SolidBrush(HoverBack);
                g.FillPath(hover, path);
            }

            using var pen = new Pen(_hover == Hover.ReplyButton ? MutedColor : CardBorder, Math.Max(1f, s));
            g.DrawPath(pen, path);
        }

        TextRenderer.DrawText(g, ReplyText, _buttonFont, r, TitleColor,
            SingleLine | TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter);
    }

    private bool ReplyAvailable()
    {
        if (_onReply == null || _message.IsPower)
        {
            return false;
        }

        try
        {
            return _canReply?.Invoke() ?? true;
        }
        catch (Exception ex)
        {
            Logging.Log.Warn("Reply availability check failed", ex);
            return false;
        }
    }

    private static GraphicsPath RoundedRect(RectangleF r, float radius)
    {
        float d = Math.Min(radius * 2f, Math.Min(r.Width, r.Height));
        var path = new GraphicsPath();
        if (d <= 0.5f)
        {
            path.AddRectangle(r);
            return path;
        }

        path.AddArc(r.X, r.Y, d, d, 180, 90);
        path.AddArc(r.Right - d, r.Y, d, d, 270, 90);
        path.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
        path.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
        path.CloseFigure();
        return path;
    }

    // =====================================================================
    // Mouse (no focus involved)
    // =====================================================================

    protected override void OnMouseMove(MouseEventArgs e)
    {
        base.OnMouseMove(e);
        SetHover(HitTest(e.Location));
    }

    protected override void OnMouseLeave(EventArgs e)
    {
        base.OnMouseLeave(e);
        SetHover(Hover.None);
    }

    protected override void OnMouseUp(MouseEventArgs e)
    {
        base.OnMouseUp(e);
        Hover hit = e.Button == MouseButtons.Left ? HitTest(e.Location) : Hover.None;
        if (hit == Hover.None)
        {
            return;
        }

        // v1.11: "Trả lời" opens the chat window; the popup itself stays (no ACK, no close).
        if (hit == Hover.ReplyButton)
        {
            try
            {
                _onReply?.Invoke(_message.MessageId);
            }
            catch (Exception ex)
            {
                Logging.Log.Warn("Opening the chat window failed", ex);
            }

            return;
        }

        // v1.7: the button (not the ✕) acknowledges a message that carries a messageId.
        if (hit == Hover.CloseButton && _message.CanAck)
        {
            try
            {
                _onAck?.Invoke(_message.MessageId!);
            }
            catch (Exception ex)
            {
                Logging.Log.Warn("MESSAGE_ACK failed", ex);
            }
        }

        _timer.Stop();
        Close();
    }

    private Hover HitTest(Point p) =>
        _closeRect.Contains(p) && !_message.RequiresAck ? Hover.CloseGlyph
        : _buttonRect.Contains(p) ? Hover.CloseButton
        : _showReply && _replyRect.Contains(p) ? Hover.ReplyButton
        : Hover.None;

    private void SetHover(Hover hover)
    {
        if (hover == _hover)
        {
            return;
        }

        _hover = hover;
        Cursor = hover == Hover.None ? Cursors.Default : Cursors.Hand;
        Invalidate(Rectangle.Union(Rectangle.Union(_closeRect, _buttonRect), _replyRect.IsEmpty ? _buttonRect : _replyRect));
    }

    // =====================================================================

    protected override void OnFormClosed(FormClosedEventArgs e)
    {
        _timer.Stop();
        base.OnFormClosed(e);
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            _timer.Dispose();
            DisposeFonts();
        }

        base.Dispose(disposing);
    }

    private void DisposeFonts()
    {
        _titleFont?.Dispose();
        _metaFont?.Dispose();
        _bodyFont?.Dispose();
        _buttonFont?.Dispose();
        _titleFont = _metaFont = _bodyFont = _buttonFont = null;
    }

    // ---- Win32 ----

    private static readonly IntPtr HWND_TOPMOST = new(-1);
    private const uint SWP_NOSIZE = 0x0001;
    private const uint SWP_NOMOVE = 0x0002;
    private const uint SWP_NOACTIVATE = 0x0010;
    private const uint SWP_NOOWNERZORDER = 0x0200;
    private const int DWMWA_WINDOW_CORNER_PREFERENCE = 33;
    private const int DWMWA_BORDER_COLOR = 34;
    private const int DWMWCP_ROUND = 2;

    [DllImport("user32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int x, int y, int cx, int cy, uint uFlags);

    [DllImport("dwmapi.dll")]
    private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attribute, ref int value, int size);
}
