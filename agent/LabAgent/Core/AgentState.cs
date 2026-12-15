using System.Net;

namespace LabAgent.Core;

/// <summary>What <c>UpdateHook()</c> drives (the real implementation is <see cref="Security.KeyboardHookManager"/>).</summary>
public interface IKeyboardHook
{
    bool Blocking { get; set; }

    bool IsInstalled { get; }

    /// <summary>Installs if needed and always re-arms <see cref="Blocking"/> = true.</summary>
    void InstallHook();

    /// <summary>
    /// Replaces an installed hook with a fresh one (new SetWindowsHookEx, then unhook the old handle). Windows silently
    /// removes a LL hook whose callback exceeded LowLevelHooksTimeout (e.g. while the UI thread built a heavy Form)
    /// without clearing our handle, so <see cref="IsInstalled"/> cannot detect it. Re-arms <see cref="Blocking"/>.
    /// </summary>
    void ReinstallHook();

    void UninstallHook();

    /// <summary>
    /// v1.8.4 khóa máy kiểu "đóng băng" (docs/04 §3): true → swallow EVERY physical key and mouse event (the screen
    /// stays as it is), while injected input (<c>SendInput</c> of the teacher's remote control) still passes. false →
    /// only the shortcut set (Kiosk / lecture). Ignored while <see cref="Blocking"/> is false (Fail-safe).
    /// </summary>
    bool FreezeAll { get; set; }

    /// <summary>v1.8.9 thi nghiêm ngặt: chặn mọi phím / chuột "tiêm" (phần mềm điều khiển từ xa, macro).</summary>
    bool BlockInjected { get; set; }

    /// <summary>v1.8.9: màn hình câu hỏi – khóa toàn bộ bàn phím (chỉ dùng chuột).</summary>
    bool BlockAllKeys { get; set; }
}

/// <summary>
/// HKCU <c>DisableTaskMgr</c> policy driven by <see cref="AgentState.UpdateHook"/> (docs/07 §1b). The real
/// implementation is <see cref="Security.TaskManagerPolicyGuard"/>; it never throws (access denied → WARN).
/// Thread-safe: the fail-safe timer thread may call <see cref="Release"/> while the UI thread calls <see cref="SetLocked"/>.
/// </summary>
public interface ITaskManagerPolicy
{
    /// <summary>true → set DisableTaskMgr = 1 (remembering the previous value); false → <see cref="Release"/>.</summary>
    void SetLocked(bool locked);

    /// <summary>Restores the value the agent replaced (no-op when the agent has not set it).</summary>
    void Release();
}

/// <summary>Multicast group requested by BROADCAST_START (kept while locked / in an exam).</summary>
public sealed record BroadcastTarget(IPAddress Group, int Port)
{
    /// <summary>v1.8.1 (docs/01 §7.2): the Admin's UDP endpoints to send RX_HELLO to (empty = old Admin / LAN only).</summary>
    public IReadOnlyList<IPEndPoint> Senders { get; init; } = Array.Empty<IPEndPoint>();
}

/// <summary>
/// The agent's INTENT, separate from the Forms (docs/04 §0, task 1.5). Priority: EXAM (Kiosk) &gt; LOCKED &gt;
/// BROADCAST &gt; NORMAL. EXAM, LOCKED and BROADCAST are all INPUT-LOCKED states (keyboard hook + DisableTaskMgr):
/// while the teacher broadcasts, the lecture viewer covers every screen until BROADCAST_STOP. Flags are volatile so the watchdog timer thread can read them; they are only WRITTEN on
/// the UI thread, and every change ends with <see cref="ApplyState"/> (UI thread).
/// </summary>
public sealed class AgentState
{
    private readonly IKeyboardHook _hook;
    private readonly ITaskManagerPolicy? _taskManagerPolicy;
    private volatile bool _isScreenLocked;
    private volatile bool _isKioskModeActive;
    private volatile string? _pendingLock;
    private volatile string? _lockMessage;
    private volatile BroadcastTarget? _broadcastRequested;

    public AgentState(IKeyboardHook hook, ITaskManagerPolicy? taskManagerPolicy = null)
    {
        _hook = hook ?? throw new ArgumentNullException(nameof(hook));
        _taskManagerPolicy = taskManagerPolicy;
    }

    /// <summary>Called by <see cref="ApplyState"/> to show/hide the Forms (UI thread). Set by the controller.</summary>
    public Action? ApplyForms { get; set; }

    public bool IsScreenLocked
    {
        get => _isScreenLocked;
        set => _isScreenLocked = value;
    }

    public bool IsKioskModeActive
    {
        get => _isKioskModeActive;
        set => _isKioskModeActive = value;
    }

    /// <summary>LOCK_MACHINE received during an exam (message, never null when set); applied when the Kiosk closes.</summary>
    public string? PendingLock
    {
        get => _pendingLock;
        set => _pendingLock = value;
    }

    /// <summary>Message of the current lock (null → default text).</summary>
    public string? LockMessage
    {
        get => _lockMessage;
        set => _lockMessage = value;
    }

    /// <summary>v1.7: who locked / when / auto-unlock time of the current lock (null → no details line).</summary>
    public LockInfo? LockInfo { get; set; }

    public BroadcastTarget? BroadcastRequested
    {
        get => _broadcastRequested;
        set => _broadcastRequested = value;
    }

    /// <summary>Neither exam nor lock — the only state in which the lecture viewer may show.</summary>
    public bool IsNormal => !_isKioskModeActive && !_isScreenLocked;

    /// <summary>BROADCAST state: a lecture is requested and not superseded by EXAM / LOCKED (the viewer is shown).</summary>
    public bool IsBroadcastLocked => _broadcastRequested != null && IsNormal;

    /// <summary>
    /// EXAM, LOCKED or BROADCAST: the keyboard hook is required, DisableTaskMgr is set and the 15 s fail-safe watches
    /// (docs/04 §0, docs/07 §1). Equivalent to <c>Kiosk || Locked || BroadcastRequested != null</c>.
    /// </summary>
    public bool IsInputLocked => _isKioskModeActive || _isScreenLocked || _broadcastRequested != null;

    /// <summary>
    /// v1.8.4 (docs/04 §3): locked and not in the Kiosk → every physical key / mouse event is swallowed, the desktop stays
    /// visible and the teacher's remote control (injected input) keeps working. The Kiosk outranks the lock (PendingLock).
    /// </summary>
    public bool IsFreezeLocked => _isScreenLocked && !_isKioskModeActive;

    /// <summary>
    /// v1.8.9: Kiosk đang ở màn hình câu hỏi / nộp bài (không phải màn hình nhập mã + họ tên) → khóa toàn bộ bàn phím.
    /// Chỉ ghi trên luồng UI (ExamController), sau đó gọi <see cref="UpdateHook"/>.
    /// </summary>
    public bool ExamKeyboardLocked { get; set; }

    /// <summary>
    /// Single entry point after any change (UI thread): promote a deferred lock once the Kiosk is gone,
    /// let the controller show/hide Forms, then <see cref="UpdateHook"/>.
    /// </summary>
    public void ApplyState()
    {
        if (!_isKioskModeActive && _pendingLock is { } pending)
        {
            _isScreenLocked = true;
            _lockMessage = pending;
            _pendingLock = null;
        }

        ApplyForms?.Invoke();
        UpdateHook();
    }

    /// <summary>
    /// The hook is decided by state, never by a Form: installed iff <see cref="IsInputLocked"/> (Kiosk, Locked or a
    /// requested broadcast), re-arming Blocking. The DisableTaskMgr policy follows the same decision (it only touches
    /// the registry on a transition).
    /// </summary>
    /// <summary>v1.22: false – thi không chặn input "tiêm" (docs/04 §3a (3)).</summary>
    public const bool BlockInjectedInExam = false;

    public void UpdateHook()
    {
        bool locked = IsInputLocked;
        // v1.8.4: screen lock = freeze the user's real keyboard + mouse (no cover screen); Kiosk keeps typing answers
        _hook.FreezeAll = IsFreezeLocked;
        // v1.8.9 thi nghiêm ngặt: trong Kiosk không phần mềm nào điều khiển hộ được; màn hình câu hỏi chỉ dùng chuột
        // v1.22: KHÔNG chặn phím / chuột "tiêm" nữa – bộ gõ tiếng Việt (Unikey / EVKey) gửi ký tự có dấu bằng SendInput nên
        // sinh viên không nhập được họ tên; điều khiển từ xa của giảng viên cũng cần dùng được trong giờ thi.
        _hook.BlockInjected = BlockInjectedInExam && _isKioskModeActive;
        _hook.BlockAllKeys = _isKioskModeActive && ExamKeyboardLocked;
        if (locked)
        {
            _hook.InstallHook();
        }
        else
        {
            _hook.UninstallHook();
        }

        _taskManagerPolicy?.SetLocked(locked);
    }

    /// <summary>
    /// Call after building / showing heavy Forms on the UI thread (Kiosk, lock-screen group): if the hook is required
    /// and already installed, replace it, since Windows may have silently dropped it while the UI thread was busy.
    /// Not installed → nothing (ApplyState / the watchdog retry installs it).
    /// </summary>
    public void RefreshHook()
    {
        if (IsInputLocked && _hook.IsInstalled)
        {
            _hook.ReinstallHook();
        }
    }

    /// <summary>
    /// Fail-safe: forget lock / kiosk / pending lock / requested broadcast. The server re-sends LOCK_MACHINE,
    /// START_EXAM and BROADCAST_START after reconnecting (StateRestorer, docs/01 §4), so nothing is lost; keeping the
    /// broadcast would re-lock the machine behind the lecture viewer while the server is dead.
    /// </summary>
    public void ClearForFailSafe()
    {
        _isScreenLocked = false;
        _isKioskModeActive = false;
        _pendingLock = null;
        _broadcastRequested = null;
        ExamKeyboardLocked = false;
    }
}
