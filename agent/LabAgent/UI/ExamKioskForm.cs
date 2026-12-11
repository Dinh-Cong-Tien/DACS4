using System.ComponentModel;
using System.Globalization;
using LabAgent.Exam;
using LabAgent.UI.Controls;

namespace LabAgent.UI;

/// <summary>
/// Full-screen exam client (docs/04 §3, task 5.4). Pure UI: it reads/writes <see cref="ExamSession"/>
/// and raises events; the exam controller owns networking, the keyboard hook and AgentState.
/// Every secondary screen (confirm, submitting, result, no-ack, multi-monitor) is a Panel inside this
/// form — never a MessageBox or a second window (that would trigger Deactivate / FOCUS_LOST).
/// </summary>
[DesignerCategory("Code")]
internal sealed class ExamKioskForm : Form
{
    private enum KioskView
    {
        StudentInfo,
        Questions,
        Submitting,
        Result,
        NoAck,
    }

    private const int ResultDisplaySeconds = 3;
    private const int NoAckDisplaySeconds = 5;
    private const int QuestionMaxWidth = 920;
    private static readonly TimeSpan FocusLostThrottle = TimeSpan.FromSeconds(10);

    private readonly ExamSession _session;
    private readonly string _machineName;
    private readonly Core.StudentIdentity? _prefill; // v1.8: admitted user → code + name already known
    private readonly System.Windows.Forms.Timer _tick = new() { Interval = 500 };

    // Brand strip + header
    private readonly Label _brandRight = Theme.MakeLabel(string.Empty, Theme.Small, Theme.PrimaryOnDark);
    private readonly Label _examTitleLabel = new()
    {
        AutoSize = false,
        AutoEllipsis = true,
        Dock = DockStyle.Fill,
        Font = Theme.Heading3,
        ForeColor = Theme.Text,
        TextAlign = ContentAlignment.BottomLeft,
        UseMnemonic = false,
        Margin = Padding.Empty,
    };

    private readonly Label _studentLabel = new()
    {
        AutoSize = false,
        AutoEllipsis = true,
        Dock = DockStyle.Fill,
        Font = Theme.Body,
        ForeColor = Theme.TextSecondary,
        TextAlign = ContentAlignment.TopLeft,
        UseMnemonic = false,
        Margin = new Padding(0, 2, 0, 0),
    };

    private readonly Label _answeredValue = Theme.MakeLabel("0/0", Theme.Heading2, Theme.Text);
    private readonly Label _timerCaption = Theme.MakeLabel("Thời gian còn lại", Theme.Small, Theme.TextSecondary);
    private readonly Label _timerLabel = Theme.MakeLabel("00:00", Theme.MonoTimer, Theme.Text);
    private readonly TableLayoutPanel _answeredBlock;

    // Views (only one visible) + overlays
    private readonly Panel _contentHost = new() { Dock = DockStyle.Fill, BackColor = Theme.Background, Margin = Padding.Empty };
    private readonly CenterHost _infoView = new() { Dock = DockStyle.Fill, BackColor = Theme.Background };
    private readonly Panel _questionsView = new() { Dock = DockStyle.Fill, BackColor = Theme.Background, Margin = Padding.Empty };
    private readonly CenterHost _submittingView = new() { Dock = DockStyle.Fill, BackColor = Theme.Background };
    private readonly CenterHost _resultView = new() { Dock = DockStyle.Fill, BackColor = Theme.Background };
    private readonly CenterHost _noAckView = new() { Dock = DockStyle.Fill, BackColor = Theme.Background };
    private readonly ModalLayer _confirmLayer = new() { Dock = DockStyle.Fill, Visible = false };
    private readonly CenterHost _multiMonitorLayer = new() { Dock = DockStyle.Fill, BackColor = Theme.Danger, Visible = false };

    // Student info
    private readonly TextBox _codeBox = new()
    {
        MaxLength = ExamSession.MaxStudentCodeLength,
        CharacterCasing = CharacterCasing.Upper,
        Font = Theme.BodyLarge,
        Anchor = AnchorStyles.Left | AnchorStyles.Right,
        Margin = new Padding(0, 6, 0, 0),
        PlaceholderText = "VD: 22IT123",
    };

    private readonly TextBox _nameBox = new()
    {
        MaxLength = ExamSession.MaxStudentNameLength,
        Font = Theme.BodyLarge,
        Anchor = AnchorStyles.Left | AnchorStyles.Right,
        Margin = new Padding(0, 6, 0, 0),
        PlaceholderText = "VD: Nguyễn Văn A",
    };

    private readonly Label _infoError = Theme.MakeWrappingLabel(string.Empty, Theme.Body, Theme.Danger, 416);
    private readonly Button _startButton = Theme.MakeButton("Bắt đầu làm bài", ButtonKind.Primary);

    // Questions
    private readonly QuestionListPanel _questionList = new()
    {
        Dock = DockStyle.Fill,
        FlowDirection = FlowDirection.TopDown,
        WrapContents = false,
        AutoScroll = true,
        BackColor = Theme.Background,
        Margin = Padding.Empty,
    };

    private readonly QuestionNavigator _navigator = new();
    private readonly Panel _navigatorHost = new() { Dock = DockStyle.Fill, AutoScroll = true, BackColor = Theme.Surface, Margin = Padding.Empty };
    private readonly Button _submitButton = Theme.MakeButton("Nộp bài", ButtonKind.Primary);
    private readonly QuestionBlock[] _blocks;

    // Confirm
    private readonly Label _confirmMessage = Theme.MakeWrappingLabel(string.Empty, Theme.BodyLarge, Theme.Text, 400);
    private readonly Button _confirmBack = Theme.MakeButton("Quay lại", ButtonKind.Secondary);
    private readonly Button _confirmSubmit = Theme.MakeButton("Nộp bài", ButtonKind.Primary);

    // Result / no-ack
    private readonly Label _resultTitle = Theme.MakeLabel("Đã nộp bài thành công", Theme.Heading2, Theme.Text);
    private readonly Label _scoreLabel = Theme.MakeLabel("0.00 / 10", Theme.Display, Theme.Text);
    private readonly Label _correctLabel = Theme.MakeWrappingLabel(string.Empty, Theme.BodyLarge, Theme.TextSecondary, 400);
    private readonly Label _resultCountdown = Theme.MakeLabel(string.Empty, Theme.Body, Theme.TextSecondary);
    private readonly Label _noAckCountdown = Theme.MakeLabel(string.Empty, Theme.Body, Theme.TextSecondary);

    private KioskView _view;
    private bool _allowClose;
    private bool _previewMode;
    private bool _submitRaised;
    private bool _multiMonitor;
    private bool _statusElapsedRaised;
    private int _currentIndex = -1;
    private int _lastListWidth = -1;
    private DateTime _statusEndsUtc;
    private DateTime _lastFocusLostUtc = DateTime.MinValue;

    /// <param name="prefill">
    /// v1.8: the user admitted to the session on this machine (<c>StudentStatus.KioskPrefill</c>). When given and the
    /// session has no student info yet, code + name are filled in read-only; the student only presses "Bắt đầu làm bài".
    /// Null → manual entry as before.
    /// </param>
    public ExamKioskForm(ExamSession session, string? machineName = null, Core.StudentIdentity? prefill = null)
    {
        _session = session ?? throw new ArgumentNullException(nameof(session));
        _machineName = string.IsNullOrWhiteSpace(machineName) ? Environment.MachineName : machineName;
        _prefill = session.HasStudentInfo ? null : prefill;
        _blocks = _session.Questions.Select((q, i) => new QuestionBlock(i, q)).ToArray();

        SuspendLayout();
        AutoScaleDimensions = new SizeF(96F, 96F);
        AutoScaleMode = AutoScaleMode.Dpi;
        Text = "Hybrid LabMaster – Bài thi";
        FormBorderStyle = FormBorderStyle.None;
        TopMost = true;
        ShowInTaskbar = false;
        StartPosition = FormStartPosition.Manual;
        BackColor = Theme.Background;
        ForeColor = Theme.Text;
        Font = Theme.Body;
        KeyPreview = true;
        DoubleBuffered = true;

        _answeredBlock = BuildStatBlock(Theme.MakeLabel("Đã trả lời", Theme.Small, Theme.TextSecondary), _answeredValue);

        // Dock order: Fill first, then the Top bars (the last added control is docked first).
        Controls.Add(_contentHost);
        Controls.Add(BuildHeader());
        Controls.Add(BuildBrandStrip());

        _infoView.SetContent(BuildInfoCard());
        BuildQuestionsView();
        _submittingView.SetContent(BuildSubmittingCard());
        _resultView.SetContent(BuildResultCard());
        _noAckView.SetContent(BuildNoAckCard());
        _confirmLayer.SetContent(BuildConfirmCard());
        _multiMonitorLayer.SetContent(BuildMultiMonitorContent());

        _contentHost.Controls.Add(_infoView);
        _contentHost.Controls.Add(_questionsView);
        _contentHost.Controls.Add(_submittingView);
        _contentHost.Controls.Add(_resultView);
        _contentHost.Controls.Add(_noAckView);
        _contentHost.Controls.Add(_confirmLayer);
        _contentHost.Controls.Add(_multiMonitorLayer);

        _tick.Tick += (_, _) => OnTick();
        UpdateBrandRight();

        ResumeLayout(false);
        PerformLayout();

        Screen? primary = Screen.PrimaryScreen;
        if (primary != null)
        {
            Bounds = primary.Bounds;
        }

        // Restore: keep answers of an existing session (START_EXAM re-sent after reconnect / Fail-safe).
        foreach (QuestionBlock block in _blocks)
        {
            block.SetSelected(_session.GetAnswer(block.Question.Id));
        }

        if (_session.HasStudentInfo)
        {
            _codeBox.Text = _session.StudentCode;
            _nameBox.Text = _session.StudentName;
        }
        else if (_prefill != null)
        {
            _codeBox.Text = _prefill.Code;
            _nameBox.Text = _prefill.Name;
            _codeBox.ReadOnly = true;
            _nameBox.ReadOnly = true;
            _codeBox.TabStop = false;
            _nameBox.TabStop = false;
        }

        UpdateHeader();
        if (_session.State == SubmitState.Answering)
        {
            ShowView(_session.HasStudentInfo ? KioskView.Questions : KioskView.StudentInfo);
            if (_blocks.Length > 0)
            {
                SetCurrent(0);
            }
        }
        else
        {
            // Already submitted but no EXAM_RESULT yet: never reopen the questions (docs/01 0x0020).
            _submitRaised = true;
            ShowView(KioskView.Submitting);
        }
    }

    /// <summary>
    /// Raised once when the student confirms "Nộp bài" (<c>false</c>) or when the countdown reaches 0
    /// (<c>true</c> = autoSubmitted). The controller calls <see cref="ExamSession.BeginSubmit"/>, sends
    /// SUBMIT_EXAM and then <see cref="ShowSubmitting"/>. The form locks its inputs immediately.
    /// </summary>
    public event Action<bool>? SubmitRequested;

    /// <summary>Raised when another process took the foreground (max once per 10 s) → EXAM_VIOLATION FOCUS_LOST.</summary>
    public event Action? FocusLost;

    /// <summary>The 3 s result screen has elapsed → controller closes the Kiosk and calls ApplyState().</summary>
    public event Action? ResultDisplayFinished;

    /// <summary>The 5 s "no acknowledgement" screen has elapsed → controller closes the Kiosk, removes the hook.</summary>
    public event Action? NoAckDisplayFinished;

    public ExamSession Session => _session;

    /// <summary>Teacher preview (--preview-kiosk): Esc closes, F2 toggles the multi-monitor overlay.</summary>
    internal bool PreviewMode
    {
        get => _previewMode;
        set
        {
            _previewMode = value;
            UpdateBrandRight();
        }
    }

    // =====================================================================
    // Public API for the exam controller (UI thread only)
    // =====================================================================

    public void ShowSubmitting()
    {
        _submitRaised = true;
        ShowView(KioskView.Submitting);
    }

    public void ShowResult(decimal score, int correct, int total)
    {
        _resultTitle.Text = "Đã nộp bài thành công";
        _scoreLabel.Text = score.ToString("0.00", CultureInfo.InvariantCulture) + " / 10";
        _scoreLabel.Visible = true;
        // v1.9: correct < 0 = không suy ra được số câu đúng (trọng số điểm khác nhau) → chỉ hiện điểm.
        _correctLabel.Text = correct >= 0 ? $"Đúng {correct}/{total} câu" : string.Empty;
        ShowStatus(KioskView.Result, ResultDisplaySeconds);
    }

    /// <summary>Result screen without a score (e.g. EXAM_RESULT DUPLICATE / EXAM_NOT_ACTIVE).</summary>
    public void ShowResultWithoutScore(string title, string message)
    {
        _resultTitle.Text = title;
        _scoreLabel.Visible = false;
        _correctLabel.Text = message;
        ShowStatus(KioskView.Result, ResultDisplaySeconds);
    }

    public void ShowNoAck() => ShowStatus(KioskView.NoAck, NoAckDisplaySeconds);

    /// <summary>Red overlay over the exam while more than one display is connected (docs/04 §10).</summary>
    public void ShowMultiMonitorOverlay(bool show)
    {
        _multiMonitor = show;
        if (show)
        {
            HideConfirm();
            _multiMonitorLayer.Visible = true;
            _multiMonitorLayer.BringToFront();
        }
        else
        {
            _multiMonitorLayer.Visible = false;
            FitToPrimaryScreen();
        }

        UpdateInputEnabled();
    }

    /// <summary>Allows the form to close (the only way to close it besides Windows shutting down).</summary>
    public void ForceClose()
    {
        _allowClose = true;
        _tick.Stop();
        if (IsHandleCreated)
        {
            Close();
        }
        else
        {
            Dispose();
        }
    }

    public void FitToPrimaryScreen()
    {
        Screen screen = Screen.PrimaryScreen ?? Screen.FromControl(this);
        if (Bounds != screen.Bounds)
        {
            Bounds = screen.Bounds;
        }
    }

    // =====================================================================
    // Form overrides
    // =====================================================================

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        // v1.8.9 thi nghiêm ngặt: mọi phần mềm chụp / chia sẻ / điều khiển từ xa (Print Screen, OBS, Discord, Zalo,
        // UltraViewer, TeamViewer…) chỉ thấy màu ĐEN ở vùng bài thi – kể cả ảnh thu nhỏ của Admin (hiện "Đang làm bài").
        Remote.ExamCaptureShield.Protect(Handle);
    }

    protected override void OnLoad(EventArgs e)
    {
        base.OnLoad(e);
        FitToPrimaryScreen();
        LayoutQuestions();
        OnTick();
        _tick.Start();
    }

    protected override void OnShown(EventArgs e)
    {
        base.OnShown(e);
        FitToPrimaryScreen();
        Activate();
        if (_view == KioskView.StudentInfo)
        {
            if (_prefill != null)
            {
                _startButton.Focus();
            }
            else
            {
                _codeBox.Focus();
            }
        }
    }

    protected override void OnDpiChanged(DpiChangedEventArgs e)
    {
        base.OnDpiChanged(e);
        FitToPrimaryScreen();
        _lastListWidth = -1;
        LayoutQuestions();
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        if (!_allowClose && e.CloseReason is not (CloseReason.WindowsShutDown or CloseReason.ApplicationExitCall))
        {
            e.Cancel = true; // Alt+F4, Task Manager "End task" on the window, ...
        }

        base.OnFormClosing(e);
    }

    protected override void OnFormClosed(FormClosedEventArgs e)
    {
        _tick.Stop();
        Remote.ExamCaptureShield.Release(Handle); // v1.8.9
        base.OnFormClosed(e);
    }

    protected override void OnDeactivate(EventArgs e)
    {
        base.OnDeactivate(e);
        if (_allowClose || !Visible || IsDisposed)
        {
            return;
        }

        // The new foreground window is reliably known only after WM_ACTIVATE has been processed.
        BeginInvoke((Action)HandleFocusLoss);
    }

    protected override bool ProcessCmdKey(ref Message msg, Keys keyData)
    {
        if (keyData == Keys.Escape)
        {
            if (_confirmLayer.Visible)
            {
                HideConfirm();
                return true;
            }

            if (_previewMode)
            {
                ForceClose();
                return true;
            }
        }

        if (_previewMode && keyData == Keys.F2)
        {
            ShowMultiMonitorOverlay(!_multiMonitor);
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
            _tick.Dispose();
        }

        base.Dispose(disposing);
    }

    // =====================================================================
    // Behaviour
    // =====================================================================

    private void HandleFocusLoss()
    {
        if (_allowClose || IsDisposed || !Visible || ActiveForm == this)
        {
            return;
        }

        // Our own windows (e.g. a re-shown lock screen) are not a violation (docs/04 §3 item 5).
        if (NativeMethods.ForegroundBelongsToThisProcess())
        {
            return;
        }

        Activate();
        DateTime now = Core.MonotonicClock.Now; // docs/04 §1: monotonic
        if (now - _lastFocusLostUtc >= FocusLostThrottle)
        {
            _lastFocusLostUtc = now;
            FocusLost?.Invoke();
        }
    }

    private void OnTick()
    {
        UpdateClock();
        if (_view is KioskView.Result or KioskView.NoAck)
        {
            UpdateStatusCountdown();
        }
    }

    private void UpdateClock()
    {
        bool answering = _session.State == SubmitState.Answering && !_submitRaised;
        int remaining = _session.RemainingSeconds;

        if (answering)
        {
            SetText(_timerCaption, "Thời gian còn lại");
            if (!ReferenceEquals(_timerLabel.Font, Theme.MonoTimer))
            {
                _timerLabel.Font = Theme.MonoTimer;
            }

            SetText(_timerLabel, FormatRemaining(remaining));
            _timerLabel.ForeColor = remaining < 60 ? Theme.Danger : remaining < 300 ? Theme.Warning : Theme.Text;
        }
        else
        {
            SetText(_timerCaption, "Trạng thái");
            // Font số đơn cách (Consolas) làm chữ "Đã nộp" bị giãn → dùng font chữ thường.
            if (!ReferenceEquals(_timerLabel.Font, Theme.Heading2))
            {
                _timerLabel.Font = Theme.Heading2;
            }

            SetText(_timerLabel, "Đã nộp");
            _timerLabel.ForeColor = Theme.TextSecondary;
        }

        if (answering && remaining <= 0 && _view is KioskView.StudentInfo or KioskView.Questions)
        {
            RaiseSubmit(autoSubmitted: true);
        }
    }

    private static string FormatRemaining(int seconds)
    {
        seconds = Math.Max(0, seconds);
        int h = seconds / 3600;
        int m = seconds % 3600 / 60;
        int s = seconds % 60;
        return h > 0
            ? string.Format(CultureInfo.InvariantCulture, "{0}:{1:00}:{2:00}", h, m, s)
            : string.Format(CultureInfo.InvariantCulture, "{0:00}:{1:00}", m, s);
    }

    private void RaiseSubmit(bool autoSubmitted)
    {
        if (_submitRaised)
        {
            return;
        }

        _submitRaised = true;
        HideConfirm();
        UpdateInputEnabled();
        UpdateClock();
        SubmitRequested?.Invoke(autoSubmitted);
    }

    private void ShowStatus(KioskView view, int seconds)
    {
        _submitRaised = true;
        _statusEndsUtc = Core.MonotonicClock.Now.AddSeconds(seconds);
        _statusElapsedRaised = false;
        ShowView(view);
        UpdateStatusCountdown();
    }

    private void UpdateStatusCountdown()
    {
        int left = Math.Max(0, (int)Math.Ceiling((_statusEndsUtc - Core.MonotonicClock.Now).TotalSeconds));
        if (_view == KioskView.Result)
        {
            SetText(_resultCountdown, $"Màn hình sẽ tự đóng sau {left} giây");
        }
        else if (_view == KioskView.NoAck)
        {
            SetText(_noAckCountdown, $"Màn hình sẽ đóng sau {left} giây");
        }

        if (left == 0 && !_statusElapsedRaised)
        {
            _statusElapsedRaised = true;
            if (_view == KioskView.Result)
            {
                ResultDisplayFinished?.Invoke();
            }
            else if (_view == KioskView.NoAck)
            {
                NoAckDisplayFinished?.Invoke();
            }
        }
    }

    /// <summary>
    /// v1.8.9: true = đã qua màn hình nhập mã + họ tên (câu hỏi / nộp bài / kết quả) → ExamController khóa toàn bộ
    /// bàn phím (bài trắc nghiệm chỉ cần chuột); false = màn hình nhập thông tin (vẫn gõ được).
    /// v1.9: đề có câu SHORT → ExamController KHÔNG khóa toàn bộ bàn phím (<see cref="ExamSession.ShouldLockKeyboard"/>).
    /// </summary>
    public event Action<bool>? KeyboardLockChanged;

    public bool IsPastStudentInfo => _view != KioskView.StudentInfo;

    private void ShowView(KioskView view)
    {
        bool wasPast = _view != KioskView.StudentInfo;
        _view = view;
        if (wasPast != (view != KioskView.StudentInfo))
        {
            KeyboardLockChanged?.Invoke(view != KioskView.StudentInfo);
        }
        _infoView.Visible = view == KioskView.StudentInfo;
        _questionsView.Visible = view == KioskView.Questions;
        _submittingView.Visible = view == KioskView.Submitting;
        _resultView.Visible = view == KioskView.Result;
        _noAckView.Visible = view == KioskView.NoAck;
        _answeredBlock.Visible = view == KioskView.Questions;
        AcceptButton = view == KioskView.StudentInfo ? _startButton : null;

        if (view != KioskView.Questions)
        {
            HideConfirm();
        }

        if (_multiMonitor)
        {
            _multiMonitorLayer.BringToFront();
        }

        UpdateInputEnabled();
        UpdateHeader();
    }

    private void UpdateInputEnabled()
    {
        bool editable = !_submitRaised && !_multiMonitor;
        _infoView.Enabled = editable;
        _questionsView.Enabled = editable && !_confirmLayer.Visible;
    }

    private void UpdateHeader()
    {
        SetText(_examTitleLabel, _session.Title);
        SetText(_studentLabel, _session.HasStudentInfo
            ? $"{_session.StudentCode} · {_session.StudentName}"
            : $"{Core.AgentTerms.Current.UserCap} chưa nhập thông tin");
        SetText(_answeredValue, $"{_session.AnsweredCount}/{_session.Questions.Count}");
    }

    private void UpdateBrandRight()
    {
        SetText(_brandRight, _previewMode
            ? $"Máy {_machineName}  ·  CHẾ ĐỘ XEM TRƯỚC (Esc: thoát, F2: lớp phủ đa màn hình)"
            : $"Máy {_machineName}");
    }

    private static void SetText(Control control, string text)
    {
        if (!string.Equals(control.Text, text, StringComparison.Ordinal))
        {
            control.Text = text;
        }
    }

    // ---------------- Student info ----------------

    private void OnStartClicked(object? sender, EventArgs e)
    {
        StudentInfoError error = ExamSession.ValidateStudent(_codeBox.Text, _nameBox.Text);
        if (error != StudentInfoError.None)
        {
            _infoError.Text = error switch
            {
                StudentInfoError.CodeMissing => $"Vui lòng nhập {Core.AgentTerms.Current.UserCode}.",
                StudentInfoError.CodeTooLong => $"{Core.AgentTerms.Current.UserCodeCap} tối đa {ExamSession.MaxStudentCodeLength} ký tự.",
                StudentInfoError.NameMissing => "Vui lòng nhập họ và tên.",
                _ => $"Họ và tên tối đa {ExamSession.MaxStudentNameLength} ký tự.",
            };
            _infoError.Visible = true;
            (error is StudentInfoError.CodeMissing or StudentInfoError.CodeTooLong ? _codeBox : _nameBox).Focus();
            return;
        }

        _session.SetStudent(_codeBox.Text, _nameBox.Text);
        ShowView(KioskView.Questions);
        LayoutQuestions();
        if (_blocks.Length > 0)
        {
            SetCurrent(0);
        }

        // Do not focus an option (that could select it); keep focus off the list.
        ActiveControl = null;
    }

    private void ClearInfoError()
    {
        if (_infoError.Visible)
        {
            _infoError.Visible = false;
        }
    }

    // ---------------- Questions ----------------

    private void LayoutQuestions()
    {
        int width = _questionList.Width;
        if (width <= 0 || width == _lastListWidth)
        {
            return;
        }

        _lastListWidth = width;
        int scrollBar = SystemInformation.GetVerticalScrollBarWidthForDpi(DeviceDpi);
        int available = width - scrollBar - LogicalToDeviceUnits(2);
        int sidePadding = LogicalToDeviceUnits(24);
        int contentWidth = Math.Max(LogicalToDeviceUnits(240), Math.Min(available - sidePadding * 2, LogicalToDeviceUnits(QuestionMaxWidth)));
        int left = Math.Max(sidePadding, (available - contentWidth) / 2);

        _questionList.SuspendLayout();
        _questionList.Padding = new Padding(left, LogicalToDeviceUnits(24), 0, LogicalToDeviceUnits(24));
        int gap = LogicalToDeviceUnits(12);
        foreach (QuestionBlock block in _blocks)
        {
            block.Margin = new Padding(0, 0, 0, gap);
            block.LayoutFor(contentWidth);
        }

        _questionList.ResumeLayout(true);
    }

    private void OnAnswerSelected(QuestionBlock block, string value)
    {
        int id = block.Question.Id;
        bool stored = block.Question.Kind switch
        {
            QuestionKind.Multiple => _session.SetMultipleAnswer(id, value),
            QuestionKind.Short => _session.SetTextAnswer(id, value),
            _ => _session.SelectAnswer(id, value),
        };
        if (!stored)
        {
            // Submitted already (or invalid letter): show the session's truth again.
            block.SetSelected(_session.GetAnswer(block.Question.Id));
            return;
        }

        SetCurrent(block.Index);
        _navigator.Invalidate();
        UpdateHeader();
    }

    private void SetCurrent(int index)
    {
        if (index < 0 || index >= _blocks.Length)
        {
            return;
        }

        if (_currentIndex >= 0 && _currentIndex < _blocks.Length)
        {
            _blocks[_currentIndex].IsCurrent = false;
        }

        _currentIndex = index;
        _blocks[index].IsCurrent = true;
        _navigator.CurrentIndex = index;
    }

    private void ScrollToQuestion(int index)
    {
        if (index < 0 || index >= _blocks.Length)
        {
            return;
        }

        QuestionBlock block = _blocks[index];
        int y = block.Top - _questionList.AutoScrollPosition.Y - _questionList.Padding.Top;
        _questionList.AutoScrollPosition = new Point(0, Math.Max(0, y));
        SetCurrent(index);
    }

    // ---------------- Confirm ----------------

    private void ShowConfirm()
    {
        if (_submitRaised || _multiMonitor || _view != KioskView.Questions)
        {
            return;
        }

        int total = _session.Questions.Count;
        int unanswered = Math.Max(0, total - _session.AnsweredCount);
        _confirmMessage.Text = unanswered > 0
            ? $"Bạn còn {unanswered} câu chưa trả lời. Nộp bài?"
            : $"Bạn đã trả lời {total}/{total} câu. Nộp bài?";

        _confirmLayer.SetBackdrop(CaptureContent());
        _confirmLayer.Visible = true;
        _confirmLayer.BringToFront();
        _confirmBack.Focus();
        UpdateInputEnabled();
    }

    private void HideConfirm()
    {
        if (!_confirmLayer.Visible)
        {
            return;
        }

        _confirmLayer.Visible = false;
        _confirmLayer.SetBackdrop(null);
        UpdateInputEnabled();
    }

    private Bitmap? CaptureContent()
    {
        Size size = _contentHost.ClientSize;
        if (size.Width <= 0 || size.Height <= 0)
        {
            return null;
        }

        Bitmap? bitmap = null;
        try
        {
            bitmap = new Bitmap(size.Width, size.Height);
            _contentHost.DrawToBitmap(bitmap, new Rectangle(Point.Empty, size));
            return bitmap;
        }
        catch (Exception ex) when (ex is ArgumentException or InvalidOperationException or System.Runtime.InteropServices.ExternalException)
        {
            bitmap?.Dispose();
            return null; // ModalLayer falls back to a flat grey backdrop.
        }
    }

    // =====================================================================
    // Building the UI
    // =====================================================================

    private Control BuildBrandStrip()
    {
        var strip = new TableLayoutPanel
        {
            Dock = DockStyle.Top,
            Height = 30,
            BackColor = Theme.Primary,
            ColumnCount = 2,
            RowCount = 1,
            Padding = new Padding(24, 0, 24, 0),
            Margin = Padding.Empty,
        };
        strip.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100f));
        strip.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
        strip.RowStyles.Add(new RowStyle(SizeType.Percent, 100f));

        Label left = Theme.MakeLabel("HYBRID LABMASTER  ·  Hệ thống thi trắc nghiệm", Theme.SmallSemibold, Color.White);
        left.Anchor = AnchorStyles.Left;
        _brandRight.Anchor = AnchorStyles.Right;
        strip.Controls.Add(left, 0, 0);
        strip.Controls.Add(_brandRight, 1, 0);
        return strip;
    }

    private Control BuildHeader()
    {
        var header = new BorderedTable(BorderSides.Bottom, Theme.Border)
        {
            Dock = DockStyle.Top,
            Height = 76,
            BackColor = Theme.Surface,
            ColumnCount = 3,
            RowCount = 1,
            Padding = new Padding(24, 10, 24, 10),
            Margin = Padding.Empty,
        };
        header.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100f));
        header.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
        header.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
        header.RowStyles.Add(new RowStyle(SizeType.Percent, 100f));

        var titleStack = new TableLayoutPanel
        {
            Dock = DockStyle.Fill,
            ColumnCount = 1,
            RowCount = 2,
            Margin = Padding.Empty,
        };
        titleStack.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100f));
        titleStack.RowStyles.Add(new RowStyle(SizeType.Percent, 50f));
        titleStack.RowStyles.Add(new RowStyle(SizeType.Percent, 50f));
        titleStack.Controls.Add(_examTitleLabel, 0, 0);
        titleStack.Controls.Add(_studentLabel, 0, 1);

        _answeredBlock.Margin = new Padding(32, 0, 0, 0);
        TableLayoutPanel timerBlock = BuildStatBlock(_timerCaption, _timerLabel);
        timerBlock.Margin = new Padding(40, 0, 0, 0);

        header.Controls.Add(titleStack, 0, 0);
        header.Controls.Add(_answeredBlock, 1, 0);
        header.Controls.Add(timerBlock, 2, 0);
        return header;
    }

    private static TableLayoutPanel BuildStatBlock(Label caption, Label value)
    {
        var block = new TableLayoutPanel
        {
            AutoSize = true,
            AutoSizeMode = AutoSizeMode.GrowAndShrink,
            ColumnCount = 1,
            Anchor = AnchorStyles.Right,
            Margin = Padding.Empty,
        };
        caption.Anchor = AnchorStyles.Right;
        value.Anchor = AnchorStyles.Right;
        Theme.AddRow(block, caption);
        Theme.AddRow(block, value);
        return block;
    }

    /// <summary>v1.15: dòng thông báo giám sát trên màn hình thông tin trước khi làm bài.</summary>
    public const string ProctoringNotice =
        "Bài kiểm tra được giám sát: khi có vi phạm, màn hình sẽ được chụp lại làm bằng chứng gửi giảng viên.";

    private Control BuildInfoCard()
    {
        BorderedTable card = Theme.MakeCard(480, new Padding(32, 28, 32, 32));

        Theme.AddRow(card, Theme.MakeLabel("Thông tin người làm bài", Theme.Heading2, Theme.Text));
        Label intro = Theme.MakeLabel(
            _prefill != null
                ? $"Thông tin lấy từ lúc bạn vào {Core.AgentTerms.Current.Session} trên máy này.\nKiểm tra lại rồi bấm “Bắt đầu làm bài”. Thông tin không thể thay đổi sau đó."
                : $"Nhập chính xác {Core.AgentTerms.Current.UserCode} và họ tên trước khi bắt đầu.\nThông tin không thể thay đổi sau khi bắt đầu làm bài.",
            Theme.Body, Theme.TextSecondary);
        intro.Margin = new Padding(0, 4, 0, 12);
        Theme.AddRow(card, intro);

        // v1.15 (docs/04 §18): báo trước việc chụp màn hình làm bằng chứng
        Label proctorNotice = Theme.MakeWrappingLabel(ProctoringNotice, Theme.Small, Theme.Warning, 416);
        proctorNotice.Margin = new Padding(0, 0, 0, 20);
        Theme.AddRow(card, proctorNotice);

        var summary = new BorderedTable(BorderSides.All, Theme.Border)
        {
            AutoSize = true,
            AutoSizeMode = AutoSizeMode.GrowAndShrink,
            ColumnCount = 2,
            BackColor = Theme.SurfaceAlt,
            Padding = new Padding(16, 10, 16, 10),
            Anchor = AnchorStyles.Left | AnchorStyles.Right,
            Margin = new Padding(0, 0, 0, 24),
        };
        summary.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
        summary.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100f));
        AddSummaryRow(summary, "Bài thi", _session.Title);
        AddSummaryRow(summary, "Số câu hỏi", $"{_session.Questions.Count} câu");
        AddSummaryRow(summary, "Thời lượng", $"{_session.DurationMinutes} phút");
        Theme.AddRow(card, summary);

        Theme.AddRow(card, Theme.MakeLabel(Core.AgentTerms.Current.UserCodeCap, Theme.BodySemibold, Theme.Text));
        Theme.AddRow(card, _codeBox);
        Label nameLabel = Theme.MakeLabel("Họ và tên", Theme.BodySemibold, Theme.Text);
        nameLabel.Margin = new Padding(0, 16, 0, 0);
        Theme.AddRow(card, nameLabel);
        Theme.AddRow(card, _nameBox);

        _infoError.Margin = new Padding(0, 10, 0, 0);
        _infoError.Visible = false;
        Theme.AddRow(card, _infoError);

        _startButton.MinimumSize = new Size(112, 40);
        _startButton.Anchor = AnchorStyles.Left | AnchorStyles.Right;
        _startButton.Margin = new Padding(0, 24, 0, 0);
        _startButton.Click += OnStartClicked;
        Theme.AddRow(card, _startButton);

        _codeBox.TextChanged += (_, _) => ClearInfoError();
        _nameBox.TextChanged += (_, _) => ClearInfoError();
        return card;
    }

    private static void AddSummaryRow(TableLayoutPanel table, string caption, string value)
    {
        int row = table.RowCount;
        table.RowCount = row + 1;
        table.RowStyles.Add(new RowStyle(SizeType.AutoSize));

        Label c = Theme.MakeLabel(caption, Theme.Body, Theme.TextSecondary);
        c.Margin = new Padding(0, 3, 24, 3);
        Label v = Theme.MakeWrappingLabel(value, Theme.BodySemibold, Theme.Text, 300);
        v.Margin = new Padding(0, 3, 0, 3);
        table.Controls.Add(c, 0, row);
        table.Controls.Add(v, 1, row);
    }

    private void BuildQuestionsView()
    {
        // Navigator column
        var nav = new BorderedTable(BorderSides.Right, Theme.Border)
        {
            Dock = DockStyle.Left,
            Width = 248,
            BackColor = Theme.Surface,
            ColumnCount = 1,
            RowCount = 4,
            Padding = new Padding(20, 20, 16, 16),
            Margin = Padding.Empty,
        };
        nav.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100f));
        nav.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        nav.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        nav.RowStyles.Add(new RowStyle(SizeType.Percent, 100f));
        nav.RowStyles.Add(new RowStyle(SizeType.AutoSize));

        Label navTitle = Theme.MakeLabel("Danh sách câu hỏi", Theme.Heading3, Theme.Text);
        Label navHint = Theme.MakeLabel("Bấm vào số câu để chuyển nhanh.", Theme.Small, Theme.TextSecondary);
        navHint.Margin = new Padding(0, 2, 0, 14);

        _navigator.Location = Point.Empty;
        _navigatorHost.Controls.Add(_navigator);
        _navigatorHost.ClientSizeChanged += (_, _) => _navigator.Width = Math.Max(1, _navigatorHost.ClientSize.Width);
        _navigator.Configure(_blocks.Length, i => _session.IsAnswered(_session.Questions[i].Id));
        _navigator.QuestionClicked += ScrollToQuestion;

        var legend = new NavigatorLegend
        {
            Anchor = AnchorStyles.Left | AnchorStyles.Right,
            Height = 70,
            Margin = new Padding(0, 14, 0, 0),
        };

        nav.Controls.Add(navTitle, 0, 0);
        nav.Controls.Add(navHint, 0, 1);
        nav.Controls.Add(_navigatorHost, 0, 2);
        nav.Controls.Add(legend, 0, 3);

        // Bottom bar
        var bar = new BorderedTable(BorderSides.Top, Theme.Border)
        {
            Dock = DockStyle.Bottom,
            Height = 64,
            BackColor = Theme.Surface,
            ColumnCount = 2,
            RowCount = 1,
            Padding = new Padding(24, 0, 24, 0),
            Margin = Padding.Empty,
        };
        bar.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100f));
        bar.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
        bar.RowStyles.Add(new RowStyle(SizeType.Percent, 100f));

        bool singleChoiceOnly = _session.Questions.All(q => q.Kind is QuestionKind.Single or QuestionKind.TrueFalse);
        Label hint = Theme.MakeLabel(
            singleChoiceOnly
                ? "Chọn một đáp án cho mỗi câu. Có thể đổi đáp án bất kỳ lúc nào trước khi nộp bài."
                : "Trả lời từng câu theo hướng dẫn. Có thể đổi đáp án bất kỳ lúc nào trước khi nộp bài.",
            Theme.Body, Theme.TextSecondary);
        hint.Anchor = AnchorStyles.Left;
        _submitButton.MinimumSize = new Size(140, 40);
        _submitButton.Anchor = AnchorStyles.Right;
        _submitButton.Click += (_, _) => ShowConfirm();
        bar.Controls.Add(hint, 0, 0);
        bar.Controls.Add(_submitButton, 1, 0);

        // Question list
        _questionList.SuspendLayout();
        foreach (QuestionBlock block in _blocks)
        {
            block.AnswerSelected += OnAnswerSelected;
            block.BlockActivated += b => SetCurrent(b.Index);
            _questionList.Controls.Add(block);
        }

        _questionList.ResumeLayout(false);
        _questionList.Resize += (_, _) => LayoutQuestions();

        // Fill first, then Left, then Bottom: the bottom bar is docked first and spans the full width.
        _questionsView.Controls.Add(_questionList);
        _questionsView.Controls.Add(nav);
        _questionsView.Controls.Add(bar);
    }

    private Control BuildSubmittingCard()
    {
        BorderedTable card = Theme.MakeCard(440, new Padding(40, 36, 40, 36));
        Label title = Theme.MakeLabel("Đang nộp bài...", Theme.Heading2, Theme.Text);
        title.Anchor = AnchorStyles.None;
        Label body = Theme.MakeLabel(
            "Bài làm đang được gửi tới máy chủ.\nVui lòng không tắt máy và chờ trong giây lát.",
            Theme.Body, Theme.TextSecondary);
        body.TextAlign = ContentAlignment.TopCenter;
        body.Anchor = AnchorStyles.None;
        body.Margin = new Padding(0, 8, 0, 24);
        var progress = new ProgressBar
        {
            Style = ProgressBarStyle.Marquee,
            MarqueeAnimationSpeed = 30,
            Size = new Size(320, 6),
            Anchor = AnchorStyles.Left | AnchorStyles.Right,
            Margin = Padding.Empty,
        };

        Theme.AddRow(card, title);
        Theme.AddRow(card, body);
        Theme.AddRow(card, progress);
        return card;
    }

    private Control BuildResultCard()
    {
        BorderedTable card = Theme.MakeCard(440, new Padding(40, 32, 40, 28));
        var glyph = new GlyphIcon(GlyphKind.Check, Theme.Success, Color.White, 48)
        {
            Anchor = AnchorStyles.None,
            Margin = new Padding(0, 0, 0, 16),
        };
        _resultTitle.Anchor = AnchorStyles.None;
        _scoreLabel.Anchor = AnchorStyles.None;
        _scoreLabel.Margin = new Padding(0, 16, 0, 0);
        _correctLabel.Anchor = AnchorStyles.None;
        _correctLabel.TextAlign = ContentAlignment.TopCenter;
        _correctLabel.Margin = new Padding(0, 4, 0, 0);
        _resultCountdown.Anchor = AnchorStyles.None;

        Theme.AddRow(card, glyph);
        Theme.AddRow(card, _resultTitle);
        Theme.AddRow(card, _scoreLabel);
        Theme.AddRow(card, _correctLabel);
        Theme.AddRow(card, Theme.MakeDivider(Theme.Border, new Padding(0, 24, 0, 16)));
        Theme.AddRow(card, _resultCountdown);
        return card;
    }

    private Control BuildNoAckCard()
    {
        BorderedTable card = Theme.MakeCard(480, new Padding(40, 32, 40, 28));
        var glyph = new GlyphIcon(GlyphKind.Warning, Theme.Warning, Color.White, 44)
        {
            Anchor = AnchorStyles.None,
            Margin = new Padding(0, 0, 0, 16),
        };
        Label title = Theme.MakeLabel($"Chưa nhận được xác nhận – báo {Core.AgentTerms.Current.Manager}", Theme.Heading2, Theme.Text);
        title.Anchor = AnchorStyles.None;
        Label body = Theme.MakeLabel(
            $"Máy chủ chưa xác nhận đã nhận bài làm. Bài làm vẫn được lưu trên máy\nvà sẽ được gửi lại khi kết nối ổn định. Hãy báo cho {Core.AgentTerms.Current.Manager} coi thi.",
            Theme.Body, Theme.TextSecondary);
        body.TextAlign = ContentAlignment.TopCenter;
        body.Anchor = AnchorStyles.None;
        body.Margin = new Padding(0, 8, 0, 0);
        _noAckCountdown.Anchor = AnchorStyles.None;

        Theme.AddRow(card, glyph);
        Theme.AddRow(card, title);
        Theme.AddRow(card, body);
        Theme.AddRow(card, Theme.MakeDivider(Theme.Border, new Padding(0, 24, 0, 16)));
        Theme.AddRow(card, _noAckCountdown);
        return card;
    }

    private Control BuildConfirmCard()
    {
        BorderedTable card = Theme.MakeCard(460, new Padding(28, 24, 28, 24));
        Theme.AddRow(card, Theme.MakeLabel("Xác nhận nộp bài", Theme.Heading2, Theme.Text));
        _confirmMessage.Margin = new Padding(0, 12, 0, 4);
        Theme.AddRow(card, _confirmMessage);
        Label note = Theme.MakeLabel("Sau khi nộp, bạn không thể sửa bài làm.", Theme.Body, Theme.TextSecondary);
        note.Margin = new Padding(0, 0, 0, 24);
        Theme.AddRow(card, note);

        var buttons = new FlowLayoutPanel
        {
            AutoSize = true,
            AutoSizeMode = AutoSizeMode.GrowAndShrink,
            FlowDirection = FlowDirection.RightToLeft,
            WrapContents = false,
            Anchor = AnchorStyles.Right,
            Margin = Padding.Empty,
        };
        _confirmSubmit.Margin = new Padding(8, 0, 0, 0);
        _confirmSubmit.Click += (_, _) => RaiseSubmit(autoSubmitted: false);
        _confirmBack.Click += (_, _) => HideConfirm();
        buttons.Controls.Add(_confirmSubmit);
        buttons.Controls.Add(_confirmBack);
        Theme.AddRow(card, buttons);
        return card;
    }

    private Control BuildMultiMonitorContent()
    {
        var stack = new TableLayoutPanel
        {
            AutoSize = true,
            AutoSizeMode = AutoSizeMode.GrowAndShrink,
            ColumnCount = 1,
            BackColor = Theme.Danger,
            Margin = Padding.Empty,
        };
        stack.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));

        var glyph = new GlyphIcon(GlyphKind.Warning, Color.White, Theme.Danger, 56)
        {
            Anchor = AnchorStyles.None,
            Margin = new Padding(0, 0, 0, 24),
        };
        Label title = Theme.MakeWrappingLabel(
            "Phát hiện nhiều màn hình – hãy rút màn hình phụ để tiếp tục",
            Theme.Heading1, Color.White, 900);
        title.TextAlign = ContentAlignment.TopCenter;
        title.Anchor = AnchorStyles.None;
        Label body = Theme.MakeLabel(
            $"Bài làm của bạn vẫn được giữ nguyên. Đề thi sẽ hiển thị lại ngay khi máy chỉ còn một màn hình.\nSự việc đã được ghi nhận và gửi tới {Core.AgentTerms.Current.Manager} coi thi.",
            Theme.BodyLarge, Theme.DangerOnRed);
        body.TextAlign = ContentAlignment.TopCenter;
        body.Anchor = AnchorStyles.None;
        body.Margin = new Padding(0, 12, 0, 0);

        Theme.AddRow(stack, glyph);
        Theme.AddRow(stack, title);
        Theme.AddRow(stack, body);
        return stack;
    }
}
