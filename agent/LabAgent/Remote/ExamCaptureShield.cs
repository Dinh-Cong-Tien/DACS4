using System.Runtime.InteropServices;
using LabAgent.Logging;

namespace LabAgent.Remote;

/// <summary>
/// v1.8.9 thi nghiêm ngặt (docs/04 §3a): cửa sổ bài thi dùng <c>SetWindowDisplayAffinity(WDA_MONITOR)</c> → mọi API
/// chụp màn hình (GDI, Desktop Duplication, Graphics Capture – Print Screen, Snipping Tool, OBS, Discord / Zalo chia sẻ
/// màn hình, UltraViewer, TeamViewer…) chỉ nhận được màu ĐEN ở vùng cửa sổ. Không dùng WDA_EXCLUDEFROMCAPTURE vì khi đó
/// ảnh chụp thấy màn hình nền phía sau (gây hiểu nhầm). Ảnh chụp của chính Agent cũng đen → khung thay thế hiện
/// "Đang làm bài kiểm tra" (<see cref="PlaceholderRenderer"/> đọc <see cref="Active"/>).
/// </summary>
public static class ExamCaptureShield
{
    private const uint WDA_NONE = 0x0;
    private const uint WDA_MONITOR = 0x1;

    private static volatile bool _active;

    /// <summary>Đang có cửa sổ bài thi được bảo vệ (đọc từ luồng chụp màn hình).</summary>
    public static bool Active => _active;

    /// <summary>v1.22: false – giảng viên xem được màn hình sinh viên làm bài (ảnh thu nhỏ, Điều khiển, bằng chứng).</summary>
    public const bool Enabled = false;

    public static void Protect(IntPtr hwnd)
    {
        if (!Enabled)
        {
            return;
        }

        _active = true;
        if (hwnd == IntPtr.Zero)
        {
            return;
        }

        if (!SetWindowDisplayAffinity(hwnd, WDA_MONITOR))
        {
            Log.Warn($"SetWindowDisplayAffinity(WDA_MONITOR) failed (error {Marshal.GetLastWin32Error()}) – screenshots of the exam are not blocked");
        }
        else
        {
            Log.Info("Exam window protected from screen capture (WDA_MONITOR)");
        }
    }

    public static void Release(IntPtr hwnd)
    {
        _active = false;
        if (hwnd != IntPtr.Zero)
        {
            SetWindowDisplayAffinity(hwnd, WDA_NONE);
        }
    }

    [DllImport("user32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool SetWindowDisplayAffinity(IntPtr hWnd, uint dwAffinity);
}
