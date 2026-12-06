using System.ComponentModel;
using System.Drawing.Drawing2D;
using System.Runtime.InteropServices;

namespace LabAgent.UI;

/// <summary>
/// v1.11 hand badge (docs/04 §16): "✋ Đang chờ hỗ trợ · thứ N" in a small amber card at the top-right of the primary
/// working area (below the remote-control badge when that one is shown). Always on top, never in Alt+Tab
/// (<c>WS_EX_TOOLWINDOW</c>) and never taking focus (<c>WS_EX_NOACTIVATE</c>, <see cref="ShowWithoutActivation"/>,
/// <c>MA_NOACTIVATE</c>, no child controls). Clicking it lowers the hand (callback). Painted by hand at the window's DPI.
/// Visibility is decided by the controller (hidden during a Kiosk exam / when disconnected).
/// </summary>
[DesignerCategory("Code")]
internal sealed class HandBadgeForm : Form
{
    private const string HintText = "Bấm để hạ tay";
    private const int ZOrderRefreshMs = 1000;

    private static readonly Color Back = Color.FromArgb(0xB4, 0x53, 0x09);
    private static readonly Color BackHover = Color.FromArgb(0x92, 0x40, 0x0E);
    private static readonly Color Fore = Color.White;
    private static readonly Color ForeSoft = Color.FromArgb(0xFD, 0xE6, 0x8A);

    private const TextFormatFlags OneLine = TextFormatFlags.NoPrefix | TextFormatFlags.SingleLine | TextFormatFlags.NoPadding
                                            | TextFormatFlags.EndEllipsis;

    private readonly Action _onClick;
    private readonly System.Windows.Forms.Timer _zorder = new() { Interval = ZOrderRefreshMs };
    private string _text = string.Empty;
    private int? _topY;
    private bool _hover;
    private float _scale;
    private Font? _mainFont, _hintFont;
    private Rectangle _mainRect, _hintRect;

    public HandBadgeForm(Action onClick)
    {
        _onClick = onClick ?? throw new ArgumentNullException(nameof(onClick));
        SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer
               | ControlStyles.ResizeRedraw, true);
        SetStyle(ControlStyles.Selectable, false);
        AutoScaleMode = AutoScaleMode.None; // laid out by hand from DeviceDpi
        FormBorderStyle = FormBorderStyle.None;
        ShowInTaskbar = false;
        ShowIcon = false;
        ControlBox = false;
        StartPosition = FormStartPosition.Manual;
        BackColor = Back;
        Cursor = Cursors.Hand;
        Text = "Đang chờ hỗ trợ";
        _zorder.Tick += (_, _) => BringToTopNoActivate();
    }

    public string BadgeText => _text;

    protected override bool ShowWithoutActivation => true;

    protected override CreateParams CreateParams
    {
        get
        {
            CreateParams cp = base.CreateParams;
            cp.ExStyle |= WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE;
            cp.ClassStyle |= CS_DROPSHADOW;
            return cp;
        }
    }

    /// <summary>
    /// UI thread. Shows (or updates) the badge without activating it. <paramref name="topY"/>: screen Y to start below
    /// (the remote-control badge's bottom), null = top of the working area. Cheap when nothing changed.
    /// </summary>
    public void ShowBadge(string text, int? topY)
    {
        bool changed = text != _text || topY != _topY || !IsHandleCreated;
        _text = text;
        _topY = topY;
        if (!IsHandleCreated)
        {
            Location = Screen.PrimaryScreen?.WorkingArea.Location ?? Point.Empty; // created on the primary display's DPI
            CreateHandle();
        }

        if (changed)
        {
            Relayout();
            Invalidate();
        }

        if (!Visible)
        {
            Show(); // SW_SHOWNOACTIVATE
            BringToTopNoActivate();
        }

        _zorder.Start();
    }

    public void HideBadge()
    {
        _zorder.Stop();
        if (Visible)
        {
            Hide();
        }
    }

    private void BringToTopNoActivate()
    {
        if (IsHandleCreated && Visible)
        {
            _ = SetWindowPos(Handle, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_NOOWNERZORDER);
        }
    }

    private void EnsureFonts(float s)
    {
        if (_mainFont != null && Math.Abs(_scale - s) < 0.001f)
        {
            return;
        }

        DisposeFonts();
        _scale = s;
        _mainFont = new Font("Segoe UI Semibold", 14f * s, GraphicsUnit.Pixel);
        _hintFont = new Font("Segoe UI", 12f * s, GraphicsUnit.Pixel);
    }

    private void Relayout()
    {
        float s = DeviceDpi / 96f;
        int P(float logical) => (int)Math.Round(logical * s);
        EnsureFonts(s);

        Rectangle work = Screen.PrimaryScreen?.WorkingArea ?? new Rectangle(0, 0, 1280, 720);
        Size main = TextRenderer.MeasureText(_text.Length == 0 ? "Ây" : _text, _mainFont, Size.Empty, OneLine);
        Size hint = TextRenderer.MeasureText(HintText, _hintFont, Size.Empty, OneLine);
        int padX = P(14);
        int padY = P(8);
        int width = Math.Min(work.Width - P(32), Math.Max(main.Width, hint.Width) + 2 * padX);
        _mainRect = new Rectangle(padX, padY, width - 2 * padX, main.Height);
        _hintRect = new Rectangle(padX, _mainRect.Bottom + P(1), width - 2 * padX, hint.Height);
        int height = _hintRect.Bottom + padY;

        int margin = P(16);
        int top = _topY is { } y && y >= work.Top && y < work.Bottom - height ? y + P(8) : work.Top + margin;
        Bounds = new Rectangle(work.Right - margin - width, top, width, height);
        if (IsHandleCreated)
        {
            using var path = RoundedRect(new Rectangle(0, 0, width, height), P(8));
            Region? old = Region;
            Region = new Region(path);
            old?.Dispose();
        }
    }

    protected override void OnDpiChanged(DpiChangedEventArgs e)
    {
        base.OnDpiChanged(e);
        Relayout();
        Invalidate();
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        Graphics g = e.Graphics;
        g.Clear(_hover ? BackHover : Back);
        if (_mainFont == null || _hintFont == null)
        {
            return;
        }

        TextRenderer.DrawText(g, _text, _mainFont, _mainRect, Fore, OneLine);
        TextRenderer.DrawText(g, HintText, _hintFont, _hintRect, ForeSoft, OneLine);
    }

    protected override void OnMouseEnter(EventArgs e)
    {
        base.OnMouseEnter(e);
        _hover = true;
        Invalidate();
    }

    protected override void OnMouseLeave(EventArgs e)
    {
        base.OnMouseLeave(e);
        _hover = false;
        Invalidate();
    }

    protected override void OnMouseUp(MouseEventArgs e)
    {
        base.OnMouseUp(e);
        if (e.Button != MouseButtons.Left || !ClientRectangle.Contains(e.Location))
        {
            return;
        }

        try
        {
            _onClick();
        }
        catch (Exception ex)
        {
            Logging.Log.Warn("Hand badge click failed", ex);
        }
    }

    protected override void WndProc(ref Message m)
    {
        if (m.Msg == WM_MOUSEACTIVATE)
        {
            m.Result = MA_NOACTIVATE; // clicking must not steal focus from the student's app
            return;
        }

        base.WndProc(ref m);
    }

    private static GraphicsPath RoundedRect(Rectangle r, int radius)
    {
        int d = Math.Max(1, Math.Min(radius * 2, Math.Min(r.Width, r.Height)));
        var path = new GraphicsPath();
        path.AddArc(r.X, r.Y, d, d, 180, 90);
        path.AddArc(r.Right - d, r.Y, d, d, 270, 90);
        path.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
        path.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
        path.CloseFigure();
        return path;
    }

    private void DisposeFonts()
    {
        _mainFont?.Dispose();
        _hintFont?.Dispose();
        _mainFont = _hintFont = null;
    }

    protected override void Dispose(bool disposing)
    {
        Region? region = disposing ? Region : null;
        if (disposing)
        {
            _zorder.Dispose();
            DisposeFonts();
        }

        base.Dispose(disposing);
        region?.Dispose();
    }

    // ---- Win32 ----

    private const int WS_EX_TOPMOST = 0x00000008;
    private const int WS_EX_TOOLWINDOW = 0x00000080;
    private const int WS_EX_NOACTIVATE = 0x08000000;
    private const int CS_DROPSHADOW = 0x00020000;
    private const int WM_MOUSEACTIVATE = 0x0021;
    private static readonly IntPtr MA_NOACTIVATE = new(3);
    private static readonly IntPtr HWND_TOPMOST = new(-1);
    private const uint SWP_NOSIZE = 0x0001;
    private const uint SWP_NOMOVE = 0x0002;
    private const uint SWP_NOACTIVATE = 0x0010;
    private const uint SWP_NOOWNERZORDER = 0x0200;

    [DllImport("user32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int x, int y, int cx, int cy, uint uFlags);
}
