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
    private const int LLKHF_ALTDOWN = 0x20;
    private const int VK_TAB = 0x09;
    private const int VK_ESCAPE = 0x1B;
    private const int VK_F4 = 0x73;
    private const int VK_LWIN = 0x5B;
    private const int VK_RWIN = 0x5C;
    private const int VK_CONTROL = 0x11;

    // Rule 1: the delegate lives as long as this object, so the GC can never collect it while the hook is set.
    private readonly LowLevelKeyboardProc _proc;
    private IntPtr _hook = IntPtr.Zero;
    private volatile bool _blocking;
    private int _installFailures;

    public KeyboardHookManager()
    {
        _proc = HookCallback;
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
        Log.Debug("Keyboard hook reinstalled");
    }

    /// <summary>Removes the hook; safe to call any number of times.</summary>
    public void UninstallHook()
    {
        _blocking = false;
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
        bool ctrl = vk == VK_ESCAPE && GetAsyncKeyState(VK_CONTROL) < 0;
        if (ShouldBlock(vk, flags, ctrl))
        {
            return (IntPtr)1;
        }

        return CallNextHookEx(IntPtr.Zero, nCode, wParam, lParam);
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
