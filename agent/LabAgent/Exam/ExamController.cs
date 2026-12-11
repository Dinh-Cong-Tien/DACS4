using LabAgent.Core;
using LabAgent.Logging;
using LabAgent.Net;
using LabAgent.Security;
using LabAgent.UI;

namespace LabAgent.Exam;

/// <summary>
/// Exam flow (task 5.4, docs/01 0x0020–0x0024, docs/04 §3): owns the <see cref="ExamSession"/>, the Kiosk /
/// VM-notice forms, multi-monitor surveillance, submission / resend rules, orphan sessions and the offline
/// violation queue. UI thread only (the controller posts every exam packet here). The time-based decisions live in
/// the unit-tested <see cref="AckWaitTracker"/>, <see cref="OrphanWatch"/> and <see cref="ViolationQueue"/>.
/// </summary>
internal sealed class ExamController : IDisposable
{
    /// <summary>
    /// Upper bound for waiting on the startup WMI VM check before handling a START_EXAM (docs/04 §9). WMI that
    /// hangs longer is treated like a WMI error: "not a VM" (the exam must not be blocked forever).
    /// </summary>
    public static readonly TimeSpan VmCheckMaxWait = TimeSpan.FromSeconds(15);

    private readonly AgentState _state;
    private readonly AgentClient _client;
    private readonly AntiCheatDetector _detector;
    private readonly DisplayMonitor _display;
    private readonly SynchronizationContext _ui;
    private readonly string _machineName;
    private readonly System.Windows.Forms.Timer _tick = new() { Interval = 500 };

    private readonly OrphanWatch _sessionOrphan = new();
    private readonly OrphanWatch _vmOrphan = new();
    private readonly AckWaitTracker _ack = new();
    private readonly ViolationQueue _violations = new();
    private readonly EvidenceService _evidence; // v1.15: screenshots for WARN violations / CAPTURE_EVIDENCE

    // VM_DETECTED: reported = sent successfully; inFlight = being sent or queued (never sent twice per examId)
    private readonly HashSet<int> _vmReportedExamIds = new();
    private readonly HashSet<int> _vmInFlightExamIds = new();

    private ExamSession? _session;
    private ExamKioskForm? _kiosk;
    private VmNoticeForm? _vmForm;
    private int? _vmExamId;
    private int _connectionId;
    private bool _overlayShown;
    private bool _disposed;

    // START_EXAM received before the startup WMI VM check finished (docs/04 §9): only the newest one is kept.
    private StartExamPayload? _deferredStart;
    private int _deferredConnectionId;
    private bool _vmWaitScheduled;
    private bool _vmWaitExpired;

    public ExamController(AgentState state, AgentClient client, AntiCheatDetector detector, DisplayMonitor display,
        SynchronizationContext uiContext, string machineName)
    {
        _state = state;
        _client = client;
        _detector = detector;
        _display = display;
        _ui = uiContext;
        _machineName = machineName;
        _evidence = new EvidenceService(new ScreenEvidenceCapture(), (op, payload) => _client.SendAsync(op, payload));
        _display.ScreenCountChanged += OnScreenCountChanged;
        _tick.Tick += (_, _) => OnTick();
        _tick.Start();
    }

    public bool IsKioskOpen => _kiosk is { IsDisposed: false };

    /// <summary>
    /// v1.8: the user admitted to the session on this machine (UI thread), used to prefill the Kiosk's code + name.
    /// Null / returning null → manual entry.
    /// </summary>
    public Func<Core.StudentIdentity?>? StudentPrefill { get; set; }

    private bool IsVmNoticeOpen => _vmForm is { IsDisposed: false };

    // =====================================================================
    // Connection lifecycle
    // =====================================================================

    /// <summary>Handshake accepted on connection <paramref name="connectionId"/>.</summary>
    public void OnConnected(int connectionId)
    {
        _connectionId = connectionId;
        _sessionOrphan.Disarm();
        _vmOrphan.Disarm();

        FlushViolations();

        // VM notice: closed if the server does not confirm the exam within 5 s (it ended while we were offline).
        if (IsVmNoticeOpen)
        {
            _vmOrphan.Arm();
        }

        if (_session == null)
        {
            return;
        }

        _session.OnNewConnection();
        if (_session.State == SubmitState.Done)
        {
            return;
        }

        // Each reconnect: a submission still waiting is re-sent once (the server answers DUPLICATE if stored).
        if (_session.State is SubmitState.PendingSubmit or SubmitState.WaitingResult)
        {
            TrySendSubmit("reconnected with a pending submission");
            if (_ack.IsTracking)
            {
                _ack.Restart();
            }
        }

        _sessionOrphan.Arm(); // 5 s without START_EXAM / END_EXAM for this session → orphan
    }

    // =====================================================================
    // Packets
    // =====================================================================

    public void OnStartExam(StartExamPayload payload)
    {
        Task<bool> vm = _detector.IsVmTask;
        if (!vm.IsCompleted && !_vmWaitExpired)
        {
            DeferUntilVmCheck(payload, vm);
            return;
        }

        ProcessStartExam(payload, vm.IsCompletedSuccessfully && vm.Result);
    }

    public void OnEndExam(EndExamPayload payload)
    {
        if (_deferredStart?.ExamId == payload.ExamId)
        {
            Log.Info($"END_EXAM {payload.ExamId}: deferred START_EXAM (waiting for the VM check) discarded");
            _deferredStart = null;
        }

        if (IsVmNoticeOpen && (_vmExamId == null || _vmExamId == payload.ExamId))
        {
            Log.Info($"END_EXAM {payload.ExamId}: closing VM notice (no submission from a VM)");
            CloseVmNotice();
        }

        if (_session == null || _session.ExamId != payload.ExamId)
        {
            Log.Info($"END_EXAM {payload.ExamId}: no session for this exam, ignored");
            return;
        }

        _sessionOrphan.Disarm();
        switch (_session.State)
        {
            case SubmitState.Answering:
                AutoSubmit("END_EXAM");
                break;
            case SubmitState.PendingSubmit:
            case SubmitState.WaitingResult:
                TrySendSubmit("END_EXAM"); // no-op if already sent on this connection
                if (IsKioskOpen && !_ack.IsTracking)
                {
                    _ack.Start();
                }

                break;
        }
    }

    public void OnExamResult(ExamResultPayload payload)
    {
        if (_session == null || _session.ExamId != payload.ExamId)
        {
            Log.Info($"EXAM_RESULT for exam {payload.ExamId} without a matching session: ignored");
            return;
        }

        if (_session.State == SubmitState.Done)
        {
            Log.Info($"EXAM_RESULT {payload.Status} for exam {payload.ExamId} already done: ignored");
            return;
        }

        _session.MarkDone();
        _ack.Stop();
        _sessionOrphan.Disarm();
        Log.Info($"EXAM_RESULT exam {payload.ExamId}: {payload.Status}, score {payload.Score?.ToString(System.Globalization.CultureInfo.InvariantCulture) ?? "-"}");

        if (!IsKioskOpen)
        {
            // Silent / orphan submission: just forget the session.
            _session = null;
            return;
        }

        int total = _session.Questions.Count;
        if (payload.Status == ExamResultPayload.Accepted && payload.Score is { } score)
        {
            // v1.9: trọng số điểm khác nhau → không suy ra được số câu đúng (-1 = chỉ hiện điểm)
            int correct = _session.HasUniformPoints ? ExamSession.CorrectCountFromScore(score, total) : -1;
            _kiosk!.ShowResult(score, correct, total);
        }
        else if (payload.Status == ExamResultPayload.Duplicate)
        {
            _kiosk!.ShowResultWithoutScore("Bài thi đã được nộp", "Máy chủ đã nhận bài làm của bạn trước đó.");
        }
        else
        {
            _kiosk!.ShowResultWithoutScore($"{Core.AgentTerms.Current.ExamCap} đã kết thúc", $"Máy chủ không còn nhận bài cho {Core.AgentTerms.Current.Exam} này. Vui lòng báo {Core.AgentTerms.Current.Manager}.");
        }
    }

    /// <summary>
    /// v1.15 <c>CAPTURE_EVIDENCE</c> (UI thread): only while this machine sits exam <c>examId</c> in the Kiosk → one
    /// MANUAL screenshot (<c>eventId = requestId</c>) on a background task. Otherwise ignored.
    /// </summary>
    public void OnCaptureEvidence(CaptureEvidenceRequest payload)
    {
        int? active = _session != null && _state.IsKioskModeActive ? _session.ExamId : null;
        _evidence.OnCaptureRequest(active, payload);
    }

    /// <summary>Fail-safe (UI thread): close the Kiosk but KEEP the session (answers + running clock).</summary>
    public void OnFailSafe()
    {
        if (IsKioskOpen)
        {
            CloseKioskForm();
            Log.Warn("Fail-safe closed the exam Kiosk; answers kept in ExamSession");
        }
    }

    public void Dispose()
    {
        _disposed = true;
        _display.ScreenCountChanged -= OnScreenCountChanged;
        _tick.Dispose();
        CloseKioskForm();
        _vmForm?.CloseByServer();
    }

    // =====================================================================
    // START_EXAM handling (after the VM check)
    // =====================================================================

    /// <summary>
    /// The startup WMI check has not finished: never decide "not a VM" too early (a VM agent restarted mid-exam would
    /// otherwise see the questions). Keep only the newest START_EXAM (a re-sent one replaces it, so the Kiosk opens
    /// once) and continue on the UI thread when WMI is done (or after <see cref="VmCheckMaxWait"/>).
    /// The UI thread is never blocked.
    /// </summary>
    private void DeferUntilVmCheck(StartExamPayload payload, Task<bool> vm)
    {
        _deferredStart = payload;
        _deferredConnectionId = _connectionId;
        _sessionOrphan.Disarm(); // a START_EXAM did arrive for this connection
        if (_vmWaitScheduled)
        {
            Log.Info($"START_EXAM {payload.ExamId} re-sent while waiting for the VM check: replaces the deferred one");
            return;
        }

        _vmWaitScheduled = true;
        Log.Info($"START_EXAM {payload.ExamId} deferred: VM check (WMI) still running");
        _ = WaitForVmCheckAsync(vm);
    }

    private async Task WaitForVmCheckAsync(Task<bool> vm)
    {
        try
        {
            await Task.WhenAny(vm, Task.Delay(VmCheckMaxWait)).ConfigureAwait(false);
        }
        catch (Exception ex)
        {
            Log.Warn("Waiting for the VM check failed", ex);
        }

        _ui.Post(_ =>
        {
            try
            {
                OnVmCheckReady(vm);
            }
            catch (Exception ex)
            {
                Log.Error("Deferred START_EXAM handling failed", ex);
            }
        }, null);
    }

    private void OnVmCheckReady(Task<bool> vm)
    {
        _vmWaitScheduled = false;
        if (_disposed)
        {
            return;
        }

        if (!vm.IsCompleted)
        {
            _vmWaitExpired = true;
            Log.Warn($"VM check still running after {VmCheckMaxWait.TotalSeconds:0}s: treated as a physical machine (like a WMI error)");
        }

        StartExamPayload? payload = _deferredStart;
        _deferredStart = null;
        if (payload == null)
        {
            return;
        }

        if (_deferredConnectionId != _connectionId || !_client.IsReady || _client.ConnectionId != _connectionId)
        {
            // The connection that carried it is gone; the server re-sends START_EXAM after reconnecting.
            Log.Info($"Deferred START_EXAM {payload.ExamId} dropped: connection changed");
            return;
        }

        ProcessStartExam(payload, vm.IsCompletedSuccessfully && vm.Result);
    }

    private void ProcessStartExam(StartExamPayload payload, bool isVm)
    {
        // v1.8.9: làm bài qua Remote Desktop (người khác ngồi máy khác điều khiển) → xử lý như máy ảo
        bool rdp = IsRemoteDesktopSession?.Invoke() ?? SystemInformation.TerminalServerSession;
        if (isVm || rdp)
        {
            HandleVm(payload, isVm ? "Virtual machine detected (WMI Win32_ComputerSystem)" : "Remote Desktop session – bài thi phải làm trực tiếp trên máy");
            return;
        }

        if (_session != null && _session.ExamId != payload.ExamId)
        {
            // Only one ACTIVE/ENDING exam per room: the old one is certainly over.
            Log.Warn($"START_EXAM {payload.ExamId} replaces held session of exam {_session.ExamId}: old session dropped");
            DropSession();
        }

        if (_session == null)
        {
            if (payload.RemainingSeconds <= 0)
            {
                Log.Info($"START_EXAM {payload.ExamId} with remainingSeconds=0 and no session: ignored");
                _state.ApplyState(); // a just-dropped session may have closed the Kiosk: unhook / apply PendingLock
                return;
            }

            _session = ExamSession.FromStartExam(payload);
            Log.Info($"Exam {payload.ExamId} '{payload.Title}' started: {_session.Questions.Count} questions, {payload.RemainingSeconds}s left");
        }
        else
        {
            _session.UpdateRemaining(payload.RemainingSeconds);
            Log.Info($"START_EXAM {payload.ExamId} re-sent: answers kept, clock re-synced to {payload.RemainingSeconds}s (state {_session.State})");
        }

        _sessionOrphan.Disarm();
        int screenCount = DisplayMonitor.CurrentScreenCount();

        switch (_session.State)
        {
            case SubmitState.Done:
                Log.Info($"START_EXAM {payload.ExamId} for an exam already graded: ignored");
                return;

            case SubmitState.Answering:
                if (payload.RemainingSeconds <= 0)
                {
                    AutoSubmit("START_EXAM remainingSeconds=0");
                    return;
                }

                EnterKiosk(screenCount);
                return;

            default: // PendingSubmit / WaitingResult: never reopen the questions, show "Đang nộp bài..."
                EnterKiosk(screenCount);
                TrySendSubmit("START_EXAM for a submitted exam");
                _ack.Start();
                return;
        }
    }

    // =====================================================================
    // Kiosk
    // =====================================================================

    private void EnterKiosk(int screenCount)
    {
        ExamSession session = _session!;
        _state.IsKioskModeActive = true;
        _state.IsScreenLocked = false;   // the server owns the lock intent; it re-sends LOCK_MACHINE after the exam
        _state.PendingLock = null;

        bool built = !IsKioskOpen;
        if (built)
        {
            Core.StudentIdentity? prefill = session.HasStudentInfo ? null : StudentPrefill?.Invoke();
            _kiosk = new ExamKioskForm(session, _machineName, prefill);
            if (prefill != null)
            {
                Log.Info($"Kiosk: student info prefilled from the session ({prefill.Code})");
            }

            _kiosk.SubmitRequested += OnKioskSubmit;
            _kiosk.FocusLost += () => SendViolation(ExamViolation.FocusLost, FocusLostDetails(ProbeForegroundProcess()));
            _kiosk.KeyboardLockChanged += locked =>
            {
                // v1.8.9: màn hình câu hỏi chỉ dùng chuột; v1.9: đề có câu SHORT → vẫn gõ được (phím tắt vẫn bị chặn)
                _state.ExamKeyboardLocked = session.ShouldLockKeyboard(locked);
                _state.UpdateHook();
            };
            _kiosk.ResultDisplayFinished += () => CloseKiosk("result shown");
            _kiosk.NoAckDisplayFinished += () => CloseKiosk("no EXAM_RESULT acknowledgement");
            _kiosk.Show();
            _kioskOpenedAt = Core.MonotonicClock.Now; // v1.8.9: mốc gộp các chương trình bị tắt lúc phát đề
            // khôi phục bài đang làm → vào thẳng màn hình câu hỏi (v1.9: không khóa khi đề có câu SHORT)
            _state.ExamKeyboardLocked = session.ShouldLockKeyboard(_kiosk.IsPastStudentInfo);
            Log.Info($"Kiosk opened for exam {session.ExamId} (state {session.State})");
        }

        if (built)
        {
            // Built while a lock screen may already have had the hook installed: Windows can silently drop a hook
            // whose callback timed out during the build, so replace it (no-op when not installed yet).
            _state.RefreshHook();
        }

        _state.ApplyState(); // closes LockScreen / hides broadcast, installs the hook

        if (!_display.IsMonitoring || _display.ExamId != session.ExamId)
        {
            _display.StartMonitoring(session.ExamId);
        }

        ApplyScreenCount(screenCount);
        _kiosk!.Activate();
    }

    private void OnKioskSubmit(bool autoSubmitted)
    {
        if (_session == null)
        {
            return;
        }

        if (_session.BeginSubmit(autoSubmitted))
        {
            Log.Info($"Exam {_session.ExamId} submitted by {(autoSubmitted ? "timeout (auto)" : "student")}");
            _kiosk?.ShowSubmitting();
            TrySendSubmit(autoSubmitted ? "time up" : "student submit");
            _ack.Start();
        }
        else if (_session.State != SubmitState.Answering)
        {
            _kiosk?.ShowSubmitting();
        }
    }

    private void CloseKiosk(string reason)
    {
        CloseKioskForm();
        _state.IsKioskModeActive = false; _state.ExamKeyboardLocked = false;
        if (_session?.State == SubmitState.Done)
        {
            _session = null;
        }

        Log.Info($"Kiosk closed: {reason}");
        _state.ApplyState(); // PendingLock → lock again; BroadcastRequested → lecture; otherwise unhook
    }

    private void CloseKioskForm()
    {
        _display.StopMonitoring();
        _overlayShown = false; // form state only; the reported state lives in ExamSession (docs/04 §10)
        _ack.Stop();
        if (_kiosk != null)
        {
            ExamKioskForm kiosk = _kiosk;
            _kiosk = null;
            if (!kiosk.IsDisposed)
            {
                kiosk.ForceClose();
            }
        }
    }

    private void DropSession()
    {
        if (IsKioskOpen)
        {
            CloseKioskForm();
            _state.IsKioskModeActive = false; _state.ExamKeyboardLocked = false;
        }

        _session = null;
    }

    // =====================================================================
    // Submission
    // =====================================================================

    /// <summary>Time up / END_EXAM / remainingSeconds=0: auto-submit; silently (no Kiosk) when the Kiosk is not open.</summary>
    private void AutoSubmit(string reason)
    {
        if (_session == null || !_session.BeginSubmit(autoSubmitted: true))
        {
            return;
        }

        Log.Info($"Exam {_session.ExamId} auto-submitted ({reason}){(IsKioskOpen ? string.Empty : " in the background")}");
        if (IsKioskOpen)
        {
            _kiosk!.ShowSubmitting();
            _ack.Start();
        }

        TrySendSubmit(reason);
    }

    /// <summary>
    /// Sends SUBMIT_EXAM if the submission still needs to go out on THIS connection (max once per connection),
    /// or unconditionally once when <paramref name="force"/> (10 s without EXAM_RESULT while connected).
    /// Offline → the submission stays pending for the next connection.
    /// </summary>
    private void TrySendSubmit(string reason, bool force = false)
    {
        ExamSession? session = _session;
        if (session == null || session.State is SubmitState.Answering or SubmitState.Done)
        {
            return;
        }

        if (!force && !session.NeedsSubmitOnThisConnection)
        {
            return;
        }

        if (!_client.IsReady || _client.ConnectionId != _connectionId)
        {
            Log.Info($"SUBMIT_EXAM for exam {session.ExamId} kept pending ({reason}): not connected");
            return;
        }

        byte[] body = ExamJson.SerializeSubmit(session.BuildSubmitPayload(_machineName));
        session.MarkSubmitSent();
        _client.Post(Opcodes.SubmitExam, body);
        Log.Info($"SUBMIT_EXAM sent for exam {session.ExamId} ({reason}{(force ? ", forced resend" : string.Empty)}), " +
                 $"{session.AnsweredCount}/{session.Questions.Count} answered, auto={session.AutoSubmitted}");
    }

    private void OnSessionOrphanTimeout()
    {
        if (_session == null || !_client.IsReady || _client.ConnectionId != _connectionId)
        {
            return;
        }

        Log.Warn($"Orphan exam session {_session.ExamId}: no START_EXAM/END_EXAM within 5s of the handshake → background submit");
        if (_session.State == SubmitState.Answering)
        {
            AutoSubmit("orphan session");
        }
        else
        {
            TrySendSubmit("orphan session");
        }
    }

    private void OnTick()
    {
        if (_disposed)
        {
            return;
        }

        // VM notice whose exam was not confirmed within 5 s of a reconnect (exam ended while offline).
        if (_vmOrphan.PollDue() && IsVmNoticeOpen && _client.IsReady && _client.ConnectionId == _connectionId)
        {
            Log.Info($"VM notice for exam {_vmExamId} closed: no START_EXAM/END_EXAM within 5s of the handshake");
            CloseVmNotice();
        }

        if (_sessionOrphan.PollDue())
        {
            OnSessionOrphanTimeout();
        }

        ExamSession? session = _session;
        if (session == null)
        {
            return;
        }

        // The clock lives in ExamSession: time up while the Kiosk is closed (e.g. after a Fail-safe) → background submit.
        if (session.State == SubmitState.Answering && session.IsTimeUp && !IsKioskOpen)
        {
            AutoSubmit("time up while the Kiosk was closed");
        }

        if (!IsKioskOpen)
        {
            return;
        }

        bool counting = _client.IsReady && session.State == SubmitState.WaitingResult;
        switch (_ack.Tick(counting))
        {
            case AckAction.ForceResend:
                TrySendSubmit("no EXAM_RESULT after 10s", force: true);
                break;
            case AckAction.GiveUp:
                Log.Warn($"No EXAM_RESULT for exam {session.ExamId} after resend: showing no-ack screen, Kiosk will close (submission kept)");
                _kiosk!.ShowNoAck();
                break;
        }
    }

    // =====================================================================
    // Anti-cheat
    // =====================================================================

    /// <summary>v1.8.9: thay được trong test (mặc định SystemInformation.TerminalServerSession).</summary>
    public Func<bool>? IsRemoteDesktopSession { get; set; }

    private void HandleVm(StartExamPayload payload, string details = "Virtual machine detected (WMI Win32_ComputerSystem)")
    {
        _vmExamId = payload.ExamId;
        _vmOrphan.Disarm();
        if (!IsVmNoticeOpen)
        {
            _vmForm = new VmNoticeForm(payload.Title);
            _vmForm.Show(); // ordinary window: not TopMost, no hook, Kiosk stays inactive
        }

        // Max once per examId: "reported" only after a successful send; in flight / queued is not re-sent.
        if (!_vmReportedExamIds.Contains(payload.ExamId) && _vmInFlightExamIds.Add(payload.ExamId))
        {
            Log.Warn($"START_EXAM {payload.ExamId} on a virtual machine: exam not shown, reporting VM_DETECTED");
            SendViolation(ExamViolation.VmDetected, details, payload.ExamId);
        }
    }

    private void CloseVmNotice()
    {
        _vmForm?.CloseByServer();
        _vmForm = null;
        _vmExamId = null;
        _vmOrphan.Disarm();
    }

    private void OnScreenCountChanged(int count)
    {
        if (IsKioskOpen)
        {
            ApplyScreenCount(count);
        }
    }

    private void ApplyScreenCount(int count)
    {
        bool multi = count > 1;
        ExamSession? session = _session;
        if (session != null)
        {
            if (multi && !session.MultiMonitorReported)
            {
                session.MultiMonitorReported = true; // once per 1 → >1 transition, per exam
                SendViolation(ExamViolation.MultiMonitor, $"Screens={count}");
            }
            else if (!multi)
            {
                session.MultiMonitorReported = false;
            }
        }

        if (multi != _overlayShown)
        {
            _overlayShown = multi;
            _kiosk?.ShowMultiMonitorOverlay(multi);
        }
    }

    // =====================================================================
    // Violations (queued while offline, flushed after the next HANDSHAKE_RESP)
    // =====================================================================

    // ------------------------------------------------------------------ v1.8.9: công cụ bị tắt trong giờ thi

    /// <summary>Gộp các tiến trình bị tắt trong 5 s đầu (đang mở sẵn khi phát đề) thành 1 vi phạm – tránh còi dồn dập.</summary>
    public static readonly TimeSpan ToolSweepWindow = TimeSpan.FromSeconds(5);

    private DateTime _kioskOpenedAt = DateTime.MinValue;
    private readonly List<string> _sweptTools = new();
    private System.Windows.Forms.Timer? _sweepFlush;

    /// <summary>
    /// UI thread. Bộ quét khóa ứng dụng vừa tắt (KILLED) hoặc không tắt được (FAILED) một tiến trình khi đang thi →
    /// vi phạm TOOL_BLOCKED (còi cho giảng viên). Tiến trình đang mở sẵn lúc phát đề gộp thành 1 vi phạm; mở MỚI trong
    /// giờ thi / không tắt được → báo ngay từng cái.
    /// </summary>
    public void ReportToolBlocked(string processName, string action, string? error)
    {
        if (!_state.IsKioskModeActive || _session == null)
        {
            return;
        }

        if (action != "KILLED")
        {
            SendViolation(ExamViolation.ToolBlocked, $"KHÔNG tắt được {processName} ({error ?? "lỗi"}) – có thể chạy bằng quyền quản trị, cần kiểm tra máy ngay");
            return;
        }

        if (Core.MonotonicClock.Now - _kioskOpenedAt <= ToolSweepWindow)
        {
            if (!_sweptTools.Contains(processName, StringComparer.OrdinalIgnoreCase))
            {
                _sweptTools.Add(processName);
            }

            if (_sweepFlush == null)
            {
                _sweepFlush = new System.Windows.Forms.Timer { Interval = (int)ToolSweepWindow.TotalMilliseconds };
                _sweepFlush.Tick += (_, _) => FlushToolSweep();
                _sweepFlush.Start();
            }

            return;
        }

        SendViolation(ExamViolation.ToolBlocked, $"Mở {processName} trong giờ thi – đã tắt ngay");
    }

    /// <summary>
    /// UI thread. v1.12 (docs/01 0x00A0): cắm ổ nhớ / điện thoại / USB mạng khi đang thi (Kiosk) → vi phạm USB_DEVICE
    /// (<c>details</c> = lớp + tên). Lớp khác hoặc không ở Kiosk → bỏ qua.
    /// </summary>
    public void ReportUsbDevice(string deviceClass, string name)
    {
        if (!_state.IsKioskModeActive || _session == null || !Monitoring.UsbClassifier.IsExamViolation(deviceClass))
        {
            return;
        }

        SendViolation(ExamViolation.UsbDevice, UsbViolationDetails(deviceClass, name));
    }

    /// <summary>Pure: "STORAGE: SanDisk Cruzer Blade USB Device".</summary>
    public static string UsbViolationDetails(string deviceClass, string name) => $"{deviceClass}: {name}";

    private void FlushToolSweep()
    {
        _sweepFlush?.Stop();
        _sweepFlush?.Dispose();
        _sweepFlush = null;
        if (_sweptTools.Count > 0 && _state.IsKioskModeActive)
        {
            SendViolation(ExamViolation.ToolBlocked, ToolSweepDetails(_sweptTools), severity: EvidencePayload.SeverityInfo);
        }

        _sweptTools.Clear();
    }

    /// <summary>Pure: "Khi phát đề đã tắt N chương trình đang chạy: a, b, …" (first 15 names).</summary>
    public static string ToolSweepDetails(IReadOnlyList<string> tools)
    {
        string list = string.Join(", ", tools.Take(15)) + (tools.Count > 15 ? $" … (+{tools.Count - 15})" : string.Empty);
        return $"Khi phát đề đã tắt {tools.Count} chương trình đang chạy: {list}";
    }

    /// <summary>
    /// Pure (v1.15): WARN → new <c>eventId</c> ("e-" + 8 hex) so the evidence screenshot can be linked; INFO (the
    /// start-of-exam sweep, never scored, never captured) → no eventId.
    /// </summary>
    public static ExamViolation BuildViolation(int examId, string type, string details, string severity = EvidencePayload.SeverityWarn)
        => new(examId, type, details,
            severity == EvidencePayload.SeverityWarn ? EvidencePayload.NewEventId() : null, severity);

    /// <summary>Pure: the start-of-exam sweep violation (TOOL_BLOCKED, INFO).</summary>
    public static ExamViolation BuildSweepViolation(int examId, IReadOnlyList<string> tools)
        => BuildViolation(examId, ExamViolation.ToolBlocked, ToolSweepDetails(tools), EvidencePayload.SeverityInfo);

    /// <summary>v1.15: chi tiết FOCUS_LOST tiếng Việt kèm tên tiến trình đang chen lên (nếu đọc được).</summary>
    internal static string FocusLostDetails(string? process) =>
        string.IsNullOrWhiteSpace(process)
            ? "Chuyển sang cửa sổ khác ngoài bài thi"
            : $"Chuyển sang cửa sổ khác ngoài bài thi: {process}";

    private static string? ProbeForegroundProcess()
    {
        try
        {
            return new Monitoring.ActivityProbe().Sample().ActiveApp?.Process;
        }
        catch (Exception ex) when (ex is not OutOfMemoryException)
        {
            Log.Debug("FOCUS_LOST: foreground probe failed: " + ex.Message);
            return null;
        }
    }

    private void SendViolation(string type, string details, int? examId = null, string severity = EvidencePayload.SeverityWarn)
    {
        int? id = examId ?? _session?.ExamId;
        if (id == null)
        {
            return;
        }

        ExamViolation violation = BuildViolation(id.Value, type, details, severity);
        Task sent;
        if (!_client.IsReady)
        {
            Enqueue(violation);
            sent = Task.CompletedTask;
        }
        else
        {
            sent = SendViolationAsync(violation);
        }

        // v1.15: screenshot on the thread pool, sent after the violation (or queued with it while offline)
        _evidence.OnViolation(violation, sent);
    }

    /// <summary>Started on the UI thread; the continuation resumes there (WindowsFormsSynchronizationContext).</summary>
    private async Task SendViolationAsync(ExamViolation violation)
    {
        bool sent = false;
        try
        {
            sent = await _client.SendAsync(Opcodes.ExamViolation, ProtocolJson.Serialize(violation));
        }
        catch (Exception ex)
        {
            Log.Warn($"EXAM_VIOLATION {violation.ViolationType} send failed", ex);
        }

        if (_disposed)
        {
            return;
        }

        if (!sent)
        {
            Enqueue(violation);
            return;
        }

        Log.Warn($"EXAM_VIOLATION sent: exam {violation.ExamId}, {violation.ViolationType}, {violation.Details}");
        if (violation.ViolationType == ExamViolation.VmDetected)
        {
            _vmReportedExamIds.Add(violation.ExamId);
            _vmInFlightExamIds.Remove(violation.ExamId);
        }
    }

    private void Enqueue(ExamViolation violation)
    {
        Log.Warn($"EXAM_VIOLATION {violation.ViolationType} for exam {violation.ExamId} queued: offline (sent after reconnect)");
        if (_violations.Enqueue(violation) is { } dropped)
        {
            Forget(dropped, "queue full");
        }
    }

    /// <summary>After HANDSHAKE_RESP: send the queued violations of the exam(s) still held; drop the others.</summary>
    private void FlushViolations()
    {
        int? sessionExam = _session?.ExamId;
        int? vmExam = IsVmNoticeOpen ? _vmExamId : null;
        (IReadOnlyList<ExamViolation> send, IReadOnlyList<ExamViolation> discard) =
            _violations.TakeAll(id => id == sessionExam || id == vmExam);
        foreach (ExamViolation v in discard)
        {
            Forget(v, "exam no longer held");
        }

        _ = FlushQueuedAsync(send, id => id == sessionExam || id == vmExam);
    }

    /// <summary>Queued violations one after another, then (v1.15) the queued evidence images.</summary>
    private async Task FlushQueuedAsync(IReadOnlyList<ExamViolation> send, Func<int, bool> isHeldExam)
    {
        foreach (ExamViolation v in send)
        {
            await SendViolationAsync(v);
        }

        if (!_disposed)
        {
            await _evidence.FlushAsync(isHeldExam);
        }
    }

    private void Forget(ExamViolation violation, string why)
    {
        Log.Warn($"Queued EXAM_VIOLATION {violation.ViolationType} for exam {violation.ExamId} dropped ({why})");
        if (violation.ViolationType == ExamViolation.VmDetected)
        {
            _vmInFlightExamIds.Remove(violation.ExamId);
        }
    }
}
