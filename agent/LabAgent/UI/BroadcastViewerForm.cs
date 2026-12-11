using System.ComponentModel;
using System.Drawing.Drawing2D;
using LabAgent.UI.Controls;

namespace LabAgent.UI;

/// <summary>
/// Full-screen viewer for the teacher's multicast lecture on ONE display (docs/04 §11, task 4.2). Use
/// <see cref="BroadcastViewerGroup"/> to cover every display: the primary one shows the lecture (Zoom) with a
/// waiting overlay, secondary ones a dark "Đang phát bài giảng – màn hình chính" panel.
/// <para>
/// The broadcast is an INPUT-LOCKED state (docs/04 §0): the keyboard hook is managed by AgentState.UpdateHook(), never
/// by this form; the form itself swallows every key and the mouse wheel, cannot be closed by Alt+F4 / "End task"
/// (only <see cref="ForceClose"/>), and reclaims the foreground on Deactivate (BeginInvoke, never Invoke).
/// Show / close / waiting policy belongs to <c>BroadcastViewerPresenter</c>. Every member: UI thread only.
/// </para>
/// </summary>
[DesignerCategory("Code")]
internal sealed class BroadcastViewerForm : Form
{
    public static string WaitingText => $"Đang chờ hình trình chiếu từ {Core.AgentTerms.Current.Manager}…";
    public const string SecondaryText = "Đang trình chiếu – màn hình chính";

    private const int BadgeVisibleMs = 4000;
    private const int BadgeFadeMs = 600;
    private const int WM_MOUSEWHEEL = 0x020A;
    private const int WM_MOUSEHWHEEL = 0x020E;

    private readonly Screen? _screen;
    private readonly PictureBox? _picture;
    private readonly LiveBadge? _badge;
    private readonly WaitingBanner? _waiting;
    private readonly System.Windows.Forms.Timer _badgeTimer = new() { Interval = 50 };
    private DateTime _badgeShownUtc;
    private bool _allowClose;

    /// <summary>Single primary-screen viewer (teacher preview).</summary>
    public BroadcastViewerForm()
        : this(null, true)
    {
    }

    /// <param name="screen">Display to cover (null → the primary display).</param>
    /// <param name="isPrimary">Primary: lecture image + overlays; secondary: dark note panel.</param>
    public BroadcastViewerForm(Screen? screen, bool isPrimary)
    {
        _screen = screen;
        IsPrimaryScreen = isPrimary;

        SuspendLayout();
        AutoScaleDimensions = new SizeF(96F, 96F);
        AutoScaleMode = AutoScaleMode.Dpi;
        Text = "Trình chiếu trực tiếp – Hybrid LabMaster";
        FormBorderStyle = FormBorderStyle.None;
        TopMost = true;
        ShowInTaskbar = false;
        StartPosition = FormStartPosition.Manual;
        BackColor = isPrimary ? Color.Black : Theme.LockBackground;
        KeyPreview = true;

        if (isPrimary)
        {
            _picture = new PictureBox
            {
                Dock = DockStyle.Fill,
                SizeMode = PictureBoxSizeMode.Zoom,
                BackColor = Color.Black,
                Margin = Padding.Empty,
            };
            _badge = new LiveBadge { Location = new Point(16, 16) };
            _waiting = new WaitingBanner();
            Controls.Add(_picture);
            Controls.Add(_badge);
            Controls.Add(_waiting);
            _badge.BringToFront();
            _waiting.BringToFront();
            _badgeTimer.Tick += (_, _) => AnimateBadge();
        }
        else
        {
            Controls.Add(BuildSecondaryLayout());
        }

        ResumeLayout(false);
        PerformLayout();
        FitToScreen();
    }

    /// <summary>Teacher preview only: Esc asks to close.</summary>
    internal event EventHandler? PreviewExitRequested;

    /// <summary>Raised (UI thread) when the foreground went to another process; the group re-activates the primary.</summary>
    internal event EventHandler? FocusLost;

    public bool IsPrimaryScreen { get; }

    /// <summary>Bounds of the display this form covers.</summary>
    public Rectangle ScreenBounds => TargetScreen.Bounds;

    /// <summary>UTC time of the last frame shown (diagnostics; the policy lives in the presenter).</summary>
    public DateTime LastFrameUtc { get; private set; }

    internal bool PreviewMode { get; set; }

    private Screen TargetScreen => _screen ?? Screen.PrimaryScreen ?? Screen.FromControl(this);

    /// <summary>
    /// Displays <paramref name="image"/> and disposes the previous frame (secondary screens: just disposes it).
    /// UI thread only; if called from another thread it re-posts itself with BeginInvoke.
    /// </summary>
    public void ShowFrame(Image image)
    {
        ArgumentNullException.ThrowIfNull(image);
        if (IsDisposed || Disposing || _picture == null)
        {
            image.Dispose();
            return;
        }

        if (InvokeRequired)
        {
            BeginInvoke(new Action(() => ShowFrame(image)));
            return;
        }

        Image? previous = _picture.Image;
        _picture.Image = image;
        previous?.Dispose();
        LastFrameUtc = DateTime.UtcNow;
    }

    /// <summary>Copy of the current frame (a display rebuild keeps the lecture on screen), or null.</summary>
    public Image? CloneFrame() => _picture?.Image is { } img ? (Image)img.Clone() : null;

    /// <summary>Shows / hides the waiting card (drawn over the last frame, if any). Primary only.</summary>
    public void SetWaiting(bool waiting)
    {
        if (_waiting == null || _waiting.Visible == waiting)
        {
            return;
        }

        _waiting.Visible = waiting;
        if (waiting)
        {
            PlaceWaiting();
            _waiting.BringToFront();
        }
    }

    /// <summary>BROADCAST_STOP / lock / exam / fail-safe (via the controller): the only way to close the viewer.</summary>
    public void ForceClose()
    {
        _allowClose = true;
        _badgeTimer.Stop();
        if (IsHandleCreated)
        {
            Close();
        }
        else
        {
            Dispose();
        }
    }

    public void FitToScreen()
    {
        Rectangle bounds = TargetScreen.Bounds;
        if (Bounds != bounds)
        {
            Bounds = bounds;
        }
    }

    protected override void OnLoad(EventArgs e)
    {
        base.OnLoad(e);
        FitToScreen();
        if (_badge != null)
        {
            _badge.UpdateSize();
            _badge.Location = new Point(LogicalToDeviceUnits(16), LogicalToDeviceUnits(16));
        }

        _waiting?.UpdateSize();
        PlaceWaiting();
    }

    protected override void OnShown(EventArgs e)
    {
        base.OnShown(e);
        FitToScreen();
        if (IsPrimaryScreen)
        {
            Activate();
        }
    }

    protected override void OnResize(EventArgs e)
    {
        base.OnResize(e);
        PlaceWaiting();
    }

    protected override void OnVisibleChanged(EventArgs e)
    {
        base.OnVisibleChanged(e);
        if (_badge == null)
        {
            return;
        }

        if (Visible)
        {
            // Announce the live lecture.
            _badge.Opacity = 1f;
            _badge.Visible = true;
            _badgeShownUtc = Core.MonotonicClock.Now;
            _badgeTimer.Start();
        }
        else
        {
            _badgeTimer.Stop();
        }
    }

    protected override void OnDpiChanged(DpiChangedEventArgs e)
    {
        base.OnDpiChanged(e);
        FitToScreen();
        _badge?.UpdateSize();
        _waiting?.UpdateSize();
        PlaceWaiting();
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        if (!_allowClose && e.CloseReason is not (CloseReason.WindowsShutDown or CloseReason.ApplicationExitCall))
        {
            e.Cancel = true; // Alt+F4, Task Manager "End task" on the window, ...
        }

        base.OnFormClosing(e);
    }

    protected override void OnDeactivate(EventArgs e)
    {
        base.OnDeactivate(e);
        if (_allowClose || PreviewMode || !Visible || IsDisposed)
        {
            return;
        }

        // The new foreground window is reliably known only after WM_ACTIVATE has been processed.
        BeginInvoke((Action)HandleFocusLoss);
    }

    /// <summary>Swallows every key (the hook swallows the system combinations a form never sees).</summary>
    protected override bool ProcessCmdKey(ref Message msg, Keys keyData)
    {
        if (PreviewMode && keyData == Keys.Escape)
        {
            if (PreviewExitRequested != null)
            {
                PreviewExitRequested(this, EventArgs.Empty);
            }
            else
            {
                ForceClose();
            }
        }

        return true;
    }

    protected override void OnKeyDown(KeyEventArgs e)
    {
        e.Handled = true;
        e.SuppressKeyPress = true;
        base.OnKeyDown(e);
    }

    protected override void OnKeyPress(KeyPressEventArgs e)
    {
        e.Handled = true;
        base.OnKeyPress(e);
    }

    protected override void WndProc(ref Message m)
    {
        if (m.Msg is WM_MOUSEWHEEL or WM_MOUSEHWHEEL)
        {
            m.Result = IntPtr.Zero; // swallowed: never forwarded to a window underneath
            return;
        }

        base.WndProc(ref m);
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            _badgeTimer.Dispose();
            if (_picture != null)
            {
                Image? image = _picture.Image;
                _picture.Image = null;
                image?.Dispose();
            }
        }

        base.Dispose(disposing);
    }

    private void HandleFocusLoss()
    {
        if (_allowClose || IsDisposed || !Visible || NativeMethods.ForegroundBelongsToThisProcess())
        {
            return; // our own windows (another viewer screen, teacher message) are fine
        }

        FocusLost?.Invoke(this, EventArgs.Empty);
    }

    private void PlaceWaiting()
    {
        if (_waiting == null)
        {
            return;
        }

        Size client = ClientSize;
        _waiting.Location = new Point(
            Math.Max(0, (client.Width - _waiting.Width) / 2),
            Math.Max(0, (client.Height - _waiting.Height) / 2));
    }

    private static Control BuildSecondaryLayout()
    {
        var stack = new TableLayoutPanel
        {
            AutoSize = true,
            AutoSizeMode = AutoSizeMode.GrowAndShrink,
            ColumnCount = 1,
            Margin = Padding.Empty,
        };
        stack.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
        Label text = Theme.MakeLabel(SecondaryText, Theme.Body, Theme.LockTextMuted);
        text.Anchor = AnchorStyles.None;
        Theme.AddRow(stack, text);

        var center = new CenterHost { Dock = DockStyle.Fill, BackColor = Theme.LockBackground };
        center.SetContent(stack);
        return center;
    }

    private void AnimateBadge()
    {
        if (_badge == null)
        {
            return;
        }

        double elapsed = (Core.MonotonicClock.Now - _badgeShownUtc).TotalMilliseconds;
        if (elapsed < BadgeVisibleMs)
        {
            return;
        }

        float opacity = 1f - (float)((elapsed - BadgeVisibleMs) / BadgeFadeMs);
        if (opacity <= 0f)
        {
            _badgeTimer.Stop();
            _badge.Visible = false;
            return;
        }

        _badge.Opacity = opacity;
    }

    /// <summary>Centered "waiting for the teacher's picture" card, drawn over the last frame (or black).</summary>
    private sealed class WaitingBanner : Control
    {
        private static string Hint => $"Máy tính tạm khóa trong lúc {Core.AgentTerms.Current.Manager} trình chiếu.";
        private const TextFormatFlags Flags = TextFormatFlags.HorizontalCenter | TextFormatFlags.Top
            | TextFormatFlags.SingleLine | TextFormatFlags.NoPrefix | TextFormatFlags.NoPadding;

        private static readonly Color Back = Color.FromArgb(0x1F, 0x23, 0x28);
        private static readonly Color Fore = Color.FromArgb(0xE6, 0xEA, 0xEE);
        private static readonly Color Muted = Color.FromArgb(0xA0, 0xA8, 0xB2);

        public WaitingBanner()
        {
            SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint
                   | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
            SetStyle(ControlStyles.Selectable, false);
            TabStop = false;
            Font = Theme.Lead;
            Size = new Size(520, 96);
        }

        public void UpdateSize()
        {
            Size title = TextRenderer.MeasureText(WaitingText, Font, Size.Empty, TextFormatFlags.SingleLine | TextFormatFlags.NoPadding);
            Size hint = TextRenderer.MeasureText(Hint, Theme.Small, Size.Empty, TextFormatFlags.SingleLine | TextFormatFlags.NoPadding);
            int padX = LogicalToDeviceUnits(28);
            int padY = LogicalToDeviceUnits(20);
            Size = new Size(Math.Max(title.Width, hint.Width) + 2 * padX,
                title.Height + hint.Height + LogicalToDeviceUnits(10) + 2 * padY);
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            using (var back = new SolidBrush(Back))
            {
                g.FillRectangle(back, ClientRectangle);
            }

            int top = LogicalToDeviceUnits(20);
            Size title = TextRenderer.MeasureText(WaitingText, Font, Size.Empty, TextFormatFlags.SingleLine | TextFormatFlags.NoPadding);
            TextRenderer.DrawText(g, WaitingText, Font, new Rectangle(0, top, Width, title.Height), Fore, Flags);
            TextRenderer.DrawText(g, Hint, Theme.Small,
                new Rectangle(0, top + title.Height + LogicalToDeviceUnits(10), Width, Height), Muted, Flags);
        }
    }

    /// <summary>
    /// Small "Bài giảng trực tiếp" tag. Child controls cannot be truly translucent in WinForms, so the
    /// fade blends its colours towards black (the viewer background) before hiding it.
    /// </summary>
    private sealed class LiveBadge : Control
    {
        private const string Caption = "Trình chiếu trực tiếp";
        private static readonly Color Back = Color.FromArgb(0x1F, 0x23, 0x28);
        private static readonly Color Fore = Color.FromArgb(0xE6, 0xEA, 0xEE);
        private static readonly Color Dot = Color.FromArgb(0xE5, 0x48, 0x4D);
        private float _opacity = 1f;

        public LiveBadge()
        {
            SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint
                   | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
            SetStyle(ControlStyles.Selectable, false);
            TabStop = false;
            Font = Theme.SmallSemibold;
            Size = new Size(150, 28);
        }

        public float Opacity
        {
            get => _opacity;
            set
            {
                _opacity = Math.Clamp(value, 0f, 1f);
                Invalidate();
            }
        }

        public void UpdateSize()
        {
            Size text = TextRenderer.MeasureText(Caption, Font, Size.Empty, TextFormatFlags.SingleLine | TextFormatFlags.NoPadding);
            int width = LogicalToDeviceUnits(12 + 8 + 8 + 12) + text.Width;
            int height = Math.Max(LogicalToDeviceUnits(28), text.Height + LogicalToDeviceUnits(12));
            Size = new Size(width, height);
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            using (var back = new SolidBrush(Blend(Back)))
            {
                g.FillRectangle(back, ClientRectangle);
            }

            int dot = LogicalToDeviceUnits(8);
            int left = LogicalToDeviceUnits(12);
            g.SmoothingMode = SmoothingMode.AntiAlias;
            using (var dotBrush = new SolidBrush(Blend(Dot)))
            {
                g.FillEllipse(dotBrush, left, (Height - dot) / 2, dot, dot);
            }

            g.SmoothingMode = SmoothingMode.None;
            var textRect = new Rectangle(left + dot + LogicalToDeviceUnits(8), 0, Width, Height);
            TextRenderer.DrawText(g, Caption, Font, textRect, Blend(Fore),
                TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.SingleLine | TextFormatFlags.NoPrefix | TextFormatFlags.NoPadding);
        }

        private Color Blend(Color c) => Color.FromArgb(
            (int)(c.R * _opacity),
            (int)(c.G * _opacity),
            (int)(c.B * _opacity));
    }
}

/// <summary>
/// One <see cref="BroadcastViewerForm"/> per display (Screen.AllScreens) – same host pattern as
/// <see cref="LockScreenGroup"/>. UI thread only. The keyboard hook is state-driven (never touched here).
/// </summary>
internal sealed class BroadcastViewerGroup : Broadcast.IBroadcastViewHost
{
    private List<BroadcastViewerForm> _forms = new();
    private bool _waiting = true;

    public bool IsOpen => _forms.Any(f => !f.IsDisposed);

    private BroadcastViewerForm? Primary => _forms.FirstOrDefault(f => f.IsPrimaryScreen && !f.IsDisposed);

    public void Open()
    {
        if (IsOpen)
        {
            return;
        }

        _waiting = true;
        _forms = Build(null);
    }

    public void Close()
    {
        CloseForms(_forms);
        _forms = new List<BroadcastViewerForm>();
    }

    public void ShowFrame(Image image)
    {
        if (Primary is { } primary)
        {
            primary.ShowFrame(image);
        }
        else
        {
            image.Dispose();
        }
    }

    public void SetWaiting(bool waiting)
    {
        _waiting = waiting;
        Primary?.SetWaiting(waiting);
    }

    public bool CoversCurrentScreens()
    {
        Rectangle[] current;
        try
        {
            current = Screen.AllScreens.Select(s => s.Bounds).ToArray();
        }
        catch (Exception ex) when (ex is InvalidOperationException or Win32Exception)
        {
            return true; // cannot tell: keep what we have
        }

        return LockScreenGroup.BoundsMatch(_forms.Where(f => !f.IsDisposed).Select(f => f.ScreenBounds).ToArray(), current);
    }

    /// <summary>New windows shown first (with a copy of the current frame), then the old ones closed: no desktop gap.</summary>
    public void Rebuild()
    {
        List<BroadcastViewerForm> old = _forms;
        _forms = Build(Primary?.CloneFrame());
        CloseForms(old);
    }

    public void EnsureForeground()
    {
        if (IsOpen && !NativeMethods.ForegroundBelongsToThisProcess())
        {
            ReclaimFocus();
        }
    }

    private void ReclaimFocus()
    {
        foreach (BroadcastViewerForm form in _forms.Where(f => !f.IsDisposed))
        {
            form.TopMost = true;
            form.BringToFront();
        }

        Primary?.Activate();
    }

    private List<BroadcastViewerForm> Build(Image? frame)
    {
        Screen[] screens = Screen.AllScreens;
        bool hasPrimary = screens.Any(s => s.Primary);
        var forms = new List<BroadcastViewerForm>(screens.Length);
        for (int i = 0; i < screens.Length; i++)
        {
            bool primary = screens[i].Primary || (!hasPrimary && i == 0);
            var form = new BroadcastViewerForm(screens[i], primary);
            form.FocusLost += (_, _) => ReclaimFocus();
            if (primary)
            {
                if (frame != null)
                {
                    form.ShowFrame(frame);
                    frame = null;
                }

                form.SetWaiting(_waiting);
            }

            forms.Add(form);
        }

        frame?.Dispose();
        foreach (BroadcastViewerForm form in forms)
        {
            form.Show();
        }

        forms.FirstOrDefault(f => f.IsPrimaryScreen)?.Activate();
        return forms;
    }

    private static void CloseForms(IEnumerable<BroadcastViewerForm> forms)
    {
        foreach (BroadcastViewerForm form in forms.ToArray())
        {
            if (!form.IsDisposed)
            {
                form.ForceClose();
            }
        }
    }
}
