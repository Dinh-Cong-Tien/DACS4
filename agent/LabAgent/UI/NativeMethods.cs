using System.Runtime.InteropServices;

namespace LabAgent.UI;

/// <summary>Win32 calls needed by the UI layer only (the keyboard hook has its own interop, Task 5.2).</summary>
internal static class NativeMethods
{
    private const int VK_TAB = 0x09;
    private const int VK_LEFT = 0x25;
    private const int VK_UP = 0x26;
    private const int VK_RIGHT = 0x27;
    private const int VK_DOWN = 0x28;

    [DllImport("user32.dll")]
    internal static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll", SetLastError = true)]
    internal static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

    [DllImport("user32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    internal static extern bool DestroyIcon(IntPtr hIcon);

    [DllImport("user32.dll")]
    private static extern short GetKeyState(int nVirtKey);

    /// <summary>True when the current foreground window belongs to this process (or there is none we can read).</summary>
    internal static bool ForegroundBelongsToThisProcess()
    {
        IntPtr hwnd = GetForegroundWindow();
        if (hwnd == IntPtr.Zero)
        {
            // Transitional state or the secure desktop (Ctrl+Alt+Del): treat as foreign.
            return false;
        }

        GetWindowThreadProcessId(hwnd, out uint pid);
        return pid == (uint)Environment.ProcessId;
    }

    internal static bool IsKeyboardNavigationKeyDown()
    {
        return GetKeyState(VK_TAB) < 0 || GetKeyState(VK_UP) < 0 || GetKeyState(VK_DOWN) < 0
            || GetKeyState(VK_LEFT) < 0 || GetKeyState(VK_RIGHT) < 0;
    }
}
