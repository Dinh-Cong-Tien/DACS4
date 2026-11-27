namespace LabAgent.Core;

/// <summary>
/// v1.8.2 "chế độ ứng dụng" (docs/04 §0b): the tray "Thoát" item. Quitting is refused while the machine is
/// input-locked (screen lock, exam Kiosk or lecture broadcast) so a student cannot escape what the teacher started;
/// otherwise the agent exits and the Server marks the machine offline.
/// </summary>
public static class AppModeExit
{
    public const string ExitText = "Thoát Hybrid LabMaster";
    public const string BlockedText = "Thoát (đang bị khóa / thi / trình chiếu)";

    public const string StartedBalloon =
        "Đã mở Hybrid LabMaster – máy đang kết nối tới người quản lý. Muốn tắt: chuột phải biểu tượng này → Thoát.";

    /// <summary>Text + enabled state of the tray item for the current state.</summary>
    public static (string Text, bool Enabled) Item(bool inputLocked)
        => inputLocked ? (BlockedText, false) : (ExitText, true);
}
