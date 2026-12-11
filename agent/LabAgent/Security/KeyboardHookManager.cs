using System.ComponentModel;
using System.Runtime.InteropServices;
using LabAgent.Logging;

namespace LabAgent.Security;

/// <summary>
/// WH_KEYBOARD_LL hook swallowing Alt+Tab, Alt+Esc, Alt+F4, Win, Ctrl+Esc (docs/04 §2, task 5.2).
/// Rules: delegate kept in a field (GC), installed on the UI thread, callback &lt; 50 ms with no IO,
/// <c>volatile Blocking</c> checked first (the Fail-safe only lowers it from the timer thread),
/// Install/Uninstall idempotent and Install always re-arms <c>Blocking = true</c>.
/// Only <c>AgentState.UpdateHook()</c> (installed while input-locked: Kiosk, Locked or broadcast), the Fail-safe and
/// process exit call Install/Uninstall.
/// </summary>
public sealed class KeyboardHookManager : Core.IKeyboardHook, IDisposable
{
    private const int WH_KEYBOARD_LL = 13;
    private const int WH_MOUSE_LL = 14;
    private const int LLKHF_ALTDOWN = 0x20;
    private const int LLKHF_INJECTED = 0x10;
    private const int LLKHF_UP = 0x80;
    private const int LLMHF_INJECTED = 0x01;
    private const int VK_TAB = 0x09;
    private const int VK_ESCAPE = 0x1B;
    private const int VK_F4 = 0x73;
    private const int VK_LWIN = 0x5B;
    private const int VK_RWIN = 0x5C;
    private const int VK_CONTROL = 0x11;
    private const int VK_SNAPSHOT = 0x2C;

    // Rule 1: the delegate lives as long as this object, so the GC can never collect it while the hook is set.
    private readonly LowLevelKeyboardProc _proc;
    private readonly LowLevelKeyboardProc _mouseProc; // v1.8.4: same signature (nCode, wParam, lParam)
    private IntPtr _hook = IntPtr.Zero;
    private IntPtr _mouseHook = IntPtr.Zero;
    private volatile bool _blocking;
    private volatile bool _freezeAll;
    private int _installFailures;

    public KeyboardHookManager()
    {
        _proc = HookCallback;
        _mouseProc = MouseHookCallback;
    }

    /// <summary>
    /// v1.8.4 screen lock (docs/04 §3): swallow every PHYSICAL key and mouse event; injected input (remote control via
    /// SendInput) passes. The WH_MOUSE_LL hook is installed together with the keyboard hook and is a pass-through unless
    /// this is true. Any thread may set it; the Fail-safe lowering <see cref="Blocking"/> overrides it.
    /// </summary>
    public bool FreezeAll
    {
        get => _freezeAll;
        set => _freezeAll = value;
    }

    public bool IsMouseHookInstalled => _mouseHook != IntPtr.Zero;

    private volatile bool _blockInjected;
    private volatile bool _blockAllKeys;

    /// <summary>
    /// v1.8.9 thi nghiêm ngặt: chặn MỌI phím / chuột do phần mềm "tiêm" vào (UltraViewer, TeamViewer, AnyDesk, macro…)
    /// – chỉ bàn phím / chuột thật của người ngồi máy còn tác dụng. Fail-safe (Blocking = false) thả hết.
    /// </summary>
    public bool BlockInjected
    {
        get => _blockInjected;
        set => _blockInjected = value;
    }

    /// <summary>v1.8.9: màn hình câu hỏi của bài thi – khóa TOÀN BỘ bàn phím (bài trắc nghiệm chỉ dùng chuột).</summary>
    public bool BlockAllKeys
    {
        get => _blockAllKeys;
        set => _blockAllKeys = value;
    }

    /// <summary>
    /// Pure: a key RELEASE that must pass even while keys are blocked. A key held when the lock / question screen
    /// started (Shift, Ctrl, Alt…) had its key-down delivered; swallowing its key-up left Windows believing it is still
    /// held after the unlock (stuck modifier: every click became Shift+click, typing came out in capitals). A key-up
    /// cannot type or trigger a shortcut, except Win (Start menu opens on release), Print Screen and Esc (Ctrl+Esc), which
    /// stay blocked as before.
    /// </summary>
    public static bool IsPassThroughKeyUp(int vk, int flags)
        => (flags & LLKHF_UP) != 0 && vk is not (VK_LWIN or VK_RWIN or VK_SNAPSHOT or VK_ESCAPE);

    /// <summary>v1.8.4 (pure): screen-lock decision for one key event (physical swallowed, releases / injected pass).</summary>
    public static bool ShouldBlockFrozenKey(int vk, int flags) => !IsPassThroughKeyUp(vk, flags) && ShouldBlockFrozenKey(flags);

    /// <summary>v1.8.9 (pure): quyết định cho 1 sự kiện phím khi đang thi.</summary>
    public static bool ShouldBlockExamKey(int vk, int flags, bool ctrlDown, bool blockInjected, bool blockAllKeys)
    {
        if (IsPassThroughKeyUp(vk, flags))
        {
            return false;
        }

        if (blockInjected && (flags & LLKHF_INJECTED) != 0)
        {
            return true;
        }

        return blockAllKeys || ShouldBlock(vk, flags, ctrlDown);
    }

    /// <summary>v1.8.9 (pure): chuột – đóng băng chặn chuột thật; thi chặn chuột "tiêm".</summary>
    public static bool ShouldBlockMouse(int flags, bool freezeAll, bool blockInjected)
    {
        bool injected = (flags & LLMHF_INJECTED) != 0;
        return (freezeAll && !injected) || (blockInjected && injected);
    }

    private void InstallMouseHook()
    {
        if (_mouseHook != IntPtr.Zero)
        {
            return;
        }

        _mouseHook = SetWindowsHookEx(WH_MOUSE_LL, _mouseProc, GetModuleHandle(null), 0);
        if (_mouseHook == IntPtr.Zero)
        {
            Log.Warn("Mouse hook install failed; will retry", new Win32Exception(Marshal.GetLastWin32Error()));
        }
    }

    /// <summary>When false the callback passes every key through immediately (Fail-safe can flip it from any thread).</summary>
    public bool Blocking
    {
        get => _blocking;
        set => _blocking = value;
    }

    public bool IsInstalled => _hook != IntPtr.Zero;

    /// <summary>Installs the hook (UI thread) if needed and ALWAYS re-arms <see cref="Blocking"/> = true.</summary>
    public void InstallHook()
    {
        _blocking = true;
        InstallMouseHook(); // v1.8.4: idempotent, retried on every ApplyState / watchdog tick like the keyboard hook
        if (_hook != IntPtr.Zero)
        {
            return;
        }

        _hook = SetWindowsHookEx(WH_KEYBOARD_LL, _proc, GetModuleHandle(null), 0);
        if (_hook == IntPtr.Zero)
        {
            // Retried on the next ApplyState / watchdog tick while hooking is required; log the 1st and every 30th.
            int failures = ++_installFailures;
            if (failures == 1 || failures % 30 == 0)
            {
                Log.Error($"SetWindowsHookEx failed (attempt {failures}); will retry", new Win32Exception(Marshal.GetLastWin32Error()));
            }
        }
        else
        {
            Log.Info(_installFailures > 0 ? $"Keyboard hook installed after {_installFailures} failed attempt(s)" : "Keyboard hook installed");
            _installFailures = 0;
        }
    }

    /// <summary>
    /// Replaces the installed hook with a fresh one (UI thread): new hook first, then the old handle is unhooked, so
    /// there is no unprotected gap. Not installed → plain install. On failure the old handle is kept.
    /// </summary>
    public void ReinstallHook()
    {
        _blocking = true;
        IntPtr old = _hook;
        if (old == IntPtr.Zero)
        {
            InstallHook();
            return;
        }

        IntPtr fresh = SetWindowsHookEx(WH_KEYBOARD_LL, _proc, GetModuleHandle(null), 0);
        if (fresh == IntPtr.Zero)
        {
            Log.Warn("Keyboard hook reinstall failed; keeping the existing handle", new Win32Exception(Marshal.GetLastWin32Error()));
            return;
        }

        _hook = fresh;
        UnhookWindowsHookEx(old); // fails harmlessly if Windows already removed it
        // v1.8.4: Windows drops a slow mouse hook the same way – replace it too (new first, then unhook the old one)
        IntPtr oldMouse = _mouseHook;
        IntPtr freshMouse = SetWindowsHookEx(WH_MOUSE_LL, _mouseProc, GetModuleHandle(null), 0);
        if (freshMouse != IntPtr.Zero)
        {
            _mouseHook = freshMouse;
            if (oldMouse != IntPtr.Zero)
            {
                UnhookWindowsHookEx(oldMouse);
            }
        }

        Log.Debug("Keyboard hook reinstalled");
    }

    /// <summary>Removes the hook; safe to call any number of times.</summary>
    public void UninstallHook()
    {
        _blocking = false;
        IntPtr mouse = Interlocked.Exchange(ref _mouseHook, IntPtr.Zero);
        if (mouse != IntPtr.Zero)
        {
            UnhookWindowsHookEx(mouse);
        }

        IntPtr hook = Interlocked.Exchange(ref _hook, IntPtr.Zero);
        if (hook != IntPtr.Zero)
        {
            UnhookWindowsHookEx(hook);
            Log.Info("Keyboard hook removed");
        }
    }

    public void Dispose() => UninstallHook();

    /// <summary>Pure decision used by the callback (unit-testable): should this key event be swallowed?</summary>
    public static bool ShouldBlock(int vk, int flags, bool ctrlDown)
    {
        bool alt = (flags & LLKHF_ALTDOWN) != 0;
        return vk switch
        {
            VK_TAB or VK_F4 => alt,                       // Alt+Tab, Alt+F4
            VK_ESCAPE => alt || ctrlDown,                 // Alt+Esc, Ctrl+Esc
            VK_LWIN or VK_RWIN => true,                   // Win keys
            VK_SNAPSHOT => true,                          // v1.8.9: Print Screen (chụp màn hình khi khóa / thi / trình chiếu)
            _ => false,
        };
    }

    private IntPtr HookCallback(int nCode, IntPtr wParam, IntPtr lParam)
    {
        if (!_blocking || nCode < 0)
        {
            return CallNextHookEx(IntPtr.Zero, nCode, wParam, lParam);
        }

        int vk = Marshal.ReadInt32(lParam);        // KBDLLHOOKSTRUCT.vkCode
        int flags = Marshal.ReadInt32(lParam, 8);  // KBDLLHOOKSTRUCT.flags
        if (_freezeAll)
        {
            // v1.8.4 screen lock: every physical key swallowed, injected keys (remote control) pass
            return ShouldBlockFrozenKey(vk, flags) ? (IntPtr)1 : CallNextHookEx(IntPtr.Zero, nCode, wParam, lParam);
        }

        bool ctrl = vk == VK_ESCAPE && GetAsyncKeyState(VK_CONTROL) < 0;
        if (ShouldBlockExamKey(vk, flags, ctrl, _blockInjected, _blockAllKeys))
        {
            return (IntPtr)1;
        }

        return CallNextHookEx(IntPtr.Zero, nCode, wParam, lParam);
    }

    /// <summary>v1.8.4 (pure): while frozen, a key event is swallowed unless it was injected (SendInput).</summary>
    public static bool ShouldBlockFrozenKey(int flags) => (flags & LLKHF_INJECTED) == 0;

    /// <summary>v1.8.4 (pure): while frozen, a mouse event is swallowed unless it was injected (SendInput).</summary>
    public static bool ShouldBlockFrozenMouse(int flags) => (flags & LLMHF_INJECTED) == 0;

    private IntPtr MouseHookCallback(int nCode, IntPtr wParam, IntPtr lParam)
    {
        if (!_blocking || (!_freezeAll && !_blockInjected) || nCode < 0)
        {
            return CallNextHookEx(IntPtr.Zero, nCode, wParam, lParam);
        }

        int flags = Marshal.ReadInt32(lParam, 12); // MSLLHOOKSTRUCT.flags (after pt 8 B + mouseData 4 B)
        return ShouldBlockMouse(flags, _freezeAll, _blockInjected) ? (IntPtr)1 : CallNextHookEx(IntPtr.Zero, nCode, wParam, lParam);
    }

    private delegate IntPtr LowLevelKeyboardProc(int nCode, IntPtr wParam, IntPtr lParam);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern IntPtr SetWindowsHookEx(int idHook, LowLevelKeyboardProc lpfn, IntPtr hMod, uint dwThreadId);

    [DllImport("user32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool UnhookWindowsHookEx(IntPtr hhk);

    [DllImport("user32.dll")]
    private static extern IntPtr CallNextHookEx(IntPtr hhk, int nCode, IntPtr wParam, IntPtr lParam);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
    private static extern IntPtr GetModuleHandle(string? lpModuleName);

    [DllImport("user32.dll")]
    private static extern short GetAsyncKeyState(int vKey);
}
