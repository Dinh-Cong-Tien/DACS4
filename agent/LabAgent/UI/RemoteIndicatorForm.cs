using System.ComponentModel;
using System.Drawing.Drawing2D;
using System.Runtime.InteropServices;
using LabAgent.Logging;

namespace LabAgent.UI;

/// <summary>
/// Transparency badge "Giáo viên đang xem và điều khiển màn hình" shown while a Remote Desktop session is running
/// (docs/04 §5.2). Small pill in the top-right corner of the primary screen's working area. It never takes focus and
/// never catches the mouse: <c>WS_EX_NOACTIVATE | WS_EX_TRANSPARENT | WS_EX_LAYERED | WS_EX_TOOLWINDOW | WS_EX_TOPMOST</c>,
/// <see cref="ShowWithoutActivation"/>, <c>WM_NCHITTEST → HTTRANSPARENT</c>, no child controls. It is excluded from
/// screen capture with <c>SetWindowDisplayAffinity(WDA_EXCLUDEFROMCAPTURE)</c> (Windows 10 2004+; failure is ignored).
/// Visibility is decided by <c>RemoteIndicatorState</c>; the form never touches <c>AgentState</c> or the hook.
/// </summary>
[DesignerCategory("Code")]
internal sealed class RemoteIndicatorForm : Form
{
    public static string IndicatorText => LabAgent.Remote.RemoteIndicatorState.NormalText;

    private static readonly Color CardBack = Color.FromArgb(0x11, 0x18, 0x27);
    private static readonly Color CardBorder = Color.FromArgb(0x37, 0x41, 0x51);
    private static readonly Color TextColor = Color.FromArgb(0xF9, 0xFA, 0xFB);
    private static readonly Color LiveDot = Color.FromArgb(0xEF, 0x44, 0x44);
    private static readonly Color LiveHalo = Color.FromArgb(0x7F, 0x1D, 0x1D);

    private const TextFormatFlags SingleLine =
        TextFormatFlags.NoPrefix | TextFormatFlags.SingleLine | TextFormatFlags.NoPadding | TextFormatFlags.VerticalCenter;

    private Font? _font;
    private float _fontScale;
    private Rectangle _dotRect;
    private Rectangle _textRect;
    private bool _affinityTried;
    private string _text = IndicatorText;

    public RemoteIndicatorForm()
    {
        SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer
               | ControlStyles.ResizeRedraw, true);
        SetStyle(ControlStyles.Selectable, false);
        AutoScaleMode = AutoScaleMode.None; // laid out by hand from DeviceDpi
        FormBorderStyle = FormBorderStyle.None;
        ShowInTaskbar = false;
        ShowIcon = false;
        ControlBox = false;
        StartPosition = FormStartPosition.Manual;
        BackColor = CardBack;
        Opacity = 0.92; // layered window: required for WS_EX_TRANSPARENT click-through on a top-level window
        Text = IndicatorText;
    }

    protected override bool ShowWithoutActivation => true;

    protected override CreateParams CreateParams
    {
        get
        {
            const int WS_EX_TOPMOST = 0x00000008;
            const int WS_EX_TRANSPARENT = 0x00000020;
            const int WS_EX_TOOLWINDOW = 0x00000080;
            const int WS_EX_LAYERED = 0x00080000;
            const int WS_EX_NOACTIVATE = 0x08000000;
            CreateParams cp = base.CreateParams;
            cp.ExStyle |= WS_EX_TOPMOST | WS_EX_TRANSPARENT | WS_EX_TOOLWINDOW | WS_EX_LAYERED | WS_EX_NOACTIVATE;
            return cp;
        }
    }

    /// <summary>
    /// UI thread. Changes the badge text (normal remote vs. Student Showcase, v1.6) and re-measures it when shown.
    /// </summary>
    public void SetText(string text)
    {
        if (string.IsNullOrEmpty(text) || text == _text)
        {
            return;
        }

        _text = text;
        Text = text;
        if (IsHandleCreated)
        {
            Relayout();
            Invalidate();
        }
    }

    /// <summary>UI thread. Shows the badge without activating it and puts it on top (no-op layout when already shown).</summary>
    public void ShowBadge()
    {
        if (!IsHandleCreated)
        {
            Location = Screen.PrimaryScreen?.WorkingArea.Location ?? Point.Empty; // creates on the primary display's DPI
            CreateHandle();
        }

        Relayout();
        if (!Visible)
        {
            Show(); // SW_SHOWNOACTIVATE (ShowWithoutActivation)
        }

        _ = SetWindowPos(Handle, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_NOOWNERZORDER);
        Invalidate();
    }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);

        int round = DWMWCP_ROUND;
        if (DwmSetWindowAttribute(Handle, DWMWA_WINDOW_CORNER_PREFERENCE, ref round, sizeof(int)) == 0)
        {
            int colorRef = CardBorder.R | (CardBorder.G << 8) | (CardBorder.B << 16);
            _ = DwmSetWindowAttribute(Handle, DWMWA_BORDER_COLOR, ref colorRef, sizeof(int));
        }

        if (!_affinityTried)
        {
            _affinityTried = true;
            try
            {
                if (!SetWindowDisplayAffinity(Handle, WDA_EXCLUDEFROMCAPTURE))
                {
                    Log.Info($"Remote badge: WDA_EXCLUDEFROMCAPTURE unavailable (error {Marshal.GetLastWin32Error()}); badge may appear in remote frames");
                }
            }
            catch (Exception ex) when (ex is EntryPointNotFoundException or DllNotFoundException)
            {
                Log.Info("Remote badge: SetWindowDisplayAffinity unavailable; badge may appear in remote frames");
            }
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
        const int WM_NCHITTEST = 0x0084;
        const int MA_NOACTIVATE = 3;
        const int HTTRANSPARENT = -1;
        if (m.Msg == WM_MOUSEACTIVATE)
        {
            m.Result = MA_NOACTIVATE;
            return;
        }

        if (m.Msg == WM_NCHITTEST)
        {
            m.Result = HTTRANSPARENT; // click-through
            return;
        }

        base.WndProc(ref m);
    }

    private void Relayout()
    {
        float s = DeviceDpi / 96f;
        int P(float logical) => (int)Math.Round(logical * s);
        if (_font == null || Math.Abs(_fontScale - s) > 0.001f)
        {
            _font?.Dispose();
            _fontScale = s;
            _font = new Font("Segoe UI Semibold", 13f * s, GraphicsUnit.Pixel);
        }

        Rectangle work = Screen.PrimaryScreen?.WorkingArea ?? new Rectangle(0, 0, 1280, 720);
        Size text = TextRenderer.MeasureText(_text, _font, Size.Empty, SingleLine);
        int padX = P(14);
        int height = Math.Max(P(34), text.Height + P(14));
        int dot = P(10);
        _dotRect = new Rectangle(padX, (height - dot) / 2, dot, dot);
        _textRect = new Rectangle(_dotRect.Right + P(10), 0, text.Width + P(2), height);
        int width = Math.Min(_textRect.Right + padX, work.Width - P(24));
        int margin = P(12);
        Bounds = new Rectangle(work.Right - margin - width, work.Top + margin, width, height);
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        Graphics g = e.Graphics;
        g.Clear(CardBack);
        if (_font == null)
        {
            return;
        }

        float s = DeviceDpi / 96f;
        g.SmoothingMode = SmoothingMode.AntiAlias;
        using (var halo = new SolidBrush(LiveHalo))
        using (var dot = new SolidBrush(LiveDot))
        {
            float grow = 3f * s;
            g.FillEllipse(halo, _dotRect.X - grow, _dotRect.Y - grow, _dotRect.Width + 2 * grow, _dotRect.Height + 2 * grow);
            g.FillEllipse(dot, _dotRect);
        }

        g.SmoothingMode = SmoothingMode.None;
        TextRenderer.DrawText(g, _text, _font, _textRect, TextColor, SingleLine | TextFormatFlags.EndEllipsis);
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            _font?.Dispose();
            _font = null;
        }

        base.Dispose(disposing);
    }

    // ---- Win32 ----

    private static readonly IntPtr HWND_TOPMOST = new(-1);
    private const uint SWP_NOSIZE = 0x0001;
    private const uint SWP_NOMOVE = 0x0002;
    private const uint SWP_NOACTIVATE = 0x0010;
    private const uint SWP_NOOWNERZORDER = 0x0200;
    private const uint WDA_EXCLUDEFROMCAPTURE = 0x00000011;
    private const int DWMWA_WINDOW_CORNER_PREFERENCE = 33;
    private const int DWMWA_BORDER_COLOR = 34;
    private const int DWMWCP_ROUND = 2;

    [DllImport("user32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int x, int y, int cx, int cy, uint uFlags);

    [DllImport("user32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool SetWindowDisplayAffinity(IntPtr hWnd, uint dwAffinity);

    [DllImport("dwmapi.dll")]
    private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attribute, ref int value, int size);
}
