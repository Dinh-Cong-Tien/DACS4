using System.ComponentModel;
using LabAgent.Config;
using LabAgent.UI.Controls;

namespace LabAgent.UI;

/// <summary>
/// Hidden agent: tray icon only. Lab mode: the menu has a single "Thông tin" item — there is deliberately no
/// Exit item for students. v1.8.2 AppMode adds "Thoát" (disabled while input-locked, docs/04 §0b).
/// </summary>
internal sealed class TrayContext : ApplicationContext
{
    private const int NotifyTextMax = 63;

    private readonly AgentSettings _settings;
    private readonly ContextMenuStrip _menu;
    private readonly NotifyIcon _notifyIcon;
    private readonly Icon _icon;
    private readonly IntPtr _iconHandle;
    private AboutForm? _about;
    private readonly ToolStripMenuItem _studentItem = new() { Visible = false };
    private readonly ToolStripSeparator _studentSeparator = new() { Visible = false };
    private Core.StudentTrayAction _studentAction;
    // v1.11 (docs/04 §16): "✋ Giơ tay" / "Hạ tay" + "Nhắn giảng viên…"
    private readonly ToolStripMenuItem _handItem = new() { Visible = false };
    private readonly ToolStripMenuItem _chatItem = new() { Visible = false };
    private readonly ToolStripMenuItem _adminChatItem = new() { Visible = false }; // v1.22 "Nhắn quản trị viên…"
    private readonly ToolStripSeparator _chatSeparator = new() { Visible = false };
    private Chat.ChatTrayState? _chatState;
    private string _connectionStatus = "Đang kết nối tới máy chủ...";
    private bool _remoteControlActive;
    private string _remoteText = RemoteIndicatorForm.IndicatorText;

    public TrayContext(AgentSettings settings)
    {
        _settings = settings ?? throw new ArgumentNullException(nameof(settings));
        (_icon, _iconHandle) = CreateTrayIcon();

        _menu = new ContextMenuStrip { ShowImageMargin = false, Font = Theme.Body };
        _studentItem.Click += (_, _) => OnStudentItemClick();
        _menu.Items.Add(_studentItem);       // v1.8: "Vào buổi…" / "Đang chờ duyệt…" / "Rời buổi (…)"
        _menu.Items.Add(_studentSeparator);
        _handItem.Click += (_, _) => HandToggleRequested?.Invoke();
        _chatItem.Click += (_, _) => ChatRequested?.Invoke();
        _adminChatItem.Click += (_, _) => AdminChatRequested?.Invoke();
        _menu.Items.Add(_handItem);
        _menu.Items.Add(_chatItem);
        _menu.Items.Add(_adminChatItem);
        _menu.Items.Add(_chatSeparator);
        _menu.Items.Add("Thông tin", null, (_, _) => ShowAbout());
        if (settings.AppMode)
        {
            // v1.8.2 chế độ ứng dụng: người dùng tự mở / tự thoát (lab mode: không có mục này)
            _menu.Items.Add(new ToolStripSeparator());
            _menu.Items.Add(_exitItem);
            _exitItem.Click += (_, _) => OnExitClick();
            _menu.Opening += (_, _) => RefreshExitItem();
        }

        _notifyIcon = new NotifyIcon
        {
            Icon = _icon,
            ContextMenuStrip = _menu,
            Text = BuildNotifyText(),
            Visible = true,
        };
        _notifyIcon.DoubleClick += (_, _) => ShowAbout();
        if (settings.AppMode)
        {
            _notifyIcon.ShowBalloonTip(6000, "Hybrid LabMaster", Core.AppModeExit.StartedBalloon, ToolTipIcon.Info);
        }
    }

    private readonly ToolStripMenuItem _exitItem = new() { Text = Core.AppModeExit.ExitText };

    /// <summary>v1.8.2: true while the machine is input-locked (set by AgentController). UI thread only.</summary>
    public Func<bool>? IsInputLocked { get; set; }

    private void RefreshExitItem()
    {
        (string text, bool enabled) = Core.AppModeExit.Item(IsInputLocked?.Invoke() ?? false);
        _exitItem.Text = text;
        _exitItem.Enabled = enabled;
    }

    private void OnExitClick()
    {
        if (IsInputLocked?.Invoke() ?? false)
        {
            RefreshExitItem(); // state changed while the menu was open
            return;
        }

        Logging.Log.Info("App mode: user chose Thoát – exiting");
        ExitThread(); // Application.Run returns → AgentController.Dispose closes the TCP session → Server: offline
    }

    /// <summary>Connection status shown in the tooltip and the About box. UI thread only.</summary>
    public string ConnectionStatus
    {
        get => _connectionStatus;
        set
        {
            _connectionStatus = string.IsNullOrWhiteSpace(value) ? "Không xác định" : value;
            _notifyIcon.Text = BuildNotifyText();
            if (_about is { IsDisposed: false })
            {
                _about.SetStatus(_connectionStatus);
            }
        }
    }

    /// <summary>
    /// Remote Desktop transparency (docs/04 §5.2): while true the tooltip says the teacher is watching instead of the
    /// connection status. UI thread only.
    /// </summary>
    public bool RemoteControlActive
    {
        get => _remoteControlActive;
        set
        {
            if (_remoteControlActive == value)
            {
                return;
            }

            _remoteControlActive = value;
            _notifyIcon.Text = BuildNotifyText();
        }
    }

    /// <summary>
    /// Text used by the tooltip / balloon while <see cref="RemoteControlActive"/>: normal remote or Student Showcase
    /// (v1.6, from <c>RemoteIndicatorState.Text</c>). UI thread only.
    /// </summary>
    public string RemoteControlText
    {
        get => _remoteText;
        set
        {
            string text = string.IsNullOrWhiteSpace(value) ? RemoteIndicatorForm.IndicatorText : value;
            if (text == _remoteText)
            {
                return;
            }

            _remoteText = text;
            if (_remoteControlActive)
            {
                _notifyIcon.Text = BuildNotifyText();
            }
        }
    }

    /// <summary>v1.8: tray "Vào buổi…" clicked (UI thread).</summary>
    public event Action? JoinSessionRequested;

    /// <summary>v1.8: tray "Rời buổi (…)" clicked (UI thread).</summary>
    public event Action? LeaveSessionRequested;

    /// <summary>v1.11: tray "✋ Giơ tay" / "Hạ tay" clicked (UI thread).</summary>
    public event Action? HandToggleRequested;

    /// <summary>v1.11: tray "Nhắn giảng viên…" clicked (UI thread).</summary>
    public event Action? ChatRequested;

    /// <summary>v1.22: tray "Nhắn quản trị viên…" clicked (UI thread).</summary>
    public event Action? AdminChatRequested;

    /// <summary>v1.11 items from <c>ChatTrayRules.Compute</c>. Idempotent (called on every refresh). UI thread only.</summary>
    public void SetChatItems(Chat.ChatTrayState state)
    {
        if (state == _chatState)
        {
            return;
        }

        _chatState = state;
        _handItem.Visible = _chatItem.Visible = _adminChatItem.Visible = _chatSeparator.Visible = state.Visible;
        _handItem.Enabled = _chatItem.Enabled = _adminChatItem.Enabled = state.Enabled;
        _adminChatItem.Text = state.AdminChatItemText.Replace("&", "&&", StringComparison.Ordinal);
        _handItem.Text = state.HandText.Replace("&", "&&", StringComparison.Ordinal);
        _chatItem.Text = state.ChatItemText.Replace("&", "&&", StringComparison.Ordinal);
    }

    /// <summary>v1.8 menu item from <c>StudentJoinPolicy.TrayItem</c>; null hides it. UI thread only.</summary>
    public void SetStudentItem(Core.StudentTrayItem? item)
    {
        _studentAction = item?.Action ?? Core.StudentTrayAction.None;
        _studentItem.Visible = item != null;
        _studentSeparator.Visible = item != null;
        if (item != null)
        {
            _studentItem.Text = item.Text.Replace("&", "&&", StringComparison.Ordinal);
            _studentItem.Enabled = item.Enabled;
            _studentItem.Font = item.Action == Core.StudentTrayAction.Join ? Theme.BodySemibold : Theme.Body;
        }
    }

    /// <summary>v1.8: admitted / rejected notice. Never takes focus. UI thread only.</summary>
    public void ShowStudentBalloon(string text, bool warning = false)
    {
        _notifyIcon.ShowBalloonTip(6000, "Hybrid LabMaster", text, warning ? ToolTipIcon.Warning : ToolTipIcon.Info);
    }

    private void OnStudentItemClick()
    {
        switch (_studentAction)
        {
            case Core.StudentTrayAction.Join:
                JoinSessionRequested?.Invoke();
                break;
            case Core.StudentTrayAction.Leave:
                LeaveSessionRequested?.Invoke();
                break;
        }
    }

    /// <summary>One balloon per remote session (decided by <c>RemoteIndicatorState</c>). Never takes focus. UI thread only.</summary>
    public void ShowRemoteBalloon()
    {
        _notifyIcon.ShowBalloonTip(5000, "Hybrid LabMaster", _remoteText + ".", ToolTipIcon.Info);
    }

    /// <summary>
    /// Focus mode (docs/04 §13): an application was closed. Already rate-limited by <c>AppPolicyEnforcer</c>.
    /// Never takes focus. UI thread only.
    /// </summary>
    public void ShowAppBlockedBalloon(string text)
    {
        _notifyIcon.ShowBalloonTip(6000, "Hybrid LabMaster – Kiểm soát ứng dụng", text, ToolTipIcon.Warning);
    }

    /// <summary>
    /// v1.7 (docs/07 §1c): the 15 s fail-safe just unlocked the machine – tell the student why the screen opened and
    /// that the teacher may lock it again once the server is back. Never throws (runs on the fail-safe path).
    /// </summary>
    public void ShowFailSafeBalloon(IReadOnlyList<string> states)
    {
        try
        {
            _notifyIcon.ShowBalloonTip(8000, "Hybrid LabMaster – Mất kết nối máy chủ", Core.FailSafeJournal.BalloonText(states), ToolTipIcon.Warning);
        }
        catch (Exception ex)
        {
            Logging.Log.Warn("Fail-safe balloon failed", ex);
        }
    }

    private string BuildNotifyText()
    {
        string text = $"Hybrid LabMaster – {(_remoteControlActive ? _remoteText : _connectionStatus)}";
        return text.Length <= NotifyTextMax ? text : text[..NotifyTextMax];
    }

    private void ShowAbout()
    {
        if (_about is { IsDisposed: false })
        {
            _about.Activate();
            return;
        }

        _about = new AboutForm(_settings, _connectionStatus);
        _about.FormClosed += (_, _) => _about = null;
        _about.Show();
        _about.Activate();
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            _notifyIcon.Visible = false;
            _notifyIcon.Dispose();
            _menu.Dispose();
            _about?.Dispose();
            _icon.Dispose();
            NativeMethods.DestroyIcon(_iconHandle);
        }

        base.Dispose(disposing);
    }

    /// <summary>Monitor glyph drawn at runtime (no icon file). The HICON must be freed with DestroyIcon.</summary>
    private static (Icon Icon, IntPtr Handle) CreateTrayIcon()
    {
        using var bitmap = new Bitmap(32, 32);
        using (Graphics g = Graphics.FromImage(bitmap))
        {
            g.Clear(Color.Transparent);
            using var blue = new SolidBrush(Theme.Primary);
            using var white = new SolidBrush(Color.White);
            g.FillRectangle(blue, 1, 3, 30, 21);   // monitor
            g.FillRectangle(white, 4, 6, 24, 15);  // screen
            g.FillRectangle(blue, 7, 9, 10, 3);    // "content" lines
            g.FillRectangle(blue, 7, 14, 16, 3);
            g.FillRectangle(blue, 13, 24, 6, 4);   // neck
            g.FillRectangle(blue, 8, 28, 16, 3);   // base
        }

        IntPtr handle = bitmap.GetHicon();
        return (Icon.FromHandle(handle), handle);
    }
}

/// <summary>Small information window opened from the tray ("Thông tin").</summary>
[DesignerCategory("Code")]
internal sealed class AboutForm : Form
{
    private readonly Label _statusValue;

    public AboutForm(AgentSettings settings, string connectionStatus)
    {
        SuspendLayout();
        AutoScaleDimensions = new SizeF(96F, 96F);
        AutoScaleMode = AutoScaleMode.Dpi;
        Text = "Thông tin – Hybrid LabMaster Agent";
        FormBorderStyle = FormBorderStyle.FixedDialog;
        MaximizeBox = false;
        MinimizeBox = false;
        ShowIcon = false;
        ShowInTaskbar = false;
        StartPosition = FormStartPosition.CenterScreen;
        BackColor = Theme.Surface;
        ForeColor = Theme.Text;
        Font = Theme.Body;
        AutoSize = true;
        AutoSizeMode = AutoSizeMode.GrowAndShrink;

        var root = new TableLayoutPanel
        {
            AutoSize = true,
            AutoSizeMode = AutoSizeMode.GrowAndShrink,
            ColumnCount = 1,
            Location = Point.Empty,
            Margin = Padding.Empty,
            MinimumSize = new Size(420, 0),
        };
        root.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100f));

        var body = new TableLayoutPanel
        {
            AutoSize = true,
            AutoSizeMode = AutoSizeMode.GrowAndShrink,
            ColumnCount = 1,
            Padding = new Padding(24, 20, 24, 20),
            Margin = Padding.Empty,
            Dock = DockStyle.Fill,
        };
        body.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100f));
        Theme.AddRow(body, Theme.MakeLabel("Hybrid LabMaster Agent", Theme.Heading2, Theme.Text));
        Label subtitle = Theme.MakeLabel("Phần mềm quản lý phòng máy – máy trạm", Theme.Body, Theme.TextSecondary);
        subtitle.Margin = new Padding(0, 2, 0, 16);
        Theme.AddRow(body, subtitle);

        var grid = new TableLayoutPanel
        {
            AutoSize = true,
            AutoSizeMode = AutoSizeMode.GrowAndShrink,
            ColumnCount = 2,
            Margin = Padding.Empty,
            Anchor = AnchorStyles.Left | AnchorStyles.Right,
        };
        grid.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
        grid.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100f));

        _statusValue = Theme.MakeLabel(connectionStatus, Theme.BodySemibold, Theme.Text);
        AddInfoRow(grid, "Phiên bản", Theme.MakeLabel(GetVersion(), Theme.Body, Theme.Text));
        AddInfoRow(grid, "Tên máy", Theme.MakeLabel(MachineInfo.MachineName, Theme.Body, Theme.Text));
        AddInfoRow(grid, "Địa chỉ IP", Theme.MakeLabel(MachineInfo.GetLocalIPv4() ?? "không xác định", Theme.Mono, Theme.Text));
        AddInfoRow(grid, "Máy chủ", Theme.MakeLabel(AgentSettings.IsAutoHost(settings.ServerHost) ? "Tự động dò tìm trong mạng LAN" : $"{settings.ServerHost}:{settings.ServerPort}", Theme.Mono, Theme.Text));
        AddInfoRow(grid, "Mã phòng", Theme.MakeLabel(settings.RoomId.ToString(System.Globalization.CultureInfo.InvariantCulture), Theme.Body, Theme.Text));
        AddInfoRow(grid, "Kết nối", _statusValue);
        Theme.AddRow(body, grid);

        var footer = new BorderedTable(BorderSides.Top, Theme.Border)
        {
            AutoSize = true,
            AutoSizeMode = AutoSizeMode.GrowAndShrink,
            ColumnCount = 1,
            BackColor = Theme.SurfaceAlt,
            Padding = new Padding(24, 12, 24, 12),
            Margin = Padding.Empty,
            Dock = DockStyle.Fill,
        };
        footer.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100f));
        Button close = Theme.MakeButton("Đóng", ButtonKind.Secondary);
        close.Anchor = AnchorStyles.Right;
        close.Click += (_, _) => Close();
        Theme.AddRow(footer, close);

        Theme.AddRow(root, body);
        Theme.AddRow(root, footer);
        Controls.Add(root);
        AcceptButton = close;
        CancelButton = close;

        ResumeLayout(false);
        PerformLayout();
    }

    public void SetStatus(string status) => _statusValue.Text = status;

    private static void AddInfoRow(TableLayoutPanel grid, string caption, Label value)
    {
        int row = grid.RowCount;
        grid.RowCount = row + 1;
        grid.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        Label c = Theme.MakeLabel(caption, Theme.Body, Theme.TextSecondary);
        c.Margin = new Padding(0, 4, 24, 4);
        value.Margin = new Padding(0, 4, 0, 4);
        grid.Controls.Add(c, 0, row);
        grid.Controls.Add(value, 1, row);
    }

    private static string GetVersion()
    {
        string version = Application.ProductVersion;
        int plus = version.IndexOf('+');
        return plus >= 0 ? version[..plus] : version;
    }
}
