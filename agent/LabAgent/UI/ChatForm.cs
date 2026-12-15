using System.ComponentModel;
using System.Globalization;
using LabAgent.Chat;
using LabAgent.Net;

namespace LabAgent.UI;

/// <summary>
/// v1.11 "Nhắn giảng viên" window (docs/04 §16): a small normal window with a title bar, always on top while open,
/// single instance (owned by <c>AgentController</c>), DPI-aware (<see cref="AutoScaleMode.Dpi"/>, Per-Monitor V2).
/// Shows the <see cref="ChatLog"/> of this Agent run, a multiline input (≤ 500, Enter = send, Shift+Enter = new line),
/// "Gửi", and "✋ Giơ tay" / "Hạ tay" with a short "Lý do" (≤ 100). Sending / throttling / connection checks are done by
/// the controller through the two callbacks; this form only displays their result. Never shown during a Kiosk exam
/// (the controller closes it).
/// </summary>
[DesignerCategory("Code")]
internal sealed class ChatForm : Form
{
    private const int ReplySnippetLength = 70;
    private const int NoticeMs = 3000;

    private readonly ChatLog _log;
    private readonly Func<string, string?, ChatSendResult> _send;
    private readonly Func<bool, string?, ChatSendResult> _setHand;

    private readonly RichTextBox _history;
    private readonly Panel _replyStrip;
    private readonly Label _replyLabel;
    private readonly TextBox _input;
    private readonly Label _counter;
    private readonly Button _sendButton;
    private readonly TextBox _note;
    private readonly Button _handButton;
    private readonly Label _status;
    private readonly System.Windows.Forms.Timer _noticeTimer = new() { Interval = NoticeMs };

    private string? _replyTo;
    private bool _connected;
    private HandStatus _hand = HandStatus.Lowered;
    private string? _notice;
    private bool _noticeIsWarning;

    /// <summary>v1.22: the conversation with the administrator – no hand-raise row (giơ tay is for the teacher).</summary>
    private readonly bool _admin;

    /// <param name="admin">v1.22: true = separate conversation with the administrator.</param>
    public ChatForm(ChatLog log, Func<string, string?, ChatSendResult> send, Func<bool, string?, ChatSendResult> setHand, bool admin = false)
    {
        _admin = admin;
        _log = log ?? throw new ArgumentNullException(nameof(log));
        _send = send ?? throw new ArgumentNullException(nameof(send));
        _setHand = setHand ?? throw new ArgumentNullException(nameof(setHand));

        SuspendLayout();
        AutoScaleDimensions = new SizeF(96F, 96F);
        AutoScaleMode = AutoScaleMode.Dpi;
        Text = $"Nhắn {Who} – Hybrid LabMaster";
        FormBorderStyle = FormBorderStyle.Sizable;
        MaximizeBox = false;
        MinimizeBox = true;
        ShowIcon = false;
        ShowInTaskbar = true;
        TopMost = true;
        StartPosition = FormStartPosition.CenterScreen;
        BackColor = Theme.Surface;
        ForeColor = Theme.Text;
        Font = Theme.Body;
        ClientSize = new Size(420, 520);
        MinimumSize = new Size(360, 420);

        var root = new TableLayoutPanel
        {
            Dock = DockStyle.Fill,
            ColumnCount = 1,
            Padding = new Padding(12),
            Margin = Padding.Empty,
        };
        root.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100f));

        _history = new RichTextBox
        {
            Dock = DockStyle.Fill,
            ReadOnly = true,
            BorderStyle = BorderStyle.None,
            BackColor = Theme.Background,
            ForeColor = Theme.Text,
            DetectUrls = false,
            TabStop = false,
            ScrollBars = RichTextBoxScrollBars.Vertical,
            Margin = new Padding(0, 0, 0, 8),
            ShortcutsEnabled = true,
        };

        _replyLabel = Theme.MakeLabel(string.Empty, Theme.Small, Theme.Primary);
        _replyLabel.AutoSize = false;
        _replyLabel.AutoEllipsis = true;
        _replyLabel.Dock = DockStyle.Fill;
        _replyLabel.TextAlign = ContentAlignment.MiddleLeft;
        var cancelReply = new LinkLabel
        {
            Text = "Bỏ",
            AutoSize = true,
            Dock = DockStyle.Right,
            Font = Theme.Small,
            LinkColor = Theme.TextSecondary,
            ActiveLinkColor = Theme.Primary,
            TextAlign = ContentAlignment.MiddleRight,
            UseMnemonic = false,
            TabStop = false,
        };
        cancelReply.LinkClicked += (_, _) => SetReplyTo(null);
        _replyStrip = new Panel
        {
            Anchor = AnchorStyles.Left | AnchorStyles.Right,
            Height = 24,
            BackColor = Theme.PrimarySubtle,
            Padding = new Padding(8, 0, 8, 0),
            Margin = new Padding(0, 0, 0, 6),
            Visible = false,
        };
        _replyStrip.Controls.Add(_replyLabel);
        _replyStrip.Controls.Add(cancelReply);

        _input = new TextBox
        {
            Multiline = true,
            AcceptsReturn = true,
            MaxLength = StudentMessagePayload.MaxTextLength,
            ScrollBars = ScrollBars.Vertical,
            Anchor = AnchorStyles.Left | AnchorStyles.Right,
            Height = 72,
            BorderStyle = BorderStyle.FixedSingle,
            PlaceholderText = "Nhập tin nhắn… (Enter = gửi, Shift+Enter = xuống dòng)",
            Margin = new Padding(0, 0, 0, 6),
        };
        _input.KeyDown += OnInputKeyDown;
        _input.TextChanged += (_, _) => UpdateCounter();

        _counter = Theme.MakeLabel($"0/{StudentMessagePayload.MaxTextLength}", Theme.Small, Theme.TextSecondary);
        _counter.Anchor = AnchorStyles.Left;
        _sendButton = Theme.MakeButton("Gửi", ButtonKind.Primary);
        _sendButton.Anchor = AnchorStyles.Right;
        _sendButton.Click += (_, _) => SendCurrent();
        var sendRow = new TableLayoutPanel
        {
            Dock = DockStyle.Fill,
            AutoSize = true,
            AutoSizeMode = AutoSizeMode.GrowAndShrink,
            ColumnCount = 2,
            Margin = new Padding(0, 0, 0, 10),
        };
        sendRow.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100f));
        sendRow.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
        sendRow.Controls.Add(_counter, 0, 0);
        sendRow.Controls.Add(_sendButton, 1, 0);

        _note = new TextBox
        {
            MaxLength = HandRaisePayload.MaxNoteLength,
            BorderStyle = BorderStyle.FixedSingle,
            PlaceholderText = "Lý do (không bắt buộc)",
            Anchor = AnchorStyles.Left | AnchorStyles.Right,
            Margin = new Padding(0, 0, 8, 0),
        };
        _note.KeyDown += OnNoteKeyDown;
        _handButton = Theme.MakeButton(ChatTrayRules.RaiseText, ButtonKind.Secondary);
        _handButton.Anchor = AnchorStyles.Right;
        _handButton.Click += (_, _) => ToggleHand();
        var handRow = new TableLayoutPanel
        {
            Dock = DockStyle.Fill,
            AutoSize = true,
            AutoSizeMode = AutoSizeMode.GrowAndShrink,
            ColumnCount = 2,
            Margin = new Padding(0, 10, 0, 6),
        };
        handRow.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100f));
        handRow.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
        handRow.Controls.Add(_note, 0, 0);
        handRow.Controls.Add(_handButton, 1, 0);

        _status = Theme.MakeLabel(string.Empty, Theme.Small, Theme.TextSecondary);
        _status.AutoSize = false;
        _status.AutoEllipsis = true;
        _status.Anchor = AnchorStyles.Left | AnchorStyles.Right;
        _status.Height = 20;
        _status.TextAlign = ContentAlignment.MiddleLeft;

        root.RowCount = 7;
        root.RowStyles.Add(new RowStyle(SizeType.Percent, 100f)); // history
        root.RowStyles.Add(new RowStyle(SizeType.AutoSize));      // reply strip
        root.RowStyles.Add(new RowStyle(SizeType.AutoSize));      // input
        root.RowStyles.Add(new RowStyle(SizeType.AutoSize));      // counter + send
        root.RowStyles.Add(new RowStyle(SizeType.AutoSize));      // divider
        root.RowStyles.Add(new RowStyle(SizeType.AutoSize));      // hand row
        root.RowStyles.Add(new RowStyle(SizeType.AutoSize));      // status
        root.Controls.Add(_history, 0, 0);
        root.Controls.Add(_replyStrip, 0, 1);
        root.Controls.Add(_input, 0, 2);
        root.Controls.Add(sendRow, 0, 3);
        if (!_admin) // v1.22: giơ tay chỉ có trong hội thoại với giảng viên
        {
            root.Controls.Add(Theme.MakeDivider(Theme.Border, Padding.Empty), 0, 4);
            root.Controls.Add(handRow, 0, 5);
        }
        root.Controls.Add(_status, 0, 6);
        Controls.Add(root);

        _noticeTimer.Tick += (_, _) =>
        {
            _noticeTimer.Stop();
            _notice = null;
            UpdateStatus();
        };
        _log.Changed += OnLogChanged;

        ResumeLayout(false);
        PerformLayout();

        RenderHistory();
        ApplyEnabled();
        UpdateStatus();
    }

    /// <summary>The messageId being answered (null = a new message).</summary>
    public string? ReplyTo => _replyTo;

    protected override void OnShown(EventArgs e)
    {
        base.OnShown(e);
        _input.Focus();
    }

    /// <summary>UI thread. Answer the teacher message <paramref name="messageId"/> (null clears the reply).</summary>
    public void SetReplyTo(string? messageId)
    {
        _replyTo = TeacherMessage.CleanMessageId(messageId);
        if (_replyTo == null)
        {
            _replyStrip.Visible = false;
            return;
        }

        string snippet = _log.ReplySnippet(_replyTo, ReplySnippetLength);
        _replyLabel.Text = snippet.Length == 0 ? "↩ Trả lời tin nhắn" : $"↩ Trả lời: “{snippet}”";
        _replyStrip.Visible = true;
        if (Visible)
        {
            _input.Focus();
        }
    }

    /// <summary>UI thread. Idempotent (called on every state refresh).</summary>
    public void SetConnected(bool connected)
    {
        if (_connected == connected)
        {
            return;
        }

        _connected = connected;
        ApplyEnabled();
        UpdateStatus();
    }

    /// <summary>UI thread. Idempotent.</summary>
    public void SetHand(HandStatus status)
    {
        if (status == _hand)
        {
            return;
        }

        _hand = status;
        _handButton.Text = status.Raised ? ChatTrayRules.LowerText : ChatTrayRules.RaiseText;
        UpdateStatus();
    }

    // ---- actions ----

    private void OnInputKeyDown(object? sender, KeyEventArgs e)
    {
        if (e.KeyCode == Keys.Enter && !e.Shift && !e.Control && !e.Alt)
        {
            e.SuppressKeyPress = true; // no new line: Enter sends (Shift+Enter inserts one via AcceptsReturn)
            e.Handled = true;
            SendCurrent();
        }
    }

    private void OnNoteKeyDown(object? sender, KeyEventArgs e)
    {
        if (e.KeyCode == Keys.Enter)
        {
            e.SuppressKeyPress = true;
            e.Handled = true;
            if (_connected)
            {
                ToggleHand(raiseOnly: true);
            }
        }
    }

    private void SendCurrent()
    {
        if (!_connected)
        {
            UpdateStatus();
            return;
        }

        ChatSendResult result = SafeCall(() => _send(_input.Text, _replyTo));
        if (result == ChatSendResult.Sent)
        {
            _input.Clear();
            SetReplyTo(null);
        }

        ShowResult(result);
        _input.Focus();
    }

    /// <param name="raiseOnly">Enter in "Lý do": raise, or update the note while already raised.</param>
    private void ToggleHand(bool raiseOnly = false)
    {
        if (!_connected)
        {
            UpdateStatus();
            return;
        }

        bool raise = raiseOnly || !_hand.Raised;
        ChatSendResult result = SafeCall(() => _setHand(raise, raise ? _note.Text : null));
        if (result == ChatSendResult.Sent && !raise)
        {
            _note.Clear();
        }

        ShowResult(result);
    }

    private static ChatSendResult SafeCall(Func<ChatSendResult> call)
    {
        try
        {
            return call();
        }
        catch (Exception ex)
        {
            Logging.Log.Warn("Chat send failed", ex);
            return ChatSendResult.Offline;
        }
    }

    private void ShowResult(ChatSendResult result)
    {
        switch (result)
        {
            case ChatSendResult.Throttled:
                ShowNotice(ChatTexts.Throttled, warning: true);
                break;
            case ChatSendResult.Blocked:
                ShowNotice(ChatTexts.Blocked, warning: true);
                break;
            case ChatSendResult.Offline:
                ShowNotice(ChatTexts.Offline, warning: true);
                break;
            case ChatSendResult.Sent:
                _notice = null;
                _noticeTimer.Stop();
                UpdateStatus();
                break;
        }
    }

    private void ShowNotice(string text, bool warning)
    {
        _notice = text;
        _noticeIsWarning = warning;
        _noticeTimer.Stop();
        _noticeTimer.Start();
        UpdateStatus();
    }

    // ---- display ----

    /// <summary>v1.22: the other side of this conversation.</summary>
    private string Who => _admin ? Core.AgentTerms.AdminLabel : Core.AgentTerms.Current.Manager;

    private void ApplyEnabled()
    {
        _sendButton.Enabled = _connected;
        _handButton.Enabled = _connected;
    }

    private void UpdateCounter()
        => _counter.Text = $"{_input.TextLength}/{StudentMessagePayload.MaxTextLength}";

    private void UpdateStatus()
    {
        string text;
        Color color;
        if (!_connected)
        {
            (text, color) = (ChatTexts.Offline, Theme.Danger);
        }
        else if (_notice != null)
        {
            (text, color) = (_notice, _noticeIsWarning ? Theme.Warning : Theme.TextSecondary);
        }
        else if (_hand.Raised && !_admin)
        {
            (text, color) = (HandState.BadgeText(_hand), Theme.Warning);
        }
        else
        {
            (text, color) = (string.Empty, Theme.TextSecondary);
        }

        _status.Text = text;
        _status.ForeColor = color;
    }

    private void OnLogChanged()
    {
        if (!IsDisposed)
        {
            RenderHistory();
        }
    }

    private void RenderHistory()
    {
        IReadOnlyList<ChatEntry> entries = _log.Entries;
        _history.SuspendLayout();
        _history.Clear();
        if (entries.Count == 0)
        {
            Append($"Chưa có tin nhắn. Tin của {Who} và tin bạn gửi trong lần chạy này sẽ hiện ở đây.",
                Theme.Small, Theme.TextSecondary);
        }

        bool first = true;
        foreach (ChatEntry e in entries)
        {
            if (!first)
            {
                Append("\n", Theme.Small, Theme.Text);
            }

            first = false;
            string time = e.At.ToLocalTime().ToString("HH:mm", CultureInfo.InvariantCulture);
            string header = e.Sender == ChatSender.Teacher
                ? $"{e.From} · {time}"
                : $"{ChatLog.MeLabel} · {time}{ReplyHint(e)}";
            Append(header + "\n", Theme.SmallSemibold, e.Sender == ChatSender.Teacher ? Theme.Primary : Theme.Success);
            Append(e.Text + "\n", Theme.Body, Theme.Text);
        }

        _history.SelectionStart = _history.TextLength;
        _history.ScrollToCaret();
        _history.ResumeLayout();
    }

    private string ReplyHint(ChatEntry e)
    {
        if (e.ReplyTo == null)
        {
            return string.Empty;
        }

        string snippet = _log.ReplySnippet(e.ReplyTo, 40);
        return snippet.Length == 0 ? " · trả lời" : $" · trả lời “{snippet}”";
    }

    private void Append(string text, Font font, Color color)
    {
        _history.SelectionStart = _history.TextLength;
        _history.SelectionLength = 0;
        _history.SelectionFont = font;
        _history.SelectionColor = color;
        _history.AppendText(text);
    }

    protected override void OnFormClosed(FormClosedEventArgs e)
    {
        _log.Changed -= OnLogChanged;
        _noticeTimer.Stop();
        base.OnFormClosed(e);
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            _log.Changed -= OnLogChanged;
            _noticeTimer.Dispose();
        }

        base.Dispose(disposing);
    }
}
