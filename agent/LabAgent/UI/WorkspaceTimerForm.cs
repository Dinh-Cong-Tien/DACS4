using System.ComponentModel;
using System.Diagnostics;
using System.Runtime.InteropServices;
using LabAgent.Logging;
using LabAgent.Workspace;

namespace LabAgent.UI;

/// <summary>
/// v1.10 practice-exercise timer (docs/04 §15): small always-on-top card, bottom-right of the primary working area,
/// draggable anywhere outside its inputs, never in Alt+Tab (<c>WS_EX_TOOLWINDOW</c>) and never stealing focus when it
/// appears or updates (<c>WS_EX_NOACTIVATE</c>, <see cref="ShowWithoutActivation"/>, <c>MA_NOACTIVATE</c>). Clicking
/// the Mã / Họ tên boxes is the only thing that activates it (the no-activate style is lifted until it loses focus) so
/// the student can type. Laid out by hand from <see cref="Control.DeviceDpi"/> (Per-Monitor V2) like the other cards.
/// Shows the title, "Còn mm:ss" (orange ≤ 5 min, red when over: "Đã hết giờ – chờ giảng viên thu bài · Trễ N phút"),
/// the submit state, and "Mở thư mục" (Explorer). Visibility (hidden during a Kiosk exam) is decided by the controller.
/// </summary>
[DesignerCategory("Code")]
internal sealed class WorkspaceTimerForm : Form
{
    private const float LogicalWidth = 300f;

    private static readonly Color NormalBack = Theme.Primary;
    private static readonly Color WarningBack = Color.FromArgb(0xC2, 0x5E, 0x00);
    private static readonly Color OverdueBack = Theme.Danger;
    private static readonly Color DoneBack = Theme.Success;
    private static readonly Color ErrorBack = Color.FromArgb(0x8A, 0x1C, 0x24);
    private static readonly Color HeaderText = Color.White;
    private static readonly Color HeaderTextSoft = Color.FromArgb(0xE6, 0xEE, 0xF8);

    private const TextFormatFlags OneLine = TextFormatFlags.NoPrefix | TextFormatFlags.SingleLine | TextFormatFlags.NoPadding
                                            | TextFormatFlags.EndEllipsis | TextFormatFlags.VerticalCenter;

    private readonly Action<string, string> _studentChanged;
    private readonly System.Windows.Forms.Timer _tick = new() { Interval = 1000 };
    private readonly TextBox _code = new() { MaxLength = WorkspaceManager.MaxStudentCodeLength, BorderStyle = BorderStyle.FixedSingle };
    private readonly TextBox _name = new() { MaxLength = WorkspaceManager.MaxStudentNameLength, BorderStyle = BorderStyle.FixedSingle };
    private readonly Button _open;

    private WorkspaceView? _view;
    private WorkspaceTimerDisplay? _display;
    private bool _studentEdited;
    private bool _suppressEdit;
    private bool _userMoved;
    private bool _activatable;

    private float _scale;
    private Font? _titleFont, _mainFont, _statusFont, _captionFont, _inputFont, _buttonFont;
    private Rectangle _header, _titleRect, _mainRect, _statusRect, _codeCaption, _nameCaption;

    public WorkspaceTimerForm(Action<string, string> studentChanged)
    {
        _studentChanged = studentChanged ?? throw new ArgumentNullException(nameof(studentChanged));
        SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer, true);
        AutoScaleMode = AutoScaleMode.None; // laid out by hand from DeviceDpi
        FormBorderStyle = FormBorderStyle.None;
        ShowInTaskbar = false;
        ShowIcon = false;
        ControlBox = false;
        MaximizeBox = false;
        MinimizeBox = false;
        StartPosition = FormStartPosition.Manual;
        BackColor = Theme.Surface;
        Text = "Bài tập thực hành";

        _open = Theme.MakeButton("Mở thư mục", ButtonKind.Secondary);
        _open.AutoSize = false;
        _open.MinimumSize = Size.Empty;
        _open.Padding = Padding.Empty;
        _open.TabStop = false;
        _open.Click += (_, _) => OpenFolder();

        _code.PlaceholderText = "Mã SV";
        _name.PlaceholderText = "Họ và tên";
        _code.TextChanged += OnStudentTextChanged;
        _name.TextChanged += OnStudentTextChanged;
        Controls.Add(_code);
        Controls.Add(_name);
        Controls.Add(_open);

        _tick.Tick += (_, _) => RefreshDisplay();
    }

    public long WorkspaceId => _view?.WorkspaceId ?? 0;

    protected override bool ShowWithoutActivation => true;

    protected override CreateParams CreateParams
    {
        get
        {
            CreateParams cp = base.CreateParams;
            cp.ExStyle |= WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE;
            return cp;
        }
    }

    /// <summary>UI thread. New state from the manager (title / deadline / phase).</summary>
    public void SetView(WorkspaceView view)
    {
        _view = view;
        Text = view.Title;
        _open.Enabled = view.Folder != null;
        RefreshDisplay();
    }

    /// <summary>UI thread. Mã / Họ tên from STUDENT_STATUS – only while the student has not typed anything himself.</summary>
    public void Prefill(string? code, string? name)
    {
        if (_studentEdited)
        {
            return;
        }

        _suppressEdit = true;
        try
        {
            _code.Text = code ?? string.Empty;
            _name.Text = name ?? string.Empty;
        }
        finally
        {
            _suppressEdit = false;
        }

        _studentChanged(_code.Text.Trim(), _name.Text.Trim());
    }

    /// <summary>UI thread. Shows without activating, on top (layout first so it appears at the right place / DPI).</summary>
    public void ShowTimer()
    {
        if (!IsHandleCreated)
        {
            Location = Screen.PrimaryScreen?.WorkingArea.Location ?? Point.Empty; // created on the primary display's DPI
            CreateHandle();
        }

        Relayout();
        if (!Visible)
        {
            Show(); // SW_SHOWNOACTIVATE
        }

        _ = SetWindowPos(Handle, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_NOOWNERZORDER);
        _tick.Start();
        RefreshDisplay();
    }

    public void HideTimer()
    {
        if (Visible)
        {
            Hide();
        }
    }

    private void OnStudentTextChanged(object? sender, EventArgs e)
    {
        if (_suppressEdit)
        {
            return;
        }

        _studentEdited = true;
        _studentChanged(_code.Text.Trim(), _name.Text.Trim());
    }

    private void OpenFolder()
    {
        string? folder = _view?.Folder;
        if (folder == null)
        {
            return;
        }

        try
        {
            Directory.CreateDirectory(folder); // deleted by the student meanwhile: Explorer would open "Documents"
            var psi = new ProcessStartInfo("explorer.exe") { UseShellExecute = false };
            psi.ArgumentList.Add(folder);
            Process.Start(psi)?.Dispose();
        }
        catch (Exception ex)
        {
            Log.Warn($"Opening the workspace folder '{folder}' failed", ex);
        }
    }

    private void RefreshDisplay()
    {
        if (_view == null)
        {
            return;
        }

        WorkspaceTimerDisplay next = WorkspaceTimerText.Compute(_view, DateTimeOffset.Now);
        if (next != _display)
        {
            _display = next;
            Invalidate(_header);
        }
    }

    // ---- layout (device pixels from DeviceDpi; logical values are 96-DPI pixels) ----

    private void EnsureFonts(float s)
    {
        if (_titleFont != null && Math.Abs(_scale - s) < 0.001f)
        {
            return;
        }

        DisposeFonts();
        _scale = s;
        _titleFont = new Font("Segoe UI Semibold", 13f * s, GraphicsUnit.Pixel);
        _mainFont = new Font("Segoe UI Semibold", 22f * s, GraphicsUnit.Pixel);
        _statusFont = new Font("Segoe UI", 12f * s, GraphicsUnit.Pixel);
        _captionFont = new Font("Segoe UI", 12f * s, GraphicsUnit.Pixel);
        _inputFont = new Font("Segoe UI", 13f * s, GraphicsUnit.Pixel);
        _buttonFont = new Font("Segoe UI Semibold", 13f * s, GraphicsUnit.Pixel);
        _code.Font = _inputFont;
        _name.Font = _inputFont;
        _open.Font = _buttonFont;
    }

    private void Relayout()
    {
        float s = DeviceDpi / 96f;
        int P(float logical) => (int)Math.Round(logical * s);
        EnsureFonts(s);

        int width = P(LogicalWidth);
        int pad = P(12);
        int inner = width - 2 * pad;
        int titleH = _titleFont!.Height;
        int mainH = _mainFont!.Height;
        int statusH = _statusFont!.Height;

        _titleRect = new Rectangle(pad, pad, inner, titleH);
        _mainRect = new Rectangle(pad, _titleRect.Bottom + P(2), inner, mainH);
        _statusRect = new Rectangle(pad, _mainRect.Bottom + P(2), inner, statusH);
        _header = new Rectangle(0, 0, width, _statusRect.Bottom + pad);

        int y = _header.Bottom + P(10);
        int codeW = P(96);
        int gap = P(8);
        int captionH = _captionFont!.Height;
        _codeCaption = new Rectangle(pad, y, codeW, captionH);
        _nameCaption = new Rectangle(pad + codeW + gap, y, inner - codeW - gap, captionH);
        y += captionH + P(3);
        _code.Bounds = new Rectangle(pad, y, codeW, _code.PreferredHeight);
        _name.Bounds = new Rectangle(_nameCaption.X, y, _nameCaption.Width, _name.PreferredHeight);
        y += _code.PreferredHeight + P(10);
        _open.Bounds = new Rectangle(pad, y, inner, P(32));
        int height = _open.Bottom + pad;

        Rectangle work = Screen.FromHandle(Handle).WorkingArea;
        Point location = _userMoved
            ? Location
            : new Point(work.Right - P(16) - width, work.Bottom - P(16) - height);
        location.X = Math.Clamp(location.X, work.Left, Math.Max(work.Left, work.Right - width));
        location.Y = Math.Clamp(location.Y, work.Top, Math.Max(work.Top, work.Bottom - height));
        Bounds = new Rectangle(location, new Size(width, height));
        Invalidate();
    }

    protected override void OnDpiChanged(DpiChangedEventArgs e)
    {
        base.OnDpiChanged(e);
        Relayout();
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        Graphics g = e.Graphics;
        g.Clear(Theme.Surface);
        if (_titleFont == null || _view == null)
        {
            return;
        }

        WorkspaceTimerDisplay d = _display ?? WorkspaceTimerText.Compute(_view, DateTimeOffset.Now);
        Color back = d.Tone switch
        {
            WorkspaceTone.Warning => WarningBack,
            WorkspaceTone.Overdue => OverdueBack,
            WorkspaceTone.Done => DoneBack,
            WorkspaceTone.Error => ErrorBack,
            _ => NormalBack,
        };
        using (var brush = new SolidBrush(back))
        {
            g.FillRectangle(brush, _header);
        }

        TextRenderer.DrawText(g, _view.Title, _titleFont, _titleRect, HeaderTextSoft, OneLine);
        TextRenderer.DrawText(g, d.Main, d.Main.Length > 22 ? _statusFont! : _mainFont!, _mainRect, HeaderText, OneLine);
        if (d.Status != null)
        {
            TextRenderer.DrawText(g, d.Status, _statusFont!, _statusRect, HeaderText, OneLine);
        }

        TextRenderer.DrawText(g, "Mã SV", _captionFont!, _codeCaption, Theme.TextSecondary, OneLine);
        TextRenderer.DrawText(g, "Họ tên", _captionFont!, _nameCaption, Theme.TextSecondary, OneLine);
        using var pen = new Pen(Theme.BorderStrong);
        g.DrawRectangle(pen, 0, 0, Width - 1, Height - 1);
    }

    protected override void OnMove(EventArgs e)
    {
        base.OnMove(e);
        if (_dragging)
        {
            _userMoved = true;
        }
    }

    private bool _dragging;

    protected override void WndProc(ref Message m)
    {
        switch (m.Msg)
        {
            case WM_MOUSEACTIVATE:
            {
                // Only the text boxes may activate the card (so the student can type); everything else stays passive.
                Control? hit = GetChildAtPoint(PointToClient(Cursor.Position));
                if (hit is TextBox)
                {
                    SetActivatable(true);
                    m.Result = MA_ACTIVATE;
                    return;
                }

                m.Result = MA_NOACTIVATE;
                return;
            }

            case WM_NCHITTEST:
                base.WndProc(ref m);
                if (m.Result == HTCLIENT)
                {
                    m.Result = HTCAPTION; // drag the card from anywhere outside its controls
                }

                return;

            case WM_ENTERSIZEMOVE:
                _dragging = true;
                break;

            case WM_EXITSIZEMOVE:
                _dragging = false;
                break;

            case WM_NCLBUTTONDBLCLK:
                return; // no maximise / restore on double-click of the "caption"
        }

        base.WndProc(ref m);
    }

    protected override void OnDeactivate(EventArgs e)
    {
        base.OnDeactivate(e);
        SetActivatable(false); // back to never stealing focus
    }

    private void SetActivatable(bool on)
    {
        if (_activatable == on || !IsHandleCreated)
        {
            return;
        }

        _activatable = on;
        long ex = GetWindowLongPtr(Handle, GWL_EXSTYLE).ToInt64();
        ex = on ? ex & ~WS_EX_NOACTIVATE : ex | WS_EX_NOACTIVATE;
        _ = SetWindowLongPtr(Handle, GWL_EXSTYLE, new IntPtr(ex));
    }

    private void DisposeFonts()
    {
        _titleFont?.Dispose();
        _mainFont?.Dispose();
        _statusFont?.Dispose();
        _captionFont?.Dispose();
        _inputFont?.Dispose();
        _buttonFont?.Dispose();
        _titleFont = _mainFont = _statusFont = _captionFont = _inputFont = _buttonFont = null;
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            _tick.Dispose();
            _code.Font = null;
            _name.Font = null;
            _open.Font = null;
            DisposeFonts();
        }

        base.Dispose(disposing);
    }

    // ---- Win32 ----

    private const int WS_EX_TOPMOST = 0x00000008;
    private const int WS_EX_TOOLWINDOW = 0x00000080;
    private const int WS_EX_NOACTIVATE = 0x08000000;
    private const int GWL_EXSTYLE = -20;
    private const int WM_MOUSEACTIVATE = 0x0021;
    private const int WM_NCHITTEST = 0x0084;
    private const int WM_NCLBUTTONDBLCLK = 0x00A3;
    private const int WM_ENTERSIZEMOVE = 0x0231;
    private const int WM_EXITSIZEMOVE = 0x0232;
    private static readonly IntPtr MA_ACTIVATE = new(1);
    private static readonly IntPtr MA_NOACTIVATE = new(3);
    private static readonly IntPtr HTCLIENT = new(1);
    private static readonly IntPtr HTCAPTION = new(2);
    private static readonly IntPtr HWND_TOPMOST = new(-1);
    private const uint SWP_NOSIZE = 0x0001;
    private const uint SWP_NOMOVE = 0x0002;
    private const uint SWP_NOACTIVATE = 0x0010;
    private const uint SWP_NOOWNERZORDER = 0x0200;

    [DllImport("user32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int x, int y, int cx, int cy, uint uFlags);

    [DllImport("user32.dll", EntryPoint = "GetWindowLongPtrW")]
    private static extern IntPtr GetWindowLongPtr(IntPtr hWnd, int nIndex);

    [DllImport("user32.dll", EntryPoint = "SetWindowLongPtrW")]
    private static extern IntPtr SetWindowLongPtr(IntPtr hWnd, int nIndex, IntPtr dwNewLong);
}
