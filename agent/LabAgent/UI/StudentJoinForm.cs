using System.ComponentModel;
using LabAgent.Core;
using LabAgent.Net;
using LabAgent.UI.Controls;

namespace LabAgent.UI;

/// <summary>
/// v1.8 "Vào buổi" window (docs/01 §3 <c>STUDENT_JOIN</c> / <c>STUDENT_STATUS</c>). An ordinary, non-modal, closable
/// window centred on the primary screen: not TopMost, so it never covers the lock screen / exam Kiosk (the controller
/// also closes it when one of those starts). Three ways in: "Đã có tài khoản" (code + PIN), "Kích hoạt lần đầu"
/// (code + class activation code + new PIN twice), "Vào bằng mã phòng" (room code + code + full name).
/// PENDING → waiting view with "Hủy yêu cầu" (STUDENT_LEAVE). Pure UI: sending is done by the callbacks; the
/// state comes from <see cref="ApplyStatus"/>. The PIN lives only in the text boxes of this window.
/// </summary>
[DesignerCategory("Code")]
internal sealed class StudentJoinForm : Form
{
    private const int ContentWidth = 432;
    private const int ReplyTimeoutMs = 10_000;

    private enum JoinTab
    {
        Pin,
        Activate,
        Code,
    }

    private readonly Func<StudentJoinRequest, Task<bool>> _sendJoin;
    private readonly Func<Task<bool>> _sendLeave;

    // Header
    private readonly Label _kicker = Theme.MakeLabel(string.Empty, Theme.SmallSemibold, Theme.Primary);
    private readonly Label _headline = Theme.MakeWrappingLabel(string.Empty, Theme.Heading3, Theme.Text, ContentWidth);
    private readonly Label _classLabel = Theme.MakeWrappingLabel(string.Empty, Theme.Body, Theme.TextSecondary, ContentWidth);

    // Segments + forms
    private readonly Button[] _segments = new Button[3];
    private readonly TableLayoutPanel[] _tabPanels = new TableLayoutPanel[3];
    private readonly TableLayoutPanel _formView = NewColumn();
    private readonly TableLayoutPanel _pendingView = NewColumn();

    private readonly TextBox _pinCode = CodeBox();
    private readonly TextBox _pinPin = PinBox();
    private readonly TextBox _actCode = CodeBox();
    private readonly TextBox _actActivation = UpperBox(24, "VD: ABCD-EFGH");
    private readonly TextBox _actPin = PinBox();
    private readonly TextBox _actPin2 = PinBox();
    private readonly TextBox _roomRoom = UpperBox(24, "VD: K7M-2QX");
    private readonly TextBox _roomCode = CodeBox();
    private readonly TextBox _roomName = new()
    {
        MaxLength = StudentJoinPolicy.MaxFullNameLength,
        Font = Theme.BodyLarge,
        Anchor = AnchorStyles.Left | AnchorStyles.Right,
        Margin = new Padding(0, 6, 0, 0),
        PlaceholderText = "VD: Nguyễn Văn An",
    };

    // Messages
    private readonly Label _rejectedBanner = Theme.MakeWrappingLabel(string.Empty, Theme.BodySemibold, Theme.Warning, ContentWidth);
    private readonly Label _errorLabel = Theme.MakeWrappingLabel(string.Empty, Theme.Body, Theme.Danger, ContentWidth);
    private readonly Label _retryLabel = Theme.MakeWrappingLabel(string.Empty, Theme.Body, Theme.TextSecondary, ContentWidth);

    // Pending view
    private readonly Label _pendingTitle = Theme.MakeWrappingLabel(string.Empty, Theme.Heading3, Theme.Text, ContentWidth);
    private readonly Label _pendingWho = Theme.MakeWrappingLabel(string.Empty, Theme.BodySemibold, Theme.Text, ContentWidth);
    private readonly Label _pendingHint = Theme.MakeWrappingLabel(string.Empty, Theme.Body, Theme.TextSecondary, ContentWidth);

    // Footer
    private readonly Button _submit = Theme.MakeButton("Vào", ButtonKind.Primary);
    private readonly Button _cancelPending = Theme.MakeButton("Hủy yêu cầu", ButtonKind.Secondary);
    private readonly Button _close = Theme.MakeButton("Đóng", ButtonKind.Secondary);

    private readonly System.Windows.Forms.Timer _replyTimer = new() { Interval = ReplyTimeoutMs };
    private readonly System.Windows.Forms.Timer _retryTimer = new() { Interval = 250 };

    private StudentStatus _status = StudentStatus.NoSession;
    private JoinTab _tab = JoinTab.Pin;
    private bool _sending;
    private bool _leaving;
    private DateTime _retryUntilUtc = DateTime.MinValue;
    private bool _closingByController;

    public StudentJoinForm(Func<StudentJoinRequest, Task<bool>> sendJoin, Func<Task<bool>> sendLeave)
    {
        _sendJoin = sendJoin ?? throw new ArgumentNullException(nameof(sendJoin));
        _sendLeave = sendLeave ?? throw new ArgumentNullException(nameof(sendLeave));

        SuspendLayout();
        AutoScaleDimensions = new SizeF(96F, 96F);
        AutoScaleMode = AutoScaleMode.Dpi;
        FormBorderStyle = FormBorderStyle.FixedDialog;
        MaximizeBox = false;
        MinimizeBox = true;
        ShowIcon = false;
        ShowInTaskbar = true; // findable again if it slips behind another window
        TopMost = false;      // never above the lock screen / Kiosk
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
            MinimumSize = new Size(ContentWidth + 48, 0),
        };
        root.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100f));
        Theme.AddRow(root, BuildHeader());
        Theme.AddRow(root, BuildBody());
        Theme.AddRow(root, BuildFooter());
        Controls.Add(root);

        _replyTimer.Tick += (_, _) => OnReplyTimeout();
        _retryTimer.Tick += (_, _) => UpdateRetry();
        SelectTab(JoinTab.Pin);
        ApplyTexts();
        ShowFormView();

        ResumeLayout(false);
        PerformLayout();
    }

    /// <summary>Session the window is about (0 when none).</summary>
    public long SessionId => _status.Session?.Id ?? 0;

    /// <summary>True when the student closed the window (✕ / "Đóng"), false when the agent closed it.</summary>
    public bool ClosedByUser { get; private set; }

    /// <summary>UI thread. Applies the latest STUDENT_STATUS (any reply also ends the "Đang gửi…" wait).</summary>
    public void ApplyStatus(StudentStatus status)
    {
        _status = status ?? StudentStatus.NoSession;
        if (_sending)
        {
            _sending = false;
            _replyTimer.Stop();
        }

        _leaving = false;
        _cancelPending.Enabled = true;

        SetError(_status.Error);
        if (_status.RetryAfterSeconds > 0)
        {
            _retryUntilUtc = DateTime.UtcNow.AddSeconds(_status.RetryAfterSeconds);
            _retryTimer.Start();
        }

        ApplyTexts();
        if (_status.State == StudentState.Pending)
        {
            ShowPendingView();
        }
        else
        {
            ShowFormView();
        }

        UpdateRetry();
    }

    /// <summary>Closed by the agent (admitted, session over, lock / Kiosk / lecture started): not a dismissal.</summary>
    public void CloseByController()
    {
        _closingByController = true;
        Close();
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        ClosedByUser = !_closingByController;
        base.OnFormClosing(e);
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            _replyTimer.Dispose();
            _retryTimer.Dispose();
        }

        base.Dispose(disposing);
    }

    // =====================================================================
    // Texts / views
    // =====================================================================

    private void ApplyTexts()
    {
        AgentTerms t = AgentTerms.Current;
        StudentSessionInfo? s = _status.Session;
        Text = $"Vào {t.Session} – Hybrid LabMaster";
        _kicker.Text = $"VÀO {t.Session.ToUpperInvariant()}";
        string title = s == null || s.Title.Length == 0 ? string.Empty : $" “{s.Title}”";
        _headline.Text = s?.Teacher is { } teacher
            ? $"{teacher} đã mở {t.Session}{title}"
            : $"{t.SessionCap}{title} đang mở";
        _classLabel.Text = s?.ClassName is { } cls ? $"Lớp: {cls}" : string.Empty;
        _classLabel.Visible = s?.ClassName != null;

        _rejectedBanner.Text = $"{t.ManagerCap} đã từ chối yêu cầu vào {t.Session}. Kiểm tra lại thông tin rồi thử lại.";
        _rejectedBanner.Visible = _status.State == StudentState.Rejected;

        _pendingTitle.Text = $"Đang chờ {t.Manager} duyệt…";
        _pendingWho.Text = _status.Student is { } who
            ? (who.Name.Length > 0 ? $"{who.Code} – {who.Name}" : who.Code)
            : string.Empty;
        _pendingWho.Visible = _status.Student != null;
        _pendingHint.Text = $"Bạn có thể đóng cửa sổ này và tiếp tục chờ. Máy sẽ báo ngay khi {t.Manager} cho bạn vào.";

        _submit.Text = _sending ? "Đang gửi…" : _tab switch
        {
            JoinTab.Activate => "Kích hoạt và vào",
            JoinTab.Code => "Gửi yêu cầu",
            _ => $"Vào {t.Session}",
        };
    }

    private void ShowFormView()
    {
        _formView.Visible = true;
        _pendingView.Visible = false;
        _submit.Visible = true;
        _cancelPending.Visible = false;
        AcceptButton = _submit;
        UpdateSubmitEnabled();
    }

    private void ShowPendingView()
    {
        _formView.Visible = false;
        _pendingView.Visible = true;
        _submit.Visible = false;
        _cancelPending.Visible = true;
        AcceptButton = null;
    }

    private void SetError(string? error)
    {
        _errorLabel.Text = error ?? string.Empty;
        _errorLabel.Visible = !string.IsNullOrEmpty(error);
    }

    private int RetrySecondsLeft => Math.Max(0, (int)Math.Ceiling((_retryUntilUtc - DateTime.UtcNow).TotalSeconds));

    private void UpdateRetry()
    {
        int left = RetrySecondsLeft;
        _retryLabel.Text = left > 0 ? $"Nhập sai quá nhiều lần. Thử lại sau {left} giây." : string.Empty;
        _retryLabel.Visible = left > 0;
        if (left == 0)
        {
            _retryTimer.Stop();
        }

        UpdateSubmitEnabled();
    }

    private void UpdateSubmitEnabled()
    {
        bool enabled = !_sending && RetrySecondsLeft == 0 && _status.Session != null;
        if (_submit.Enabled != enabled)
        {
            _submit.Enabled = enabled;
        }

        ApplyTexts();
    }

    private void SelectTab(JoinTab tab)
    {
        // Carry the code already typed to the new tab (one student, one code).
        string typed = CodeBoxOf(_tab).Text;
        _tab = tab;
        if (CodeBoxOf(tab).Text.Length == 0 && typed.Length > 0)
        {
            CodeBoxOf(tab).Text = typed;
        }

        for (int i = 0; i < _segments.Length; i++)
        {
            bool on = i == (int)tab;
            _tabPanels[i].Visible = on;
            Button b = _segments[i];
            b.BackColor = on ? Theme.PrimarySubtle : Theme.Surface;
            b.ForeColor = on ? Theme.Primary : Theme.TextSecondary;
            b.FlatAppearance.BorderColor = on ? Theme.Primary : Theme.Border;
            b.FlatAppearance.MouseOverBackColor = on ? Theme.PrimarySubtle : Theme.SurfaceAlt;
            b.Font = on ? Theme.SmallSemibold : Theme.Small;
        }

        SetError(null);
        ApplyTexts();
        if (IsHandleCreated)
        {
            FirstEmptyBox(tab).Focus();
        }
    }

    private TextBox CodeBoxOf(JoinTab tab) => tab switch
    {
        JoinTab.Activate => _actCode,
        JoinTab.Code => _roomCode,
        _ => _pinCode,
    };

    private TextBox FirstEmptyBox(JoinTab tab)
    {
        TextBox[] boxes = tab switch
        {
            JoinTab.Activate => [_actCode, _actActivation, _actPin, _actPin2],
            JoinTab.Code => [_roomRoom, _roomCode, _roomName],
            _ => [_pinCode, _pinPin],
        };
        return boxes.FirstOrDefault(b => b.Text.Length == 0) ?? boxes[0];
    }

    protected override void OnShown(EventArgs e)
    {
        base.OnShown(e);
        if (_formView.Visible)
        {
            FirstEmptyBox(_tab).Focus();
        }
    }

    // =====================================================================
    // Actions
    // =====================================================================

    private async void OnSubmit()
    {
        if (_sending || RetrySecondsLeft > 0 || _status.Session == null)
        {
            return;
        }

        JoinValidation v = _tab switch
        {
            JoinTab.Activate => StudentJoinPolicy.BuildActivate(_actCode.Text, _actActivation.Text, _actPin.Text, _actPin2.Text),
            JoinTab.Code => StudentJoinPolicy.BuildCode(_roomRoom.Text, _roomCode.Text, _roomName.Text),
            _ => StudentJoinPolicy.BuildPin(_pinCode.Text, _pinPin.Text),
        };
        if (!v.IsValid)
        {
            SetError(v.Error);
            BoxOf(v.Field)?.Focus();
            return;
        }

        SetError(null);
        _rejectedBanner.Visible = false;
        _sending = true;
        UpdateSubmitEnabled();
        _replyTimer.Stop();
        _replyTimer.Start();

        bool sent;
        try
        {
            sent = await _sendJoin(v.Request!); // continues on the UI thread
        }
        catch (Exception ex)
        {
            Logging.Log.Warn("STUDENT_JOIN send failed", ex);
            sent = false;
        }

        if (!sent && _sending && !IsDisposed)
        {
            _sending = false;
            _replyTimer.Stop();
            SetError("Chưa kết nối được máy chủ. Vui lòng thử lại sau giây lát.");
            UpdateSubmitEnabled();
        }
    }

    private void OnReplyTimeout()
    {
        _replyTimer.Stop();
        if (!_sending)
        {
            return;
        }

        _sending = false;
        SetError("Máy chủ chưa phản hồi. Vui lòng thử lại.");
        UpdateSubmitEnabled();
    }

    private async void OnCancelPending()
    {
        if (_leaving)
        {
            return;
        }

        _leaving = true;
        _cancelPending.Enabled = false;
        bool sent;
        try
        {
            sent = await _sendLeave();
        }
        catch (Exception ex)
        {
            Logging.Log.Warn("STUDENT_LEAVE send failed", ex);
            sent = false;
        }

        if (!sent && !IsDisposed)
        {
            _leaving = false;
            _cancelPending.Enabled = true;
            SetError("Chưa kết nối được máy chủ. Vui lòng thử lại sau giây lát.");
        }
    }

    private TextBox? BoxOf(JoinField field) => field switch
    {
        JoinField.StudentCode => CodeBoxOf(_tab),
        JoinField.Pin => _tab == JoinTab.Activate ? _actPin : _pinPin,
        JoinField.PinConfirm => _actPin2,
        JoinField.ActivationCode => _actActivation,
        JoinField.RoomCode => _roomRoom,
        JoinField.FullName => _roomName,
        _ => null,
    };

    // =====================================================================
    // Layout
    // =====================================================================

    private Control BuildHeader()
    {
        var header = new BorderedTable(BorderSides.Bottom, Theme.Border)
        {
            AutoSize = true,
            AutoSizeMode = AutoSizeMode.GrowAndShrink,
            ColumnCount = 1,
            BackColor = Theme.SurfaceAlt,
            Padding = new Padding(24, 18, 24, 16),
            Margin = Padding.Empty,
            Dock = DockStyle.Fill,
        };
        header.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100f));
        Theme.AddRow(header, _kicker);
        _headline.Margin = new Padding(0, 4, 0, 0);
        Theme.AddRow(header, _headline);
        _classLabel.Margin = new Padding(0, 2, 0, 0);
        Theme.AddRow(header, _classLabel);
        return header;
    }

    private Control BuildBody()
    {
        TableLayoutPanel body = NewColumn();
        body.Padding = new Padding(24, 18, 24, 8);
        body.Dock = DockStyle.Fill;

        // Segmented control
        var segmentBar = new TableLayoutPanel
        {
            ColumnCount = 3,
            RowCount = 1,
            Size = new Size(ContentWidth, 34),
            Anchor = AnchorStyles.Left | AnchorStyles.Right,
            Margin = new Padding(0, 0, 0, 14),
        };
        string[] captions = ["Đã có tài khoản", "Kích hoạt lần đầu", "Vào bằng mã phòng"];
        for (int i = 0; i < 3; i++)
        {
            segmentBar.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100f / 3));
            var b = new Button
            {
                Text = captions[i],
                Dock = DockStyle.Fill,
                FlatStyle = FlatStyle.Flat,
                Margin = new Padding(i == 0 ? 0 : 3, 0, i == 2 ? 0 : 3, 0),
                Cursor = Cursors.Hand,
                UseVisualStyleBackColor = false,
                UseMnemonic = false,
                TabStop = true,
            };
            b.FlatAppearance.BorderSize = 1;
            JoinTab tab = (JoinTab)i;
            b.Click += (_, _) => SelectTab(tab);
            _segments[i] = b;
            segmentBar.Controls.Add(b, i, 0);
        }

        _formView.Margin = Padding.Empty;
        _formView.MinimumSize = new Size(ContentWidth, 0);
        _formView.Anchor = AnchorStyles.Left | AnchorStyles.Right;
        Theme.AddRow(_formView, segmentBar);

        AgentTerms t = AgentTerms.Current;
        _tabPanels[(int)JoinTab.Pin] = Tab(
            $"Dùng {t.UserCode} và mã PIN bạn đã chọn khi kích hoạt tài khoản.",
            (t.UserCodeCap, _pinCode),
            ("Mã PIN", _pinPin));
        _tabPanels[(int)JoinTab.Activate] = Tab(
            $"Lần đầu sử dụng: nhập mã kích hoạt lớp do {t.Manager} cung cấp và chọn mã PIN của riêng bạn.",
            (t.UserCodeCap, _actCode),
            ("Mã kích hoạt lớp", _actActivation),
            ("Chọn mã PIN (4–6 chữ số)", _actPin),
            ("Nhập lại mã PIN", _actPin2));
        _tabPanels[(int)JoinTab.Code] = Tab(
            $"Chưa có tài khoản hoặc không có trong danh sách lớp: nhập mã phòng đang hiển thị trên màn chiếu. {t.ManagerCap} sẽ duyệt yêu cầu của bạn.",
            ("Mã phòng", _roomRoom),
            (t.UserCodeCap, _roomCode),
            ("Họ và tên", _roomName));
        foreach (TableLayoutPanel p in _tabPanels)
        {
            Theme.AddRow(_formView, p);
        }

        _rejectedBanner.Margin = new Padding(0, 12, 0, 0);
        Theme.AddRow(_formView, _rejectedBanner);
        Theme.AddRow(body, _formView);

        // Pending (waiting room)
        _pendingView.Anchor = AnchorStyles.Left | AnchorStyles.Right;
        _pendingView.Margin = new Padding(0, 4, 0, 4);
        _pendingView.MinimumSize = new Size(ContentWidth, 0);
        Theme.AddRow(_pendingView, _pendingTitle);
        _pendingWho.Margin = new Padding(0, 8, 0, 0);
        Theme.AddRow(_pendingView, _pendingWho);
        _pendingHint.Margin = new Padding(0, 8, 0, 0);
        Theme.AddRow(_pendingView, _pendingHint);
        Theme.AddRow(body, _pendingView);

        _errorLabel.Margin = new Padding(0, 10, 0, 0);
        _errorLabel.Visible = false;
        Theme.AddRow(body, _errorLabel);
        _retryLabel.Margin = new Padding(0, 4, 0, 0);
        _retryLabel.Visible = false;
        Theme.AddRow(body, _retryLabel);

        foreach (TextBox box in new[] { _pinCode, _pinPin, _actCode, _actActivation, _actPin, _actPin2, _roomRoom, _roomCode, _roomName })
        {
            box.TextChanged += (_, _) =>
            {
                if (_errorLabel.Visible && !_sending)
                {
                    SetError(null);
                }
            };
        }

        return body;
    }

    private Control BuildFooter()
    {
        var footer = new BorderedTable(BorderSides.Top, Theme.Border)
        {
            AutoSize = true,
            AutoSizeMode = AutoSizeMode.GrowAndShrink,
            ColumnCount = 1,
            BackColor = Theme.SurfaceAlt,
            Padding = new Padding(24, 12, 24, 12),
            Margin = new Padding(0, 10, 0, 0),
            Dock = DockStyle.Fill,
        };
        footer.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100f));
        var buttons = new FlowLayoutPanel
        {
            AutoSize = true,
            AutoSizeMode = AutoSizeMode.GrowAndShrink,
            FlowDirection = FlowDirection.RightToLeft,
            WrapContents = false,
            Anchor = AnchorStyles.Right,
            Margin = Padding.Empty,
            BackColor = Theme.SurfaceAlt,
        };
        _submit.Margin = new Padding(8, 0, 0, 0);
        _cancelPending.Margin = new Padding(8, 0, 0, 0);
        _submit.Click += (_, _) => OnSubmit();
        _cancelPending.Click += (_, _) => OnCancelPending();
        _close.Click += (_, _) => Close();
        buttons.Controls.Add(_submit);
        buttons.Controls.Add(_cancelPending);
        buttons.Controls.Add(_close);
        Theme.AddRow(footer, buttons);
        CancelButton = _close;
        return footer;
    }

    private static TableLayoutPanel Tab(string intro, params (string Caption, TextBox Box)[] fields)
    {
        TableLayoutPanel panel = NewColumn();
        panel.Anchor = AnchorStyles.Left | AnchorStyles.Right;
        panel.Margin = Padding.Empty;
        panel.MinimumSize = new Size(ContentWidth, 0);
        Label introLabel = Theme.MakeWrappingLabel(intro, Theme.Body, Theme.TextSecondary, ContentWidth);
        introLabel.Margin = new Padding(0, 0, 0, 6);
        Theme.AddRow(panel, introLabel);
        foreach ((string caption, TextBox box) in fields)
        {
            Label c = Theme.MakeLabel(caption, Theme.BodySemibold, Theme.Text);
            c.Margin = new Padding(0, 10, 0, 0);
            Theme.AddRow(panel, c);
            Theme.AddRow(panel, box);
        }

        return panel;
    }

    private static TableLayoutPanel NewColumn()
    {
        var t = new TableLayoutPanel
        {
            AutoSize = true,
            AutoSizeMode = AutoSizeMode.GrowAndShrink,
            ColumnCount = 1,
            Margin = Padding.Empty,
        };
        t.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100f));
        return t;
    }

    private static TextBox CodeBox() => UpperBox(StudentJoinPolicy.MaxCodeInputLength, "VD: 2251220001");

    private static TextBox UpperBox(int maxLength, string placeholder) => new()
    {
        MaxLength = maxLength,
        CharacterCasing = CharacterCasing.Upper,
        Font = Theme.BodyLarge,
        Anchor = AnchorStyles.Left | AnchorStyles.Right,
        Margin = new Padding(0, 6, 0, 0),
        PlaceholderText = placeholder,
    };

    /// <summary>Masked, digits only, max 6.</summary>
    private static TextBox PinBox()
    {
        var box = new TextBox
        {
            MaxLength = StudentJoinPolicy.MaxPinLength,
            UseSystemPasswordChar = true,
            Font = Theme.BodyLarge,
            Anchor = AnchorStyles.Left | AnchorStyles.Right,
            Margin = new Padding(0, 6, 0, 0),
            PlaceholderText = "4–6 chữ số",
            ShortcutsEnabled = false, // no copy / paste of the PIN
        };
        box.KeyPress += (_, e) =>
        {
            if (!char.IsControl(e.KeyChar) && e.KeyChar is not (>= '0' and <= '9'))
            {
                e.Handled = true;
            }
        };
        return box;
    }
}
