using System.Net;
using System.Text.Json;
using LabAgent.Broadcast;
using LabAgent.Chat;
using LabAgent.Classroom;
using LabAgent.Config;
using LabAgent.Exam;
using LabAgent.Focus;
using LabAgent.Logging;
using LabAgent.Monitoring;
using LabAgent.Net;
using LabAgent.Remote;
using LabAgent.Security;
using LabAgent.UI;
using LabAgent.Workspace;

namespace LabAgent.Core;

/// <summary>
/// Wires everything together (tasks 1.4, 1.5, 2.2, 2.5, 3.1, 3.3, 4.2, 5.x): the TCP client, the packet dispatcher,
/// <see cref="AgentState.ApplyState"/>'s Form decisions (Lock / Kiosk / Broadcast), the Fail-safe watchdog,
/// remote control and the multicast viewer. Created and used on the UI thread; network callbacks are marshalled
/// with <see cref="SynchronizationContext.Post"/>.
/// </summary>
internal sealed class AgentController : IDisposable
{
    private readonly AgentSettings _settings;
    private readonly TrayContext _tray;
    private readonly SynchronizationContext _ui;
    private readonly bool _testLock;
    private readonly bool _testRemote;
    private readonly string _machineName = Environment.MachineName;

    private readonly KeyboardHookManager _hook = new();
    private readonly TaskManagerPolicyGuard _taskManagerPolicy = new(new RegistryPolicyStore());
    private readonly AgentState _state;
    private readonly MetricCollector _metrics;
    private readonly AgentClient _client;
    private readonly FailSafeWatchdog _watchdog;
    private readonly AntiCheatDetector _detector = new();
    private readonly DisplayMonitor _display;
    private readonly ExamController _exam;
    private readonly ScreenCapturer _capturer = new();
    private readonly ThumbnailCapturer _thumbnails = new();
    private readonly KeepAwake _keepAwake = new(); // UI thread only (SetThreadExecutionState is per thread, docs/04 §5)
    private volatile bool _connected;
    private readonly InputSimulator _input = new();

    // v1.12 "Giám sát chuyên sâu & Điều khiển nâng cao" (docs/04 §17)
    private readonly ActivityProbe _activity = new();    // metrics timer thread only
    private readonly UsbWatcher _usb = new();            // own thread-pool timer, WMI never on the UI thread
    private readonly ClipboardBridge _clipboard = new(); // UI (STA) thread only
    private readonly MulticastReceiver _multicast;
    private readonly System.Windows.Forms.Timer _viewerTimer = new() { Interval = 1000 };
    private readonly AppPolicyEnforcer _focus;
    private readonly FailSafeJournal _failSafeJournal = new();

    // v1.7: lecture reception quality reported in METRICS_REPORT.broadcast (metrics timer thread)
    private readonly BroadcastReception _reception = new();
    private long _bcFramesTotal;
    private long _bcLastFrameMs = -1;

    /// <summary>
    /// Last-chance cleanup for an unhandled exception that is about to kill the process (Program.cs): the OS removes
    /// the LL hook with the process, but the HKCU DisableTaskMgr value would survive until the next start (docs/07 §1b).
    /// Thread-safe, never throws.
    /// </summary>
    internal static Action? EmergencyRelease { get; private set; }

    private LockScreenGroup? _lockGroup;
    private bool _lockDisplayWatch;
    private readonly BroadcastViewerPresenter _viewer;
    private MessagePopupForm? _messagePopup;
    private MessagePopupForm? _powerPopup;
    private readonly RemoteIndicatorState _remoteIndicator = new();
    private RemoteIndicatorForm? _remoteBadge;
    private Image? _pendingFrame;
    private bool _firstHandshakeDone;

    // v1.8 class roster + room code + waiting room (docs/01 §3 0x0080–0x0082). UI thread only except _presence.
    private readonly StudentPresence _presence = new();
    private StudentJoinForm? _joinForm;
    private long? _dismissedSessionId; // the user closed the join window (or left) for this session: no auto-open
    private string? _lastGreetedKey;   // "sessionId|CODE" already greeted: no second balloon after a reconnect

    // v1.10 practice exercise (docs/04 §15): manager thread-safe, timer window UI thread only.
    private readonly HttpWorkspaceClient _workspaceHttp = new();
    private readonly WorkspaceManager _workspace;
    private volatile WorkspaceServer? _workspaceServer; // TCP host + computerId of the accepted handshake
    private WorkspaceTimerForm? _workspaceForm;

    // v1.19 classroom actions (docs/04 §19): open program / web page, receive a file, log off with a countdown.
    private readonly FileReceiver _fileReceiver;
    private readonly LogoffScheduler _logoff = new();
    private readonly ReceivedFilesNotice _receivedFiles = new(); // v1.19+: UI thread only

    // v1.11 "Nhắn giảng viên & Giơ tay" (docs/04 §16): UI thread only.
    private readonly ChatLog _chatLog = new();
    private readonly ChatLog _adminChatLog = new(); // v1.22: separate conversation with the administrator
    private readonly HandState _hand = new();
    private readonly SendThrottle _messageThrottle = new();          // 1 message / 2 s (Server: same limit)
    private readonly SendThrottle _handThrottle = new(intervalMs: 1000);
    private ChatForm? _chatForm;
    private ChatForm? _adminChatForm; // v1.22
    private HandBadgeForm? _handBadge;

    // --test-remote capture (encode only, not sent) currently running; START_REMOTE replaces it with the real sink.
    private volatile bool _testCaptureActive;
    private bool _disposed;

    public AgentController(AgentSettings settings, TrayContext tray, string[] args)
    {
        _settings = settings;
        _tray = tray;
        if (SynchronizationContext.Current is not WindowsFormsSynchronizationContext)
        {
            SynchronizationContext.SetSynchronizationContext(new WindowsFormsSynchronizationContext());
        }

        _ui = SynchronizationContext.Current!;
        // v1.18: capture thread → effective level / frame size changed (≤ 1 / s) → REMOTE_INFO with "quality".
        // _client.Post only queues the async write: the capture thread never blocks on it and never touches UI.
        _capturer.QualityInfoChanged = () =>
        {
            if (IsStreaming)
            {
                SendRemoteInfo("quality");
            }
        };
        _testLock = args.Any(a => string.Equals(a, "--test-lock", StringComparison.OrdinalIgnoreCase));
        _testRemote = args.Any(a => string.Equals(a, "--test-remote", StringComparison.OrdinalIgnoreCase));

        // A crashed / killed agent may have left DisableTaskMgr = 1: undo it before anything else (docs/07 §1b).
        _taskManagerPolicy.RecoverStale();
        _state = new AgentState(_hook, _taskManagerPolicy) { ApplyForms = ApplyForms };
        _viewer = new BroadcastViewerPresenter(_state, new BroadcastViewerGroup());
        _metrics = new MetricCollector();
        _client = new AgentClient(settings, HardwareSpecs.CollectAsync(), CollectMetrics, GetVersion())
        {
            FailSafeJournal = _failSafeJournal, // v1.7: the next handshake tells the server about a fail-safe unlock
        };
        EmergencyRelease = () =>
        {
            try
            {
                _hook.Blocking = false;
                _taskManagerPolicy.Release();
            }
            catch
            {
                // last chance only: never throw from the crash handler
            }
        };
        _watchdog = new FailSafeWatchdog(_state, _hook, () => _client.LastServerPacketMs, _ui, FailSafeUnlock,
            taskManagerPolicy: _taskManagerPolicy);
        _display = new DisplayMonitor(_ui);
        _exam = new ExamController(_state, _client, _detector, _display, _ui, _machineName);
        _multicast = new MulticastReceiver(OnMulticastFrame);
        _focus = CreateFocusEnforcer();
        _exam.StudentPrefill = () => StudentStatus.KioskPrefill(_presence.Current); // v1.8
        _workspace = new WorkspaceManager(_workspaceHttp,
            status => _client.SendAsync(Opcodes.WorkspaceStatus, ProtocolJson.Serialize(status)), // write lock inside
            () => _workspaceServer,
            () => Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory));
        _workspace.Changed += view => Post(() => ApplyWorkspace(view));
        _fileReceiver = new FileReceiver(_workspaceHttp,
            () => Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory));
        _tray.JoinSessionRequested += OnTrayJoin;
        _tray.LeaveSessionRequested += OnTrayLeave;
        _tray.HandToggleRequested += OnTrayHandToggle;
        _tray.ChatRequested += OnTrayChat;
        _tray.AdminChatRequested += OnTrayAdminChat;
        AgentTerms.Changed += OnTermsChanged;

        // Synchronous on the network thread, before the reader loop starts: the APP_POLICY the Server sends right
        // after the handshake must not be wiped by this reset (docs/04 §13).
        _client.Connected += (_, _) => _focus.OnNewConnection();
        _client.Connected += (_, resp) => Core.AgentTerms.Apply(resp.Terms); // v1.7: display words from the server
        // v1.10: starter / submission go over HTTP to the same host the TCP client is connected to (docs/01 0x0090)
        _client.Connected += (_, resp) => _workspaceServer =
            resp.ComputerId is long cid && !string.IsNullOrEmpty(_client.CurrentEndpoint.Host)
                ? new WorkspaceServer(_client.CurrentEndpoint.Host, cid)
                : null;
        _client.Connected += (id, _) => _ui.Post(_ => OnConnected(id), null);
        _client.Disconnected += OnDisconnected;
        _client.PacketReceived += Dispatch;
        _input.TargetProvider = RemoteInputTarget; // v1.12: input follows the streamed display
        _usb.DeviceChanged += OnUsbDevice;         // v1.12: USB_EVENT (+ EXAM_VIOLATION USB_DEVICE in a Kiosk exam)
        Microsoft.Win32.SystemEvents.DisplaySettingsChanged += OnDisplaySettingsChanged; // v1.12: REMOTE_INFO again
        _client.StatusChanged += status => _ui.Post(_ => { if (!_disposed) _tray.ConnectionStatus = status; }, null);
        _viewerTimer.Tick += (_, _) =>
        {
            UpdateViewer();                  // waiting overlay after 5 s without frames, displays, foreground
            ApplyRemoteIndicator();          // backstop: Kiosk / lock shown between two ApplyState calls
            CheckLockScreensCoverDisplays(); // 1 s poll backing up DisplaySettingsChanged
            UpdateWorkspaceVisibility();     // backstop: Kiosk opened / closed between two ApplyState calls
            UpdateKeepAwake();               // capture loops may also stop on their own (crash / stop)
            UpdateChatUi();                  // backstop: Kiosk opened / closed, remote badge moved
        };

        // docs/07 §1: the hook must be removed however the process ends.
        Application.ApplicationExit += OnExit;
        AppDomain.CurrentDomain.ProcessExit += OnExit;
    }

    public void Start()
    {
        Log.Info($"LabAgent {GetVersion()} starting on {_machineName}, server {(AgentSettings.IsAutoHost(_settings.ServerHost) ? $"auto (UDP discovery :{_settings.DiscoveryPort})" : $"{_settings.ServerHost}:{_settings.ServerPort}")}, room {_settings.RoomId}" +
                 (_testLock ? " [--test-lock]" : string.Empty) + (_testRemote ? " [--test-remote]" : string.Empty));
        _tray.ConnectionStatus = "Đang kết nối tới máy chủ...";
        _tray.IsInputLocked = () => _state.IsInputLocked; // v1.8.2 chế độ ứng dụng: không cho Thoát khi đang bị quản lý
        UpdateChatUi(); // v1.11: tray items visible but greyed out until connected
        _watchdog.Start();
        _viewerTimer.Start();
        _client.Start();
        _usb.Start(); // start-up snapshot (not reported), then only changes (docs/04 §17)
    }

    public void Dispose()
    {
        if (_disposed)
        {
            return;
        }

        _disposed = true;
        Microsoft.Win32.SystemEvents.DisplaySettingsChanged -= OnDisplaySettingsChanged; // static event: must unsubscribe
        _usb.DeviceChanged -= OnUsbDevice;
        _usb.Dispose();
        _watchdog.Dispose();
        _focus.Dispose();
        _viewerTimer.Dispose();
        _capturer.Stop("exit");
        _thumbnails.Stop("exit");
        _keepAwake.Release(); // Dispose runs on the UI thread (after Application.Run)
        _input.ReleaseAll();
        _client.Dispose();
        _multicast.Dispose();
        _exam.Dispose();
        _display.Dispose();
        CloseLockScreens();
        _viewer.Close();
        _messagePopup?.Dispose();
        _powerPopup?.Dispose();
        _joinForm?.Dispose();
        _workspace.Dispose();
        _workspaceForm?.Dispose();
        _workspaceForm = null;
        _workspaceHttp.Dispose();
        _logoff.Dispose();
        _tray.JoinSessionRequested -= OnTrayJoin;
        _tray.LeaveSessionRequested -= OnTrayLeave;
        _tray.HandToggleRequested -= OnTrayHandToggle;
        _tray.ChatRequested -= OnTrayChat;
        _tray.AdminChatRequested -= OnTrayAdminChat;
        AgentTerms.Changed -= OnTermsChanged;
        _chatForm?.Dispose();
        _chatForm = null;
        _adminChatForm?.Dispose();
        _adminChatForm = null;
        _handBadge?.Dispose();
        _handBadge = null;
        _remoteBadge?.Dispose();
        Interlocked.Exchange(ref _pendingFrame, null)?.Dispose();
        _hook.UninstallHook();
        _taskManagerPolicy.Release();
        _metrics.Dispose();
        Application.ApplicationExit -= OnExit;
        AppDomain.CurrentDomain.ProcessExit -= OnExit;
        EmergencyRelease = null;
    }

    // =====================================================================
    // Connection events
    // =====================================================================

    private void OnConnected(int connectionId)
    {
        if (_disposed)
        {
            return;
        }

        _exam.OnConnected(connectionId);
        _connected = true;
        _remoteIndicator.SetConnected(true);
        UpdateChatUi(); // v1.11: the Server re-sends HAND_STATE SYNC when the hand is still raised
        if (!_firstHandshakeDone)
        {
            _firstHandshakeDone = true;
            if (_testLock)
            {
                Log.Info("--test-lock: locking after the first accepted handshake");
                OnLock("Chế độ kiểm thử (--test-lock): máy bị khóa để đo Fail-safe 15 giây.");
            }

            if (_testRemote)
            {
                // Encode + statistics only, nothing is sent (task 3.1 acceptance before /remote/start exists).
                _testCaptureActive = _capturer.Start(_ => true, "--test-remote (not sent)");
            }
        }
    }

    /// <summary>Network thread.</summary>
    private void OnDisconnected(int connectionId)
    {
        _connected = false;
        if (!_testCaptureActive)
        {
            _capturer.Stop("TCP connection lost");
        }

        _thumbnails.Stop("TCP connection lost"); // the server re-sends START_THUMBNAILS after the handshake (docs/01 §4)

        _input.ReleaseAll();
        Post(() =>
        {
            _remoteIndicator.SetConnected(false); // remote session over: hide badge + tooltip
            ApplyRemoteIndicator();
            UpdateKeepAwake();                    // captures stopped → normal power policy again
            ResetStudent("TCP connection lost");  // v1.8: the server re-sends STUDENT_STATUS after the handshake
            _hand.Reset();                        // v1.11: restored by HAND_STATE SYNC after the next handshake
            UpdateChatUi();
        });
    }

    // =====================================================================
    // Dispatcher (network reader thread)
    // =====================================================================

    private void Dispatch(TcpPacket packet)
    {
        ushort op = packet.Opcode;
        if (op != Opcodes.InputEvent)
        {
            Log.Debug($"<< {Opcodes.Name(op)} ({packet.Payload.Length} B)");
        }

        switch (op)
        {
            case Opcodes.LockMachine:
            {
                // v1.7: from + autoUnlockSeconds (time-limited lock); empty payload → default text, no details
                LockMachinePayload? lp = packet.Payload.Length == 0 ? null : ProtocolJson.TryParse<LockMachinePayload>(packet.Payload, "LOCK_MACHINE");
                LockInfo info = LockInfo.FromPayload(lp?.From, lp?.AutoUnlockSeconds, DateTimeOffset.Now);
                Post(() => OnLock(lp?.Message, info));
                break;
            }

            case Opcodes.UnlockMachine:
                Post(OnUnlock);
                break;

            case Opcodes.StartRemote:
            {
                // v1.6: optional {"showcase":true|false}; empty / malformed → false (docs/01 §3). A repeat while
                // streaming does not restart the capture (Start is a no-op when running), it only updates the label.
                bool showcase = StartRemotePayload.IsShowcase(packet.Payload);
                if (_testCaptureActive)
                {
                    // --test-remote: switch from the encode-only test sink to the real one.
                    _testCaptureActive = false;
                    _capturer.Stop("--test-remote replaced by START_REMOTE");
                }

                if (!_capturer.IsRunning)
                {
                    _capturer.MonitorIndex = 0; // v1.12: a new session streams the primary display first
                }

                if (_capturer.Start(frame => _client.TrySendImmediate(Opcodes.ScreenFrame, frame.Span), "START_REMOTE"))
                {
                    Post(() => OnRemoteIndicatorStart(showcase)); // docs/04 §5.2: tell the student the teacher is watching
                    SendRemoteInfo("START_REMOTE");               // v1.12: displays + the one streamed
                }

                Post(UpdateKeepAwake);

                break;
            }

            case Opcodes.StopRemote:
                if (!_testCaptureActive)
                {
                    _capturer.Stop("STOP_REMOTE");
                }

                _input.ReleaseAll();
                Post(OnRemoteIndicatorStop);
                Post(UpdateKeepAwake);
                break;

            case Opcodes.InputEvent:
                _input.Handle(packet.Payload);
                break;

            case Opcodes.RemoteMonitor:
            {
                // v1.12: only while streaming; unknown index → keep the current display, still answer REMOTE_INFO
                if (!IsStreaming)
                {
                    Log.Info("REMOTE_MONITOR ignored: not streaming");
                    break;
                }

                int? index = ProtocolJson.TryParse<RemoteMonitorPayload>(packet.Payload, "REMOTE_MONITOR")?.Index;
                int count = RemoteMonitors.Current().Count;
                if (index is { } i && i >= 0 && i < count)
                {
                    if (i != _capturer.MonitorIndex)
                    {
                        _input.ReleaseAll(); // nothing held down across the switch
                        _capturer.MonitorIndex = i;
                        Log.Info($"Remote: streaming display {i}");
                    }
                }
                else
                {
                    Log.Warn($"REMOTE_MONITOR with unknown index {index?.ToString() ?? "null"} ignored ({count} display(s))");
                }

                SendRemoteInfo("REMOTE_MONITOR");
                break;
            }

            case Opcodes.RemoteQuality:
            {
                // v1.18 (docs/04 §5.3): network thread → governor fields under a tiny lock (never blocks). Streaming →
                // the capture loop applies it at its next frame; not streaming → remembered for a START_REMOTE ≤ 5 s later.
                if (!RemoteQualityPayload.TryRead(packet.Payload, out RemoteQualityMode mode, out int level))
                {
                    Log.Warn("Invalid REMOTE_QUALITY payload ignored (level missing or not a whole number)");
                    break;
                }

                _capturer.Quality.SetServer(mode, level, Environment.TickCount64);
                Log.Info($"REMOTE_QUALITY: {RemoteQualityModes.ToWire(mode)} level {level}" +
                         (IsStreaming ? string.Empty : " (not streaming: remembered for the next START_REMOTE)"));
                break;
            }

            case Opcodes.ClipboardSet:
            {
                string? text = ProtocolJson.TryParse<ClipboardSetPayload>(packet.Payload, "CLIPBOARD_SET")?.Text;
                Post(() => _ = _clipboard.SetAsync(text, IsClipboardAllowed)); // STA UI thread, retried while locked
                break;
            }

            case Opcodes.ClipboardGet:
            {
                string? requestId = ProtocolJson.TryParse<ClipboardGetPayload>(packet.Payload, "CLIPBOARD_GET")?.RequestId;
                Post(() => _ = ReplyClipboardAsync(requestId));
                break;
            }

            case Opcodes.StartThumbnails:
            {
                // Empty payload → defaults; malformed JSON → WARN + ignore (docs/01 §2). Repeated START only updates params.
                StartThumbnailsPayload? p = null;
                if (packet.Payload.Length > 0 && (p = ProtocolJson.TryParse<StartThumbnailsPayload>(packet.Payload, "START_THUMBNAILS")) == null)
                {
                    break;
                }

                _thumbnails.Start(ThumbnailCapturer.Clamp(p?.IntervalMs, p?.Width),
                    frame => _client.TrySendImmediate(Opcodes.ThumbnailFrame, frame.Span), "START_THUMBNAILS");
                Post(UpdateKeepAwake);
                break;
            }

            case Opcodes.StopThumbnails:
                _thumbnails.Stop("STOP_THUMBNAILS");
                Post(UpdateKeepAwake);
                break;

            case Opcodes.StartExam:
            {
                StartExamPayload? p = ParseExam(packet.Payload, ExamJson.ParseStartExam, "START_EXAM");
                if (p != null)
                {
                    Post(() => _exam.OnStartExam(p));
                }

                break;
            }

            case Opcodes.EndExam:
            {
                EndExamPayload? p = ParseExam(packet.Payload, ExamJson.ParseEndExam, "END_EXAM");
                if (p != null)
                {
                    Post(() => _exam.OnEndExam(p));
                }

                break;
            }

            case Opcodes.ExamResult:
            {
                ExamResultPayload? p = ParseExam(packet.Payload, ExamJson.ParseExamResult, "EXAM_RESULT");
                if (p != null)
                {
                    Post(() => _exam.OnExamResult(p));
                }

                break;
            }

            case Opcodes.CaptureEvidence:
            {
                // v1.15: teacher's "Chụp màn hình ngay" – handled only while sitting that exam (Kiosk)
                CaptureEvidenceRequest? p = ProtocolJson.TryParse<CaptureEvidenceRequest>(packet.Payload, "CAPTURE_EVIDENCE");
                if (p != null)
                {
                    Post(() => _exam.OnCaptureEvidence(p));
                }

                break;
            }

            case Opcodes.Reboot:
            case Opcodes.Shutdown:
            {
                // v1.7: optional {delaySeconds, from, message} → countdown popup + shutdown /t N (old servers: 0 byte → 5 s)
                PowerPayload? pp = packet.Payload.Length == 0 ? null : ProtocolJson.TryParse<PowerPayload>(packet.Payload, Opcodes.Name(op));
                bool reboot = op == Opcodes.Reboot;
                TeacherMessage countdown = TeacherMessage.ForPower(reboot ? TeacherMessage.RebootAction : TeacherMessage.ShutdownAction, pp);
                int delay = TeacherMessage.PowerDelaySeconds(pp);
                string comment = $"Hybrid LabMaster – {countdown.From}: {countdown.Message}";
                if (reboot)
                {
                    PowerCommands.Reboot(delay, comment);
                }
                else
                {
                    PowerCommands.Shutdown(delay, comment);
                }

                Post(() => ShowPowerCountdown(countdown));
                break;
            }

            case Opcodes.CancelPower:
                PowerCommands.Abort();
                _logoff.Cancel(); // v1.19: also a pending LOGOFF
                Post(OnPowerCancelled);
                break;

            case Opcodes.Logoff:
            {
                // v1.19: {delaySeconds, from, message} → countdown popup + own timer → ExitWindowsEx (never in an exam)
                PowerPayload? pp = packet.Payload.Length == 0 ? null : ProtocolJson.TryParse<PowerPayload>(packet.Payload, "LOGOFF");
                TeacherMessage countdown = TeacherMessage.ForPower(TeacherMessage.LogoffAction, pp);
                int delay = Math.Max(TeacherMessage.MinDurationSeconds, TeacherMessage.PowerDelaySeconds(pp));
                Post(() =>
                {
                    if (IsWorkspaceHidden)
                    {
                        Log.Warn("LOGOFF ignored: exam Kiosk is open");
                        return;
                    }

                    _logoff.Schedule(delay);
                    ShowPowerCountdown(countdown);
                });
                break;
            }

            case Opcodes.Launch:
            {
                LaunchPayload? lp = ProtocolJson.TryParse<LaunchPayload>(packet.Payload, "LAUNCH");
                LaunchRequest? request = ProgramLauncher.Parse(lp);
                if (request == null)
                {
                    Log.Warn($"LAUNCH without a usable payload ignored ({packet.Payload.Length} B)");
                    if (lp?.LaunchId is { Length: > 0 and <= 20 } badId)
                    {
                        SendLaunchResult(badId, false, "Lệnh không hợp lệ");
                    }

                    break;
                }

                Post(() =>
                {
                    if (IsWorkspaceHidden)
                    {
                        SendLaunchResult(request.LaunchId, false, "Máy đang làm bài kiểm tra");
                        return;
                    }

                    _ = Task.Run(async () =>
                    {
                        (bool ok, string? error) = await ProgramLauncher.RunAsync(request).ConfigureAwait(false);
                        SendLaunchResult(request.LaunchId, ok, error);
                    });
                });
                break;
            }

            case Opcodes.FilePush:
            {
                FilePushPayload? fp = ProtocolJson.TryParse<FilePushPayload>(packet.Payload, "FILE_PUSH");
                IncomingFile? file = FileReceiver.Parse(fp);
                if (file == null)
                {
                    Log.Warn($"FILE_PUSH without a usable payload ignored ({packet.Payload.Length} B)");
                    if (fp?.TransferId is { Length: > 0 and <= 20 } badId)
                    {
                        SendFileStatus(badId, "FAILED", "Lệnh không hợp lệ", null);
                    }

                    break;
                }

                Post(() =>
                {
                    if (IsWorkspaceHidden)
                    {
                        SendFileStatus(file.TransferId, "FAILED", "Máy đang làm bài kiểm tra", null);
                        return;
                    }

                    _ = Task.Run(() => ReceiveFileAsync(file)); // HTTP + disk off the UI / reader threads
                });
                break;
            }

            case Opcodes.ShowMessage:
            {
                // Malformed JSON → WARN + ignore (docs/01 §2); empty payload / empty message → nothing to show.
                TeacherMessage? message = TeacherMessage.FromPayload(
                    ProtocolJson.TryParse<ShowMessagePayload>(packet.Payload, "SHOW_MESSAGE"));
                if (message == null)
                {
                    Log.Warn($"SHOW_MESSAGE without a usable message ignored ({packet.Payload.Length} B)");
                    break;
                }

                Post(() =>
                {
                    // v1.11; v1.22: the administrator's messages go to their own conversation
                    (message.FromAdmin ? _adminChatLog : _chatLog).AddTeacher(message.Message, message.From, DateTimeOffset.Now, message.MessageId);
                    ShowTeacherMessage(message);
                });
                break;
            }

            case Opcodes.HandState:
            {
                // v1.11: malformed JSON / no "raised" → WARN + ignore (docs/01 §2)
                HandUpdate? update = HandUpdate.FromPayload(ProtocolJson.TryParse<HandStatePayload>(packet.Payload, "HAND_STATE"));
                if (update == null)
                {
                    Log.Warn($"HAND_STATE without a usable payload ignored ({packet.Payload.Length} B)");
                    break;
                }

                Post(() => OnHandState(update));
                break;
            }

            case Opcodes.GetProcesses:
            {
                string? requestId = ProtocolJson.TryParse<GetProcessesRequest>(packet.Payload, "GET_PROCESSES")?.RequestId;
                _ = Task.Run(async () =>
                {
                    var response = new ProcessListResponse(requestId, ProcessManager.ListTop());
                    await _client.SendAsync(Opcodes.ProcessList, ProtocolJson.Serialize(response)).ConfigureAwait(false);
                });
                break;
            }

            case Opcodes.KillProcess:
            {
                KillProcessRequest? request = ProtocolJson.TryParse<KillProcessRequest>(packet.Payload, "KILL_PROCESS");
                if (request == null)
                {
                    break;
                }

                _ = Task.Run(async () =>
                {
                    (bool success, string message) = ProcessManager.Kill(request.Pid);
                    var response = new KillResultResponse(request.RequestId, request.Pid, success, message);
                    await _client.SendAsync(Opcodes.KillResult, ProtocolJson.Serialize(response)).ConfigureAwait(false);
                });
                break;
            }

            case Opcodes.BroadcastStart:
            {
                BroadcastStartPayload? p = ProtocolJson.TryParse<BroadcastStartPayload>(packet.Payload, "BROADCAST_START");
                string groupText = string.IsNullOrWhiteSpace(p?.Group) ? _settings.MulticastGroup : p!.Group!;
                int port = p?.Port is > 0 and <= 65535 ? p.Port.Value : _settings.MulticastPort;
                if (!IPAddress.TryParse(groupText, out IPAddress? group))
                {
                    Log.Warn($"BROADCAST_START with invalid group '{groupText}' ignored");
                    break;
                }

                var target = new BroadcastTarget(group, port) { Senders = BroadcastSenders.Parse(p?.SenderHosts, p?.SenderPort) };
                Post(() => OnBroadcastStart(target));
                break;
            }

            case Opcodes.BroadcastStop:
                Post(OnBroadcastStop);
                break;

            case Opcodes.AppPolicy:
            {
                // Thread-safe and UI-free: applied here, enforced on the enforcer's own timer (docs/04 §13).
                AppPolicy? policy = AppPolicy.Parse(packet.Payload);
                if (policy == null)
                {
                    Log.Warn($"APP_POLICY without a usable policy ignored ({packet.Payload.Length} B)");
                    break;
                }

                _focus.Apply(policy);
                break;
            }

            case Opcodes.SetTerms:
            {
                // v1.7: the administrator changed the display words – new windows use them at once (docs/01 §3)
                Core.AgentTerms? terms = ProtocolJson.TryParse<Core.AgentTerms>(packet.Payload, "SET_TERMS");
                Core.AgentTerms.Apply(terms);
                break;
            }

            case Opcodes.StudentStatus:
            {
                // v1.8: malformed JSON → WARN + ignore (docs/01 §2); sanitised here, applied on the UI thread
                StudentStatusPayload? sp = ProtocolJson.TryParse<StudentStatusPayload>(packet.Payload, "STUDENT_STATUS");
                if (sp == null)
                {
                    Log.Warn($"STUDENT_STATUS without a usable payload ignored ({packet.Payload.Length} B)");
                    break;
                }

                StudentStatus status = StudentStatus.FromPayload(sp);
                Post(() => OnStudentStatus(status));
                break;
            }

            case Opcodes.WorkspaceStart:
            {
                // v1.10: disk / HTTP work on the thread pool – never on this reader thread nor the UI thread
                WorkspaceStartPayload? wp = ProtocolJson.TryParse<WorkspaceStartPayload>(packet.Payload, "WORKSPACE_START");
                if (wp == null)
                {
                    Log.Warn($"WORKSPACE_START without a usable payload ignored ({packet.Payload.Length} B)");
                    break;
                }

                _ = Task.Run(() => _workspace.StartAsync(wp));
                break;
            }

            case Opcodes.WorkspaceCollect:
            {
                long? id = ProtocolJson.TryParse<WorkspaceCollectPayload>(packet.Payload, "WORKSPACE_COLLECT")?.WorkspaceId;
                if (id is > 0)
                {
                    _ = Task.Run(() => _workspace.CollectAsync(id.Value));
                }

                break;
            }

            case Opcodes.WorkspaceEnd:
            {
                long? id = ProtocolJson.TryParse<WorkspaceEndPayload>(packet.Payload, "WORKSPACE_END")?.WorkspaceId;
                if (id is > 0)
                {
                    _workspace.End(id.Value); // Changed(null) → the timer closes on the UI thread
                }

                break;
            }

            case Opcodes.HandshakeResp:
                Log.Warn("Unexpected HANDSHAKE_RESP after handshake ignored");
                break;

            default:
                Log.Warn($"Unknown opcode 0x{op:X4} ignored ({packet.Payload.Length} B)");
                break;
        }
    }

    private static T? ParseExam<T>(byte[] payload, ReadOnlySpanFunc<T> parse, string what) where T : class
    {
        try
        {
            return payload.Length == 0 ? null : parse(payload);
        }
        catch (JsonException ex)
        {
            Log.Warn($"Malformed {what} payload ignored", ex);
            return null;
        }
    }

    private delegate T? ReadOnlySpanFunc<out T>(ReadOnlySpan<byte> utf8);

    private void Post(Action action) => _ui.Post(_ =>
    {
        if (_disposed)
        {
            return;
        }

        try
        {
            action();
        }
        catch (Exception ex)
        {
            Log.Error("UI handler failed", ex);
        }
    }, null);

    // =====================================================================
    // Lock / unlock (UI thread)
    // =====================================================================

    private void OnLock(string? message, LockInfo? info = null)
    {
        string? text = string.IsNullOrWhiteSpace(message) ? null : message.Trim();
        if (_state.IsKioskModeActive)
        {
            // Deferred, not dropped: applied when the Kiosk closes (docs/04 §0).
            _state.PendingLock = text ?? LockScreenForm.DefaultMessage;
            Log.Info("LOCK_MACHINE during exam → PendingLock");
            return;
        }

        _state.IsScreenLocked = true;
        _state.LockMessage = text;
        _state.LockInfo = info;
        Log.Info("Screen locked");
        _state.ApplyState();
    }

    private void OnUnlock()
    {
        _state.PendingLock = null;
        if (!_state.IsScreenLocked)
        {
            Log.Info("UNLOCK_MACHINE: not locked (pending lock cleared)");
            _state.ApplyState();
            return;
        }

        _state.IsScreenLocked = false;
        Log.Info("Screen unlocked");
        _state.ApplyState();
    }

    /// <summary>
    /// Fail-safe on the UI thread (time already re-checked by the watchdog). Every step is isolated: a throwing Form
    /// close must never leave the screen locked, and the hook removal (ApplyState) always runs. If ApplyState itself
    /// throws, the hook is removed directly.
    /// </summary>
    private void FailSafeUnlock()
    {
        // v1.7 (docs/07 §1c): remember what was unlocked and why, BEFORE the state is cleared; the report reaches the
        // server in the next HANDSHAKE_REQ and the student is told why the screen opened.
        IReadOnlyList<string> states = FailSafeJournal.DescribeStates(_state.IsScreenLocked, _state.IsKioskModeActive,
            _state.BroadcastRequested != null);
        double silence = FailSafeWatchdog.ElapsedSeconds(_client.LastServerPacketMs, Environment.TickCount64);
        _failSafeJournal.Record(DateTimeOffset.Now, silence, states);

        _state.ClearForFailSafe(); // also forgets the broadcast: StateRestorer re-sends BROADCAST_START on reconnect
        _frozenNotified = false;   // v1.8.4: the fail-safe balloon explains the unlock – no extra "đã mở khóa" balloon
        try
        {
            _multicast.Stop();
            Interlocked.Exchange(ref _pendingFrame, null)?.Dispose();
        }
        catch (Exception ex)
        {
            Log.Error("Fail-safe: stopping the multicast receiver failed", ex);
        }


        try
        {
            ResetStudent("fail-safe"); // v1.8: forget the session user; re-sent by the server after reconnecting
        }
        catch (Exception ex)
        {
            Log.Error("Fail-safe: resetting the session user failed", ex);
        }

        _remoteIndicator.FailSafe(); // pure; the badge is hidden by ApplyState → ApplyForms below
        _focus.Suspend("fail-safe");  // thread-safe, never throws; lifted only by a fresh APP_POLICY
        _keepAwake.Release();        // never fails (logs only); the 1 s tick re-applies if still connected + watched
        try
        {
            _exam.OnFailSafe();
        }
        catch (Exception ex)
        {
            Log.Error("Fail-safe: closing the Kiosk failed", ex);
        }
        finally
        {
            try
            {
                CloseLockScreens();
            }
            catch (Exception ex)
            {
                Log.Error("Fail-safe: closing the lock screens failed", ex);
                _lockGroup = null; // never keep a half-closed group as "open"
            }

            try
            {
                _state.ApplyState(); // closes the lecture viewer, removes the hook, restores DisableTaskMgr
                _tray.ShowFailSafeBalloon(states);
            }
            catch (Exception ex)
            {
                Log.Error("Fail-safe: ApplyState failed; removing the keyboard hook directly", ex);
                _hook.UninstallHook();
                _taskManagerPolicy.Release();
                try
                {
                    _viewer.Close();
                }
                catch (Exception closeEx)
                {
                    Log.Error("Fail-safe: closing the lecture viewer failed", closeEx);
                }
            }
        }
    }

    // =====================================================================
    // ApplyState → Forms (UI thread). Priority: EXAM > LOCKED > BROADCAST > NORMAL.
    // =====================================================================

    /// <summary>v1.22: false – thi không tự đóng ứng dụng khác (docs/04 §3a (1)).</summary>
    internal const bool ExamClosesOtherApps = false;

    private void ApplyForms()
    {
        if (_disposed)
        {
            return;
        }

        // v1.22: KHÔNG còn đóng ứng dụng khác khi thi – chúng chạy bình thường; sinh viên chuyển sang cửa sổ khác thì Kiosk
        // báo FOCUS_LOST (1 lần / 10 s) và tự giành lại focus. Chính sách phòng (Chế độ tập trung) vẫn áp dụng như ngoài giờ thi.
        _focus.SetExamLockdown(ExamClosesOtherApps && _state.IsKioskModeActive);
        UpdateWorkspaceVisibility(); // v1.10: the exercise timer hides during a Kiosk exam
        UpdateChatUi();              // v1.11: chat window closed, hand badge hidden, tray items hidden during a Kiosk exam
        ApplyRemoteIndicator(); // first: hidden before a lock screen is built, never over the Lock / Kiosk
        CloseJoinWindowIfBlocked(); // v1.8: the join window never stays behind / over the Lock, Kiosk or lecture

        if (_state.IsKioskModeActive)
        {
            CloseLockScreens();       // the Kiosk form itself is owned by ExamController
            _viewer.Close();
        }
        else if (_state.IsScreenLocked)
        {
            // v1.8.4 (docs/04 §3): "đóng băng" – NO cover screen. The desktop stays exactly as the user left it, the hook
            // (AgentState.IsFreezeLocked) swallows every physical key / mouse event, and the teacher's remote control
            // (injected SendInput) still works. A tray balloon tells the user why nothing responds.
            CloseLockScreens();
            _viewer.Close();
            NotifyFrozen();
        }
        else
        {
            UpdateViewer();           // lecture first (BROADCAST), then the lock screens close: no desktop gap
            CloseLockScreens();
            if (_frozenNotified)
            {
                _frozenNotified = false;
                _tray.ShowStudentBalloon(LockNotice.UnlockedText());
            }
        }
    }

    /// <summary>v1.8.4: one balloon per lock (repeated only when the lock text changes, e.g. LOCK_MACHINE again).</summary>
    private bool _frozenNotified;

    private string? _frozenNoticeText;

    private void NotifyFrozen()
    {
        string text = LockNotice.LockedText(_state.LockMessage, _state.LockInfo, AgentTerms.Current.Manager);
        if (_frozenNotified && text == _frozenNoticeText)
        {
            return;
        }

        _frozenNotified = true;
        _frozenNoticeText = text;
        _tray.ShowStudentBalloon(text, warning: true);
    }

    private LockScreenGroup ShowLockGroup()
    {
        string? ip = _client.LocalAddress?.ToString() ?? MachineInfo.GetLocalIPv4();
        return LockScreenGroup.Show(_state.LockMessage, _machineName, ip, info: _state.LockInfo);
    }

    private void CloseLockScreens()
    {
        SetLockDisplayWatch(false);
        if (_lockGroup != null)
        {
            _lockGroup.CloseAll();
            _lockGroup = null;
        }
    }

    /// <summary>While locked, watch display changes (static SystemEvents: always unsubscribed when unlocked).</summary>
    private void SetLockDisplayWatch(bool on)
    {
        if (on == _lockDisplayWatch)
        {
            return;
        }

        _lockDisplayWatch = on;
        if (on)
        {
            Microsoft.Win32.SystemEvents.DisplaySettingsChanged += OnLockDisplaySettingsChanged;
        }
        else
        {
            Microsoft.Win32.SystemEvents.DisplaySettingsChanged -= OnLockDisplaySettingsChanged;
        }
    }

    // SystemEvents may raise on its own thread: marshal to the UI thread.
    private void OnLockDisplaySettingsChanged(object? sender, EventArgs e) => Post(CheckLockScreensCoverDisplays);

    /// <summary>
    /// A monitor / projector plugged in (or removed) while locked → rebuild the group so every display is covered
    /// (docs/04 §3). The new group is shown before the old one closes, so the desktop never shows through.
    /// The hook is state-driven (UpdateHook); it is refreshed after the build in case Windows dropped it meanwhile.
    /// </summary>
    private void CheckLockScreensCoverDisplays()
    {
        if (_disposed || _state.IsKioskModeActive || !_state.IsScreenLocked || _lockGroup is not { IsOpen: true } old
            || old.MatchesCurrentScreens())
        {
            return;
        }

        Log.Info($"Display configuration changed while locked ({Screen.AllScreens.Length} screen(s)): rebuilding lock screens");
        _lockGroup = ShowLockGroup();
        old.CloseAll();
        _state.RefreshHook();
    }

    // =====================================================================
    // Broadcast (UI thread except OnMulticastFrame)
    // =====================================================================

    private void OnBroadcastStart(BroadcastTarget target)
    {
        Interlocked.Exchange(ref _bcLastFrameMs, -1); // a new session: "no frame yet" until the first one arrives
        _state.BroadcastRequested = target; // remembered even while locked / in an exam
        _multicast.Start(target.Group, target.Port, _client.LocalAddress, target.Senders);
        Log.Info($"Broadcast requested ({target.Group}:{target.Port}, hello → {target.Senders.Count} Admin address(es))");
        _state.ApplyState(); // BROADCAST (input-locked): viewer shown immediately on every display + hook + DisableTaskMgr
    }

    private void OnBroadcastStop()
    {
        _state.BroadcastRequested = null;
        _multicast.Stop();
        Interlocked.Exchange(ref _pendingFrame, null)?.Dispose();
        Log.Info("Broadcast stopped");
        _state.ApplyState(); // closes the viewer; hook / DisableTaskMgr removed unless still locked / in an exam
    }

    /// <summary>
    /// Metrics timer thread: CPU / RAM / disk plus, while a lecture is requested, how well it is received (v1.7).
    /// </summary>
    private MetricsReport? CollectMetrics()
    {
        MetricsReport? m = _metrics.Collect();
        if (m == null)
        {
            return null;
        }

        bool active = _state.BroadcastRequested != null && _multicast.IsRunning;
        BroadcastRxDto? rx = _reception.Sample(active, Environment.TickCount64, Interlocked.Read(ref _bcFramesTotal),
            _multicast.DroppedFrames, Interlocked.Read(ref _bcLastFrameMs));
        (ActiveAppDto? app, long idle) = _activity.Sample(); // v1.12 activeApp + idleSeconds
        List<ActiveAppDto> open = _activity.OpenApps(); // v1.22: every app window on the screen, foreground first
        return m with { Broadcast = rx, ActiveApp = new ActiveAppField(app), IdleSeconds = idle, OpenApps = open };
    }

    // =====================================================================
    // v1.12 multi-monitor Remote, clipboard, USB (docs/04 §17)
    // =====================================================================

    private bool IsStreaming => _capturer.IsRunning && !_testCaptureActive;

    /// <summary>Only while streaming and never in a Kiosk exam (docs/01 0x0019–0x001B).</summary>
    private bool IsClipboardAllowed => ClipboardBridge.IsAllowed(IsStreaming, _state.IsKioskModeActive || _exam.IsKioskOpen);

    /// <summary>Network thread: the streamed display's bounds for <see cref="InputSimulator"/>.</summary>
    private InputTarget? RemoteInputTarget()
    {
        List<MonitorInfo> monitors = RemoteMonitors.Current();
        int index = RemoteMonitors.Resolve(_capturer.MonitorIndex, monitors.Count);
        return new InputTarget(monitors[index].Bounds, RemoteMonitors.VirtualBounds(monitors));
    }

    /// <summary>Any thread: REMOTE_INFO with the current display list (write lock inside SendAsync).</summary>
    private void SendRemoteInfo(string reason)
    {
        List<MonitorInfo> monitors = RemoteMonitors.Current();
        // v1.18: "quality" in every REMOTE_INFO while streaming; omitted otherwise (same JSON as v1.17)
        RemoteQualityInfo? quality = IsStreaming ? _capturer.QualityInfo() : null;
        RemoteInfoPayload info = RemoteMonitors.ToPayload(monitors, _capturer.MonitorIndex, quality);
        Log.Info($"REMOTE_INFO ({reason}): {monitors.Count} display(s), streaming {info.Current}" +
                 (quality == null ? string.Empty : $", quality {quality.Mode} level {quality.Level} {quality.Width}x{quality.Height}"));
        _client.Post(Opcodes.RemoteInfo, ProtocolJson.Serialize(info));
    }

    /// <summary>SystemEvents thread: displays added / removed / resized while streaming → tell the teacher.</summary>
    private void OnDisplaySettingsChanged(object? sender, EventArgs e) => Post(() =>
    {
        if (IsStreaming)
        {
            SendRemoteInfo("display settings changed");
        }
    });

    /// <summary>UI thread: CLIPBOARD_GET → CLIPBOARD_DATA ("" when not allowed / no text).</summary>
    private async Task ReplyClipboardAsync(string? requestId)
    {
        try
        {
            ClipboardDataPayload reply = await _clipboard.GetAsync(requestId, IsClipboardAllowed);
            await _client.SendAsync(Opcodes.ClipboardData, ProtocolJson.Serialize(reply));
        }
        catch (Exception ex)
        {
            Log.Warn("CLIPBOARD_GET reply failed", ex);
        }
    }

    /// <summary>Thread pool (UsbWatcher): USB_EVENT to the server; STORAGE / PHONE / NETWORK in a Kiosk exam → violation.</summary>
    private void OnUsbDevice(UsbEventPayload e)
    {
        _client.Post(Opcodes.UsbEvent, ProtocolJson.Serialize(e));
        if (e.Action == UsbEventPayload.Insert && UsbClassifier.IsExamViolation(e.DeviceClass))
        {
            Post(() => _exam.ReportUsbDevice(e.DeviceClass, e.Name));
        }
    }

    /// <summary>Receive thread: keep only the newest decoded frame and post at most one UI update at a time.</summary>
    private void OnMulticastFrame(Image image)
    {
        Interlocked.Increment(ref _bcFramesTotal);
        Interlocked.Exchange(ref _bcLastFrameMs, Environment.TickCount64);
        Image? previous = Interlocked.Exchange(ref _pendingFrame, image);
        if (previous != null)
        {
            previous.Dispose(); // UI has not consumed the last one yet: skip it, a post is already queued
            return;
        }

        Post(ShowPendingFrame);
    }

    private void ShowPendingFrame()
    {
        Image? image = Interlocked.Exchange(ref _pendingFrame, null);
        if (image != null)
        {
            _viewer.OnFrame(image); // takes ownership; disposed when not in the BROADCAST state
        }
    }

    /// <summary>
    /// Viewer policy (BroadcastViewerPresenter): shown in the BROADCAST state from BROADCAST_START on, waiting overlay
    /// after 5 s without frames, never auto-hidden. Windows built while the hook was already installed → refresh it.
    /// </summary>
    private void UpdateViewer()
    {
        if (_disposed)
        {
            return;
        }

        if (_viewer.Update())
        {
            _state.RefreshHook();
        }
    }

    // =====================================================================
    // Remote Desktop transparency indicator (UI thread, docs/04 §5.2) – independent of the hook and the fail-safe
    // =====================================================================

    private void OnRemoteIndicatorStart(bool showcase)
    {
        bool wasActive = _remoteIndicator.RemoteActive;
        bool wasShowcase = _remoteIndicator.Showcase;
        _remoteIndicator.StartRemote(showcase);
        if (!wasActive)
        {
            Log.Info($"Remote indicator: teacher session started{(showcase ? " (showcase)" : string.Empty)}");
        }
        else if (wasShowcase != showcase)
        {
            Log.Info($"Remote indicator: showcase {(showcase ? "on" : "off")}");
        }

        ApplyRemoteIndicator();
    }

    private void OnRemoteIndicatorStop()
    {
        if (_remoteIndicator.RemoteActive)
        {
            Log.Info("Remote indicator: teacher session stopped");
        }

        _remoteIndicator.StopRemote();
        ApplyRemoteIndicator();
    }

    /// <summary>
    /// Applies <see cref="RemoteIndicatorState"/> to the tray and the badge. Never throws: it runs inside ApplyState
    /// (before UpdateHook) and in the fail-safe path, which must not be broken by a cosmetic window.
    /// </summary>
    private void ApplyRemoteIndicator()
    {
        if (_disposed)
        {
            return;
        }

        try
        {
            // v1.8.4: the lock no longer covers the desktop → the "đang được điều khiển" badge shows while locked too
            _remoteIndicator.SetScreenState(locked: false, _state.IsKioskModeActive);
            if (!_remoteIndicator.BadgeVisible)
            {
                if (_remoteBadge is { IsDisposed: false, Visible: true })
                {
                    _remoteBadge.Hide();
                }
            }

            _tray.RemoteControlText = _remoteIndicator.Text;
            _tray.RemoteControlActive = _remoteIndicator.TrayActive;
            if (_remoteIndicator.BadgeVisible)
            {
                if (_remoteBadge == null || _remoteBadge.IsDisposed)
                {
                    _remoteBadge = new RemoteIndicatorForm();
                }

                _remoteBadge.SetText(_remoteIndicator.Text); // normal remote vs. Student Showcase (v1.6)

                if (!_remoteBadge.Visible)
                {
                    _remoteBadge.ShowBadge();
                }
            }

            if (_remoteIndicator.TryConsumeBalloon())
            {
                _tray.ShowRemoteBalloon();
            }
        }
        catch (Exception ex)
        {
            Log.Error("Remote indicator update failed", ex);
        }
    }

    // =====================================================================
    // Teacher message (UI thread) – independent of AgentState, the hook and the fail-safe
    // =====================================================================

    private void ShowTeacherMessage(TeacherMessage message)
    {
        if (_messagePopup == null || _messagePopup.IsDisposed)
        {
            // v1.7: "Đã hiểu" → MESSAGE_ACK {messageId} (write lock inside SendAsync; dropped when offline)
            _messagePopup = new MessagePopupForm(
                id => _client.Post(Opcodes.MessageAck, ProtocolJson.Serialize(new MessageAckPayload(id))),
                replyTo => OpenChat(replyTo, _adminChatLog.FindTeacher(replyTo) != null), // v1.11 "Trả lời" (v1.22: đúng hội thoại)
                () => !_disposed && _connected && !IsChatBlocked);
        }

        _messagePopup.ShowMessage(message); // single instance: a newer message replaces the text and restarts the timer
        Log.Info($"Teacher message shown ({message.Message.Length} chars, {message.DurationSeconds}s, from '{message.From}')");
    }

    /// <summary>v1.7: reboot / shutdown countdown in its own popup (a teacher message never replaces it).</summary>
    private void ShowPowerCountdown(TeacherMessage countdown)
    {
        if (_powerPopup == null || _powerPopup.IsDisposed)
        {
            _powerPopup = new MessagePopupForm();
        }

        _powerPopup.ShowMessage(countdown);
        Log.Warn($"{countdown.PowerAction} countdown shown ({countdown.DurationSeconds}s, from '{countdown.From}')");
    }

    // =====================================================================
    // v1.19 classroom actions (docs/04 §19)
    // =====================================================================

    private void SendLaunchResult(string launchId, bool ok, string? error) =>
        _client.Post(Opcodes.LaunchResult, ProtocolJson.Serialize(new LaunchResultPayload(launchId, ok, error)));

    private void SendFileStatus(string transferId, string state, string? detail, string? path) =>
        _client.Post(Opcodes.FileStatus, ProtocolJson.Serialize(new FileStatusPayload(transferId, state,
            detail == null ? null : ProgramLauncher.Cut(detail, 200), path)));

    private async Task ReceiveFileAsync(IncomingFile file)
    {
        WorkspaceServer? server = _workspaceServer;
        if (server == null)
        {
            SendFileStatus(file.TransferId, "FAILED", "Chưa kết nối máy chủ", null);
            return;
        }

        try
        {
            string path = await _fileReceiver.ReceiveAsync(file, server).ConfigureAwait(false);
            SendFileStatus(file.TransferId, "SAVED", null, path);
            Post(() =>
            {
                if (_disposed || IsWorkspaceHidden)
                {
                    return;
                }

                // v1.19+: several files in a row → one combined notice (the popup is single-instance)
                string text = _receivedFiles.Add(Path.GetFileName(path), DateTime.UtcNow);
                ShowTeacherMessage(new TeacherMessage(text, file.From, _receivedFiles.Count > 1 ? 20 : 12));
            });
        }
        catch (Exception ex) when (ex is not OutOfMemoryException)
        {
            Log.Warn($"FILE_PUSH {file.TransferId} failed: {ex.Message}");
            SendFileStatus(file.TransferId, "FAILED", ex is WorkspaceHttpException { StatusCode: HttpStatusCode.Forbidden }
                ? "Máy chủ từ chối (token không hợp lệ)" : ex.Message, null);
        }
    }

    /// <summary>v1.7 CANCEL_POWER: close the countdown and tell the student the machine stays on.</summary>
    private void OnPowerCancelled()
    {
        bool wasShown = _powerPopup is { IsDisposed: false, Visible: true };
        _powerPopup?.Close();
        _powerPopup = null;
        Log.Info("CANCEL_POWER: pending reboot / shutdown aborted");
        if (wasShown)
        {
            ShowTeacherMessage(new TeacherMessage($"{Core.AgentTerms.Current.ManagerCap} đã hủy lệnh – máy tiếp tục hoạt động bình thường.",
                TeacherMessage.DefaultFrom, 8));
        }
    }

    // =====================================================================
    // v1.8 class roster + room code + waiting room (UI thread) – independent of AgentState and the fail-safe
    // =====================================================================

    /// <summary>Lock screen, exam Kiosk or lecture viewer: the join window is never auto-opened over / under them.</summary>
    private bool IsJoinBlocked => _state.IsInputLocked || _exam.IsKioskOpen;

    private bool IsJoinWindowOpen => _joinForm is { IsDisposed: false };

    private void OnStudentStatus(StudentStatus next)
    {
        StudentStatus previous = _presence.Update(next);
        JoinUiDecision d = StudentJoinPolicy.Decide(previous, next,
            new JoinUiContext(IsJoinBlocked, IsJoinWindowOpen, _dismissedSessionId, _lastGreetedKey));
        string sessionText = next.Session?.Id.ToString(System.Globalization.CultureInfo.InvariantCulture) ?? "none";
        Log.Info($"STUDENT_STATUS {next.State} session={sessionText}" +
                 (next.Student != null ? $" student={next.Student.Code}" : string.Empty) +
                 (next.Error != null ? $" error='{next.Error}'" : string.Empty));

        if (d.CloseWindow)
        {
            CloseJoinWindow();
        }
        else if (IsJoinWindowOpen)
        {
            _joinForm!.ApplyStatus(next);
        }

        if (d.OpenWindow)
        {
            OpenJoinWindow();
        }

        AgentTerms t = AgentTerms.Current;
        if (d.Greet && next.Session != null)
        {
            _lastGreetedKey = StudentJoinPolicy.GreetKey(next);
            string name = next.Student is { Name.Length: > 0 } s ? s.Name : next.Student?.Code ?? t.User;
            _tray.ShowStudentBalloon($"Đã vào {t.Session} “{next.Session.Title}” – xin chào {name}");
        }

        if (d.NotifyRejected)
        {
            _tray.ShowStudentBalloon($"{t.ManagerCap} đã từ chối yêu cầu vào {t.Session}. Mở biểu tượng khay để thử lại.", warning: true);
        }

        _tray.SetStudentItem(StudentJoinPolicy.TrayItem(next));
        PrefillWorkspaceStudent(); // v1.10: Mã / Họ tên in the exercise timer
    }

    /// <summary>Disconnect / fail-safe: "no session" until the server says otherwise. Never throws.</summary>
    private void ResetStudent(string reason)
    {
        StudentStatus previous = _presence.Reset();
        if (previous.HasSession)
        {
            Log.Info($"Session user reset ({reason})");
        }

        CloseJoinWindow();
        try
        {
            _tray.SetStudentItem(null);
        }
        catch (Exception ex)
        {
            Log.Warn("Tray student item reset failed", ex);
        }
    }

    private void OpenJoinWindow()
    {
        StudentStatus status = _presence.Current;
        if (status.Session == null || IsJoinBlocked)
        {
            return;
        }

        if (IsJoinWindowOpen)
        {
            _joinForm!.ApplyStatus(status with { Error = null, RetryAfterSeconds = 0 });
            _joinForm.Activate();
            return;
        }

        var form = new StudentJoinForm(
            request => _client.SendAsync(Opcodes.StudentJoin, ProtocolJson.Serialize(request)), // write lock inside
            () => _client.SendAsync(Opcodes.StudentLeave));
        form.ApplyStatus(status with { Error = null, RetryAfterSeconds = 0 });
        form.FormClosed += (_, _) =>
        {
            if (form.ClosedByUser)
            {
                _dismissedSessionId = form.SessionId; // do not pop up again for this session
            }

            if (ReferenceEquals(_joinForm, form))
            {
                _joinForm = null;
            }
            // a modeless Form disposes itself after Close()
        };
        _joinForm = form;
        form.Show();
        form.Activate();
    }

    private void CloseJoinWindow()
    {
        StudentJoinForm? form = _joinForm;
        _joinForm = null;
        if (form is { IsDisposed: false })
        {
            try
            {
                form.CloseByController();
            }
            catch (Exception ex)
            {
                Log.Warn("Closing the join window failed", ex);
            }
        }
    }

    private void CloseJoinWindowIfBlocked()
    {
        if (IsJoinWindowOpen && IsJoinBlocked)
        {
            CloseJoinWindow();
        }
    }

    private void OnTrayJoin()
    {
        if (_disposed)
        {
            return;
        }

        _dismissedSessionId = null;
        OpenJoinWindow();
    }

    private void OnTrayLeave()
    {
        StudentStatus status = _presence.Current;
        if (_disposed || status.State != StudentState.Admitted)
        {
            return;
        }

        _dismissedSessionId = status.Session?.Id; // the NONE reply must not pop the join window up again
        Log.Info("Tray: STUDENT_LEAVE");
        _client.Post(Opcodes.StudentLeave);
    }

    /// <summary>AgentTerms.Changed may fire on the network thread.</summary>
    private void OnTermsChanged() => Post(() => _tray.SetStudentItem(StudentJoinPolicy.TrayItem(_presence.Current)));

    // =====================================================================
    // v1.10 practice exercise timer (UI thread) – independent of AgentState, the hook and the fail-safe
    // =====================================================================

    private bool IsWorkspaceHidden => _state.IsKioskModeActive || _exam.IsKioskOpen;

    private void ApplyWorkspace(WorkspaceView? view)
    {
        if (view == null)
        {
            CloseWorkspaceForm();
            return;
        }

        if (_workspaceForm is { IsDisposed: false } && _workspaceForm.WorkspaceId != view.WorkspaceId)
        {
            CloseWorkspaceForm(); // another exercise: the old timer closes (its folder stays)
        }

        if (_workspaceForm == null || _workspaceForm.IsDisposed)
        {
            _workspaceForm = new WorkspaceTimerForm((code, name) => _workspace.SetStudent(code, name));
            _workspaceForm.SetView(view);
            PrefillWorkspaceStudent();
        }
        else
        {
            _workspaceForm.SetView(view);
        }

        UpdateWorkspaceVisibility();
    }

    private void UpdateWorkspaceVisibility()
    {
        if (_disposed || _workspaceForm is not { IsDisposed: false } form)
        {
            return;
        }

        try
        {
            if (IsWorkspaceHidden)
            {
                form.HideTimer();
            }
            else if (!form.Visible)
            {
                form.ShowTimer();
            }
        }
        catch (Exception ex)
        {
            Log.Error("Workspace timer update failed", ex);
        }
    }

    private void PrefillWorkspaceStudent()
    {
        if (_workspaceForm is not { IsDisposed: false } form)
        {
            return;
        }

        StudentIdentity? who = StudentStatus.KioskPrefill(_presence.Current);
        if (who != null)
        {
            form.Prefill(who.Code, who.Name);
        }
    }

    private void CloseWorkspaceForm()
    {
        WorkspaceTimerForm? form = _workspaceForm;
        _workspaceForm = null;
        if (form is { IsDisposed: false })
        {
            try
            {
                form.Close();
                form.Dispose();
            }
            catch (Exception ex)
            {
                Log.Warn("Closing the workspace timer failed", ex);
            }
        }
    }

    // =====================================================================
    // v1.11 "Nhắn giảng viên & Giơ tay" (UI thread, docs/04 §16) – independent of AgentState, the hook and the fail-safe
    // =====================================================================

    /// <summary>No chat window / hand badge / tray items during a Kiosk exam (the Server ignores them there too).</summary>
    private bool IsChatBlocked => _state.IsKioskModeActive || _exam.IsKioskOpen;

    /// <summary>
    /// Applies connection / exam / hand state to the tray, the chat window and the badge. Idempotent and cheap (also run
    /// by the 1 s tick). Never throws: it runs inside ApplyState, including the fail-safe path.
    /// </summary>
    private void UpdateChatUi()
    {
        if (_disposed)
        {
            return;
        }

        try
        {
            bool blocked = IsChatBlocked;
            bool connected = _connected;
            HandStatus hand = _hand.Current;
            _tray.SetChatItems(ChatTrayRules.Compute(connected, blocked, hand.Raised));

            if (blocked)
            {
                CloseChatForm();
            }
            else
            {
                foreach (ChatForm? f in new[] { _chatForm, _adminChatForm })
                {
                    if (f is { IsDisposed: false } form)
                    {
                        form.SetConnected(connected);
                        form.SetHand(hand);
                    }
                }
            }

            if (hand.Raised && connected && !blocked)
            {
                _handBadge ??= new HandBadgeForm(OnBadgeClicked);
                int? below = _remoteBadge is { IsDisposed: false, Visible: true } rb ? rb.Bounds.Bottom : null;
                _handBadge.ShowBadge(HandState.BadgeText(hand), below);
            }
            else
            {
                _handBadge?.HideBadge();
            }
        }
        catch (Exception ex)
        {
            Log.Error("Chat / hand UI update failed", ex);
        }
    }

    private void OnHandState(HandUpdate update)
    {
        HandEffect effect = _hand.Apply(update);
        Log.Info($"HAND_STATE raised={update.Raised} position={update.Position} reason={update.Reason}" +
                 (update.LoweredBy != null ? $" by='{update.LoweredBy}'" : string.Empty));
        if (effect.Toast != null && !IsChatBlocked)
        {
            _tray.ShowStudentBalloon(effect.Toast);
        }

        UpdateChatUi();
    }

    /// <summary>
    /// Opens (or brings up) the chat window; <paramref name="replyTo"/> = teacher messageId being answered.
    /// v1.22: <paramref name="admin"/> = the separate conversation with the administrator (own window and log).
    /// </summary>
    private void OpenChat(string? replyTo, bool admin = false)
    {
        if (_disposed || IsChatBlocked)
        {
            return;
        }

        ChatForm? current = admin ? _adminChatForm : _chatForm;
        if (current is not { IsDisposed: false } form)
        {
            form = admin
                ? new ChatForm(_adminChatLog, (text, reply) => SendStudentMessage(text, reply, toAdmin: true), SendHandRaise, admin: true)
                : new ChatForm(_chatLog, (text, reply) => SendStudentMessage(text, reply), SendHandRaise);
            ChatForm created = form;
            created.FormClosed += (_, _) =>
            {
                if (ReferenceEquals(_chatForm, created))
                {
                    _chatForm = null;
                }
                else if (ReferenceEquals(_adminChatForm, created))
                {
                    _adminChatForm = null;
                }
                // a modeless Form disposes itself after Close()
            };
            if (admin)
            {
                _adminChatForm = created;
            }
            else
            {
                _chatForm = created;
            }
        }

        form.SetConnected(_connected);
        form.SetHand(_hand.Current);
        if (replyTo != null)
        {
            form.SetReplyTo(replyTo);
        }

        if (!form.Visible)
        {
            form.Show();
        }

        if (form.WindowState == FormWindowState.Minimized)
        {
            form.WindowState = FormWindowState.Normal;
        }

        form.Activate();
    }

    private void CloseChatForm()
    {
        CloseChatForm(_chatForm);
        _chatForm = null;
        CloseChatForm(_adminChatForm); // v1.22
        _adminChatForm = null;
    }

    private static void CloseChatForm(ChatForm? form)
    {
        if (form is { IsDisposed: false })
        {
            try
            {
                form.Close();
                form.Dispose();
            }
            catch (Exception ex)
            {
                Log.Warn("Closing the chat window failed", ex);
            }
        }
    }

    /// <summary>Chat window "Gửi" → <c>STUDENT_MESSAGE</c> (write lock inside SendAsync).</summary>
    private ChatSendResult SendStudentMessage(string text, string? replyTo, bool toAdmin = false)
    {
        if (IsChatBlocked)
        {
            return ChatSendResult.Blocked;
        }

        if (!_connected)
        {
            return ChatSendResult.Offline;
        }

        StudentMessagePayload? payload = StudentMessagePayload.Create(text, replyTo, StudentStatus.KioskPrefill(_presence.Current), toAdmin);
        if (payload == null)
        {
            return ChatSendResult.Empty;
        }

        if (!_messageThrottle.TryAcquire(Environment.TickCount64))
        {
            return ChatSendResult.Throttled;
        }

        _client.Post(Opcodes.StudentMessage, ProtocolJson.Serialize(payload));
        (toAdmin ? _adminChatLog : _chatLog).AddOwn(payload.Text, DateTimeOffset.Now, payload.ReplyTo);
        Log.Info($"STUDENT_MESSAGE sent{(toAdmin ? " to the administrator" : string.Empty)} ({payload.Text.Length} chars{(payload.ReplyTo != null ? ", reply to " + payload.ReplyTo : string.Empty)})");
        return ChatSendResult.Sent;
    }

    /// <summary>"✋ Giơ tay" / "Hạ tay" → <c>HAND_RAISE</c>. The state changes only when <c>HAND_STATE</c> comes back.</summary>
    private ChatSendResult SendHandRaise(bool raised, string? note)
    {
        if (IsChatBlocked)
        {
            return ChatSendResult.Blocked;
        }

        if (!_connected)
        {
            return ChatSendResult.Offline;
        }

        if (!_handThrottle.TryAcquire(Environment.TickCount64))
        {
            return ChatSendResult.Throttled;
        }

        HandRaisePayload payload = HandRaisePayload.Create(raised, note);
        _client.Post(Opcodes.HandRaise, ProtocolJson.Serialize(payload));
        Log.Info($"HAND_RAISE raised={raised}{(payload.Note != null ? " (with note)" : string.Empty)}");
        return ChatSendResult.Sent;
    }

    private void OnTrayHandToggle()
    {
        if (_disposed)
        {
            return;
        }

        ChatSendResult result = SendHandRaise(!_hand.Current.Raised, null);
        if (result == ChatSendResult.Throttled)
        {
            _tray.ShowStudentBalloon(ChatTexts.Throttled);
        }
    }

    private void OnTrayChat() => OpenChat(null);

    private void OnTrayAdminChat() => OpenChat(null, admin: true); // v1.22

    private void OnBadgeClicked()
    {
        if (!_disposed && _hand.Current.Raised)
        {
            _ = SendHandRaise(false, null);
        }
    }

    // =====================================================================
    // Focus mode (docs/04 §13) – enforcer runs on its own ThreadPool timer, never on the UI thread
    // =====================================================================

    private AppPolicyEnforcer CreateFocusEnforcer()
    {
        int sessionId;
        string ownName;
        using (var self = System.Diagnostics.Process.GetCurrentProcess())
        {
            sessionId = self.SessionId;
            ownName = self.ProcessName;
        }

        return new AppPolicyEnforcer(
            new WindowsProcessPlatform(),
            report =>
            {
                _client.Post(Opcodes.AppBlocked, ProtocolJson.Serialize(report)); // write lock inside SendAsync
                // v1.8.9: đang thi → báo thêm vi phạm TOOL_BLOCKED (còi cho giảng viên); UI thread
                Post(() => _exam.ReportToolBlocked(report.ProcessName, report.Action, report.Error));
            },
            text => Post(() => _tray.ShowAppBlockedBalloon(text)),
            () => _client.LastServerPacketMs,
            Environment.ProcessId,
            ownName,
            sessionId);
    }

    // =====================================================================

    private void OnExit(object? sender, EventArgs e)
    {
        _hook.UninstallHook();
        _taskManagerPolicy.Release(); // docs/07 §1b: never leave Task Manager disabled after a normal exit
    }

    /// <summary>
    /// UI thread (one long-lived thread, docs/04 §5): keep the display/system awake while the teacher watches
    /// (remote session or thumbnail grid) on a live connection; otherwise back to ES_CONTINUOUS only.
    /// </summary>
    private void UpdateKeepAwake()
    {
        if (_disposed)
        {
            return;
        }

        _keepAwake.Apply(KeepAwake.ShouldKeepAwake(_capturer.IsRunning && !_testCaptureActive, _thumbnails.IsRunning, _connected));
    }

    internal static string GetVersion()
    {
        string version = Application.ProductVersion;
        int plus = version.IndexOf('+');
        return plus >= 0 ? version[..plus] : version;
    }
}
