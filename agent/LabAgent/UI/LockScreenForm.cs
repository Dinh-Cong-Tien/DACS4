using System.ComponentModel;
using LabAgent.Core;
using System.Globalization;
using LabAgent.UI.Controls;

namespace LabAgent.UI;

/// <summary>
/// Full-screen dark lock screen for ONE display (docs/04 §3). Use <see cref="LockScreenGroup.Show"/>
/// to cover every display: the primary one shows the content, secondary ones are dark with a short note.
/// The keyboard hook is managed by AgentState.UpdateHook(), never by this form.
/// </summary>
[DesignerCategory("Code")]
internal sealed class LockScreenForm : Form
{
    /// <summary>Used when LOCK_MACHINE has an empty payload / message (docs/01 0x0030).</summary>
    public static string DefaultMessage => $"Máy tính đã được {Core.AgentTerms.Current.Manager} tạm khóa. Vui lòng chờ hướng dẫn tiếp theo.";

    private static readonly string[] VietnameseDayNames =
    {
        "Chủ Nhật", "Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy",
    };

    private readonly Screen _screen;
    private readonly Label? _messageLabel;
    private readonly Label? _timeLabel;
    private readonly Label? _dateLabel;
    private readonly Label? _detailLabel;
    private LockInfo? _info;
    private readonly System.Windows.Forms.Timer? _clockTimer;
    private bool _allowClose;

    public LockScreenForm(Screen screen, bool isPrimary, string? message, string machineName, string? ipAddress, LockInfo? info = null)
    {
        _info = info;
        _screen = screen ?? throw new ArgumentNullException(nameof(screen));
        IsPrimaryScreen = isPrimary;

        SuspendLayout();
        AutoScaleDimensions = new SizeF(96F, 96F);
        AutoScaleMode = AutoScaleMode.Dpi;
        Text = "Hybrid LabMaster – Máy tính đang bị khóa";
        FormBorderStyle = FormBorderStyle.None;
        TopMost = true;
        ShowInTaskbar = false;
        StartPosition = FormStartPosition.Manual;
        BackColor = Theme.LockBackground;
        ForeColor = Theme.LockText;
        Font = Theme.Body;
        KeyPreview = true;
        DoubleBuffered = true;

        if (isPrimary)
        {
            _messageLabel = Theme.MakeWrappingLabel(NormalizeMessage(message), Theme.Lead, Theme.LockTextSecondary, 720);
            _timeLabel = Theme.MakeLabel("00:00", Theme.Clock, Theme.LockText);
            _dateLabel = Theme.MakeLabel(string.Empty, Theme.Body, Theme.LockTextSecondary);
            _detailLabel = Theme.MakeLabel(DetailText(), Theme.Body, Theme.LockTextMuted);
            _clockTimer = new System.Windows.Forms.Timer { Interval = 1000 };
            _clockTimer.Tick += (_, _) => UpdateClock();
            Controls.Add(BuildPrimaryLayout(_messageLabel, _timeLabel, _dateLabel, _detailLabel, machineName, ipAddress));
            UpdateClock();
        }
        else
        {
            Controls.Add(BuildSecondaryLayout());
        }

        ResumeLayout(false);
        PerformLayout();
        Bounds = screen.Bounds;
    }

    /// <summary>Teacher preview only: Esc asks the group to close.</summary>
    internal event EventHandler? PreviewExitRequested;

    public bool IsPrimaryScreen { get; }

    /// <summary>Bounds of the display this form covers (captured when the group was built).</summary>
    public Rectangle ScreenBounds => _screen.Bounds;

    internal bool PreviewMode { get; set; }

    /// <summary>LOCK_MACHINE received while already locked: update the text in place.</summary>
    public void UpdateMessage(string? message, LockInfo? info = null)
    {
        _info = info;
        if (_messageLabel != null)
        {
            _messageLabel.Text = NormalizeMessage(message);
        }

        if (_detailLabel != null)
        {
            _detailLabel.Text = DetailText();
        }
    }

    /// <summary>v1.7: "Khóa bởi … lúc … · Tự mở khóa sau mm:ss"; no details → the classic hint.</summary>
    private string DetailText() => _info?.DetailText(DateTimeOffset.Now) ?? $"Liên hệ {Core.AgentTerms.Current.Manager} nếu bạn cần hỗ trợ.";

    /// <summary>UNLOCK_MACHINE / Fail-safe: the only way to close the form.</summary>
    public void ForceClose()
    {
        _allowClose = true;
        _clockTimer?.Stop();
        if (IsHandleCreated)
        {
            Close();
        }
        else
        {
            Dispose();
        }
    }

    private static string NormalizeMessage(string? message)
        => string.IsNullOrWhiteSpace(message) ? DefaultMessage : message.Trim();

    protected override void OnLoad(EventArgs e)
    {
        base.OnLoad(e);
        Bounds = _screen.Bounds;
        _clockTimer?.Start();
    }

    protected override void OnShown(EventArgs e)
    {
        base.OnShown(e);
        Bounds = _screen.Bounds;
        if (IsPrimaryScreen)
        {
            Activate();
        }
    }

    protected override void OnDpiChanged(DpiChangedEventArgs e)
    {
        base.OnDpiChanged(e);
        Bounds = _screen.Bounds;
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        if (!_allowClose && e.CloseReason is not (CloseReason.WindowsShutDown or CloseReason.ApplicationExitCall))
        {
            e.Cancel = true;
        }

        base.OnFormClosing(e);
    }

    protected override bool ProcessCmdKey(ref Message msg, Keys keyData)
    {
        if (PreviewMode && keyData == Keys.Escape)
        {
            PreviewExitRequested?.Invoke(this, EventArgs.Empty);
            return true;
        }

        if (keyData == (Keys.Alt | Keys.F4))
        {
            return true;
        }

        return base.ProcessCmdKey(ref msg, keyData);
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            _clockTimer?.Dispose();
        }

        base.Dispose(disposing);
    }

    private void UpdateClock()
    {
        if (_timeLabel == null || _dateLabel == null)
        {
            return;
        }

        DateTime now = DateTime.Now;
        string time = now.ToString("HH:mm", CultureInfo.InvariantCulture);
        string date = VietnameseDayNames[(int)now.DayOfWeek] + ", " + now.ToString("dd/MM/yyyy", CultureInfo.InvariantCulture);
        if (_timeLabel.Text != time) _timeLabel.Text = time;
        if (_dateLabel.Text != date) _dateLabel.Text = date;
        if (_detailLabel != null)
        {
            string detail = DetailText(); // countdown of a time-limited lock (1 s tick)
            if (_detailLabel.Text != detail) _detailLabel.Text = detail;
        }
    }

    private static Control BuildPrimaryLayout(Label message, Label time, Label date, Label hint, string machineName, string? ipAddress)
    {
        var root = new TableLayoutPanel
        {
            Dock = DockStyle.Fill,
            ColumnCount = 1,
            RowCount = 3,
            Margin = Padding.Empty,
            Padding = Padding.Empty,
        };
        root.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100f));
        root.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        root.RowStyles.Add(new RowStyle(SizeType.Percent, 100f));
        root.RowStyles.Add(new RowStyle(SizeType.AutoSize));

        // Top: brand (left), clock (right)
        var top = new TableLayoutPanel
        {
            Dock = DockStyle.Fill,
            AutoSize = true,
            AutoSizeMode = AutoSizeMode.GrowAndShrink,
            ColumnCount = 2,
            RowCount = 1,
            Padding = new Padding(40, 28, 40, 0),
            Margin = Padding.Empty,
        };
        top.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100f));
        top.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
        top.RowStyles.Add(new RowStyle(SizeType.AutoSize));

        Label brand = Theme.MakeLabel("HYBRID LABMASTER", Theme.SmallSemibold, Theme.LockTextMuted);
        brand.Anchor = AnchorStyles.Top | AnchorStyles.Left;
        brand.Margin = new Padding(0, 12, 0, 0);

        var clock = new TableLayoutPanel
        {
            AutoSize = true,
            AutoSizeMode = AutoSizeMode.GrowAndShrink,
            ColumnCount = 1,
            Anchor = AnchorStyles.Top | AnchorStyles.Right,
            Margin = Padding.Empty,
        };
        time.Anchor = AnchorStyles.Right;
        date.Anchor = AnchorStyles.Right;
        Theme.AddRow(clock, time);
        Theme.AddRow(clock, date);

        top.Controls.Add(brand, 0, 0);
        top.Controls.Add(clock, 1, 0);

        // Centre: lock glyph, title, teacher message, hint
        var stack = new TableLayoutPanel
        {
            AutoSize = true,
            AutoSizeMode = AutoSizeMode.GrowAndShrink,
            ColumnCount = 1,
            Margin = Padding.Empty,
        };
        stack.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));

        var glyph = new GlyphIcon(GlyphKind.Lock, Theme.LockText, Theme.LockBackground, 56)
        {
            Anchor = AnchorStyles.None,
            Margin = new Padding(0, 0, 0, 24),
        };
        Label title = Theme.MakeLabel("Máy tính đang bị khóa", Theme.Heading1, Theme.LockText);
        title.Anchor = AnchorStyles.None;
        message.Anchor = AnchorStyles.None;
        message.TextAlign = ContentAlignment.TopCenter;
        message.Margin = new Padding(0, 14, 0, 0);
        hint.Anchor = AnchorStyles.None;
        hint.Margin = new Padding(0, 32, 0, 0);

        Theme.AddRow(stack, glyph);
        Theme.AddRow(stack, title);
        Theme.AddRow(stack, message);
        Theme.AddRow(stack, hint);

        var center = new CenterHost { Dock = DockStyle.Fill };
        center.SetContent(stack);

        // Footer: product (left), machine + IP (right). No room name: the server does not send it (protocol v1.1)
        // and the configured RoomId is a database id, not a display name.
        var footer = new BorderedTable(BorderSides.Top, Theme.LockDivider)
        {
            Dock = DockStyle.Fill,
            AutoSize = true,
            AutoSizeMode = AutoSizeMode.GrowAndShrink,
            ColumnCount = 2,
            RowCount = 1,
            Padding = new Padding(40, 16, 40, 20),
            Margin = Padding.Empty,
        };
        footer.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100f));
        footer.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
        footer.RowStyles.Add(new RowStyle(SizeType.AutoSize));

        Label product = Theme.MakeLabel("Hybrid LabMaster", Theme.Small, Theme.LockTextMuted);
        product.Anchor = AnchorStyles.Left;
        string ip = string.IsNullOrWhiteSpace(ipAddress) ? "không xác định" : ipAddress;
        Label machine = Theme.MakeLabel($"Máy {machineName}   ·   IP {ip}", Theme.Mono, Theme.LockTextSecondary);
        machine.Anchor = AnchorStyles.Right;
        footer.Controls.Add(product, 0, 0);
        footer.Controls.Add(machine, 1, 0);

        root.Controls.Add(top, 0, 0);
        root.Controls.Add(center, 0, 1);
        root.Controls.Add(footer, 0, 2);
        return root;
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

        var glyph = new GlyphIcon(GlyphKind.Lock, Theme.LockTextMuted, Theme.LockBackground, 28)
        {
            Anchor = AnchorStyles.None,
            Margin = new Padding(0, 0, 0, 12),
        };
        Label text = Theme.MakeLabel("Máy tính đang bị khóa", Theme.Body, Theme.LockTextMuted);
        text.Anchor = AnchorStyles.None;
        Theme.AddRow(stack, glyph);
        Theme.AddRow(stack, text);

        var center = new CenterHost { Dock = DockStyle.Fill };
        center.SetContent(stack);
        return center;
    }
}

/// <summary>One <see cref="LockScreenForm"/> per display (Screen.AllScreens). UI thread only.</summary>
internal sealed class LockScreenGroup
{
    private readonly List<LockScreenForm> _forms;

    private LockScreenGroup(List<LockScreenForm> forms)
    {
        _forms = forms;
    }

    public LockScreenForm? Primary => _forms.FirstOrDefault(f => f.IsPrimaryScreen && !f.IsDisposed);

    public bool IsOpen => _forms.Any(f => !f.IsDisposed);

    /// <summary>
    /// True when the group still covers exactly the current displays (same count and bounds). False after a monitor /
    /// projector was plugged in or removed while locked → the caller rebuilds the group (docs/04 §3: one form per screen).
    /// </summary>
    public bool MatchesCurrentScreens()
    {
        Rectangle[] current;
        try
        {
            current = Screen.AllScreens.Select(s => s.Bounds).ToArray();
        }
        catch (Exception ex) when (ex is InvalidOperationException or System.ComponentModel.Win32Exception)
        {
            return true; // cannot tell: keep what we have
        }

        return BoundsMatch(_forms.Where(f => !f.IsDisposed).Select(f => f.ScreenBounds).ToArray(), current);
    }

    /// <summary>Pure comparison (unit-tested): same set of rectangles, order ignored.</summary>
    public static bool BoundsMatch(IReadOnlyCollection<Rectangle> covered, IReadOnlyCollection<Rectangle> current)
        => covered.Count == current.Count && current.All(covered.Contains) && covered.All(current.Contains);

    public static LockScreenGroup Show(string? message, string machineName, string? ipAddress, bool previewMode = false, LockInfo? info = null)
    {
        Screen[] screens = Screen.AllScreens;
        bool hasPrimary = screens.Any(s => s.Primary);
        var forms = new List<LockScreenForm>(screens.Length);
        for (int i = 0; i < screens.Length; i++)
        {
            bool primary = screens[i].Primary || (!hasPrimary && i == 0);
            forms.Add(new LockScreenForm(screens[i], primary, message, machineName, ipAddress, info) { PreviewMode = previewMode });
        }

        var group = new LockScreenGroup(forms);
        foreach (LockScreenForm form in forms)
        {
            form.PreviewExitRequested += (_, _) => group.CloseAll();
            form.Show();
        }

        group.Primary?.Activate();
        return group;
    }

    public void UpdateMessage(string? message, LockInfo? info = null)
    {
        foreach (LockScreenForm form in _forms)
        {
            if (!form.IsDisposed)
            {
                form.UpdateMessage(message, info);
            }
        }
    }

    public void CloseAll()
    {
        foreach (LockScreenForm form in _forms.ToArray())
        {
            if (!form.IsDisposed)
            {
                form.ForceClose();
            }
        }

        _forms.Clear();
    }
}
