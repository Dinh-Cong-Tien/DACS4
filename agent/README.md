# LabAgent – Agent máy trạm (C# .NET 8 WinForms)

Phần giao diện phía sinh viên của Hybrid LabMaster. Đặc tả: `../docs/04_AGENT_WINDOWS_SPEC.md`.
Gồm lớp UI và runtime: kết nối TCP, Fail-safe 15s, metrics, remote (chụp màn hình + SendInput), multicast,
hook bàn phím, anti-VM, đa màn hình, luồng thi Kiosk (task 1.4, 1.5, 2.2, 2.5, 3.1, 3.3, 4.2, 5.2–5.4).

## Cấu trúc

| File | Nội dung |
| :--- | :--- |
| `LabAgent.sln`, `LabAgent/LabAgent.csproj` | WinExe, `net8.0-windows`, WinForms, PerMonitorV2 |
| `LabAgent/appsettings.json` | Cấu hình (docs/04 §0), chép cạnh `LabAgent.exe` |
| `LabAgent/Program.cs` | Mutex `Global\HybridLabMasterAgent`, khay hệ thống, các chế độ xem trước |
| `LabAgent/Config/AgentSettings.cs` | Đọc `appsettings.json` (lỗi → giá trị mặc định) |
| `LabAgent/Exam/ExamPayloads.cs` | Record JSON `START_EXAM` / `SUBMIT_EXAM` / `END_EXAM` / `EXAM_RESULT` |
| `LabAgent/Exam/ExamSession.cs` | Phiên thi: đáp án, đồng hồ (monotonic), trạng thái nộp, `BuildSubmitPayload()` |
| `LabAgent/UI/Theme.cs` | Bảng màu, font, nút, thẻ (card) dùng chung |
| `LabAgent/UI/LockScreenForm.cs` | Màn hình khóa + `LockScreenGroup` (1 form / màn hình) |
| `LabAgent/UI/ExamKioskForm.cs` | Màn hình thi Kiosk (nhập thông tin, câu hỏi, xác nhận, đang nộp, điểm, lớp phủ đa màn hình, chưa xác nhận) |
| `LabAgent/UI/VmNoticeForm.cs` | Thông báo "Không được làm bài trên máy ảo" (cửa sổ thường) |
| `LabAgent/UI/BroadcastViewerForm.cs` | Xem bài giảng toàn màn hình |
| `LabAgent/UI/TrayContext.cs` | Icon khay + cửa sổ "Thông tin" (không có mục Thoát) |
| `LabAgent/UI/Controls/*` | Control tự vẽ: câu hỏi, đáp án, lưới câu, biểu tượng, lớp modal |
| `LabAgent/Preview/UiPreview.cs` | Dữ liệu mẫu cho chế độ xem trước |
| `LabAgent/Logging/Log.cs` | Log `%LOCALAPPDATA%\HybridLabMaster\logs\agent-yyyyMMdd.log` (giữ 7 file, lỗi IO bị bỏ qua) |
| `LabAgent/Net/TcpPacket.cs`, `Opcodes.cs`, `ProtocolPayloads.cs` | Khung 8 byte (docs/01), bảng opcode, record JSON |
| `LabAgent/Net/AgentClient.cs` | TCP: connect 5s, Handshake ≤15s, PING 3s, METRICS 2s, >9s im lặng → reconnect, 3s/30s, `SemaphoreSlim` ghi |
| `LabAgent/Net/MacAddressResolver.cs` | MAC của card mang IP local của kết nối TCP |
| `LabAgent/Core/AgentState.cs` | Ý định trạng thái + `ApplyState()` / `UpdateHook()` (docs/04 §0) |
| `LabAgent/Core/AgentController.cs` | Bộ điều phối opcode, chọn form Lock/Kiosk/Broadcast, `--test-lock`, `--test-remote` |
| `LabAgent/Core/FailSafeWatchdog.cs` | Watchdog 15s (docs/07 §1) |
| `LabAgent/Exam/ExamController.cs` | Luồng thi: START/END_EXAM, EXAM_RESULT, gửi lại, phiên mồ côi, VM, đa màn hình |
| `LabAgent/Monitoring/*` | CPU/RAM/Disk, specs WMI, danh sách/kill tiến trình, reboot/shutdown |
| `LabAgent/Remote/*` | `ScreenCapturer` (JPEG 1280×720 ≤15 fps), `ThumbnailCapturer` (lưới giám sát, JPEG ≤ 64 KB mỗi 1–10 s), `FrameChangeDetector`, `InputSimulator` (SendInput), `KeyCodeMap` |
| `LabAgent/Broadcast/*` | `FrameAssembler` (docs/01 §7), `MulticastReceiver` |
| `LabAgent/Security/*` | `KeyboardHookManager` (WH_KEYBOARD_LL), `AntiCheatDetector` (WMI), `DisplayMonitor` |
| `LabAgent.Tests/*` | xUnit: Test Vectors 1–7, FrameAssembler, state/hook, watchdog, bảng VK, JSON, ExamSession |

## Xem trước giao diện (không cần Server)

```bash
cd agent
dotnet run --project LabAgent -- --preview-lock           # màn hình khóa trên mọi màn hình
dotnet run --project LabAgent -- --preview-kiosk          # bài thi 5 câu, 15 phút; nộp → 1,5 s sau hiện điểm
dotnet run --project LabAgent -- --preview-multimonitor   # bài thi với lớp phủ đỏ (F2 bật/tắt lớp phủ)
dotnet run --project LabAgent -- --preview-vm             # thông báo máy ảo
dotnet run --project LabAgent -- --preview-broadcast      # bài giảng mẫu, đổi khung hình mỗi giây
dotnet run --project LabAgent -- --preview-message        # thông báo giáo viên (SHOW_MESSAGE); sau 6 s tin mới thay tin cũ
dotnet run --project LabAgent -- --preview-remote-badge   # nhãn "Giáo viên đang xem và điều khiển màn hình" (Remote), tự đóng sau 15 s
```

Trong chế độ xem trước, phím **Esc** đóng cửa sổ (riêng hộp thông báo không nhận bàn phím: bấm "Đóng" hoặc chờ tự đóng). Khi chạy thật, sinh viên không thể đóng các màn hình này
(chỉ code đóng được, hoặc khi Windows tắt máy). Chế độ xem trước không giữ Mutex nên chạy được song song với Agent.

Chạy thường (`dotnet run --project LabAgent`) hiện icon ở khay hệ thống và kết nối tới máy chủ:
`ServerHost = "auto"` (mặc định, v1.3) → tự dò tìm qua UDP 8889 (`docs/04` §1a); IP cụ thể → kết nối thẳng
`ServerHost:ServerPort`. Ghi đè bằng `-- --server <ip>[:port]` / `-- --room <id>`; trên máy sinh viên dùng
`scripts\run_agent.bat`. `-- --test-lock`: tự khóa sau Handshake đầu tiên (đo Fail-safe). `-- --test-remote`:
chụp + nén JPEG nhưng không gửi, ghi thống kê fps/kích thước mỗi 5s vào log. Test: `dotnet test`.
