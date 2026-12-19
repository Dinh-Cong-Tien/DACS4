# SPECIFICATION: WINDOWS WORKSTATION AGENT (C# .NET 8) – v1.1 (cập nhật v1.3: tự dò tìm máy chủ; v1.6: chiếu màn hình sinh viên, `windowsUser`, chế độ tập trung Mục 13)

> **Mục tiêu:** Ứng dụng chạy ngầm trên máy sinh viên: kết nối Server, thu thập hiệu năng, chụp màn hình, mô phỏng chuột/phím, xem bài giảng Multicast, khóa máy và Kiosk Mode chống gian lận.

---

## 0. MÔ HÌNH CHẠY (BẮT BUỘC – TRÁNH LỖI KIẾN TRÚC)

| Hạng mục | Quyết định |
| :--- | :--- |
| Framework | **.NET 8, `net8.0-windows`, WinForms** (`<UseWindowsForms>true</UseWindowsForms>`). Không dùng .NET Framework 4.8 để tránh lệch API (`ReadExactly`, `BinaryPrimitives`...). |
| Kiểu ứng dụng | **WinForms app chạy trong phiên đăng nhập của người dùng**, ẩn cửa sổ, có icon khay hệ thống. **KHÔNG chạy dạng Windows Service** (xem ADR-008): Service nằm ở Session 0, không hiển thị được form, không hook được bàn phím và không chụp được màn hình người dùng. |
| Tự khởi động | Khóa registry `HKLM\Software\Microsoft\Windows\CurrentVersion\Run` → Agent tự chạy khi **bất kỳ** tài khoản nào (kể cả tài khoản sinh viên thường) đăng nhập, với quyền của người đăng nhập. Hệ quả đã chấp nhận: không `SendInput` được vào cửa sổ chạy quyền admin (UIPI) và không kill được tiến trình quyền admin (`ACCESS_DENIED`). Hook bàn phím, chụp màn hình, khóa máy, Kiosk không cần quyền admin. Script ở Task 6.1. |
| Một phiên bản | `Mutex("Global\\HybridLabMasterAgent")` – chạy lần 2 thì thoát ngay. Vì vậy script cài đặt **tắt Fast User Switching** (`HideFastUserSwitching = 1`, Task 6.1): nếu không, sinh viên đang bị khóa có thể "Switch user" sang tài khoản khác – phiên mới không có Agent (Mutex đã bị phiên cũ giữ) nên không bị khóa/giám sát. |
| DPI | **Per-Monitor V2 DPI aware** (`<ApplicationHighDpiMode>PerMonitorV2</ApplicationHighDpiMode>` trong .csproj). Thiếu → ở màn hình scale 125%/150% ảnh chụp bị cắt và tọa độ chuột lệch. |
| Cấu hình | `appsettings.json` cạnh file exe. |
| Log | `%LOCALAPPDATA%\HybridLabMaster\logs\agent-yyyyMMdd.log` (giữ 7 file). Theo từng tài khoản: Agent chạy quyền người dùng thường nên không ghi được file log do tài khoản khác tạo trong `%ProgramData%`. Lỗi mở file log **không** được làm Agent dừng. |

### `appsettings.json`
```json
{
  "ServerHost": "auto",
  "ServerPort": 8888,
  "SecretToken": "VKU_DACS4_LABMASTER_SECRET_2026",
  "RoomId": 1,
  "MulticastGroup": "239.255.42.99",
  "MulticastPort": 5005,
  "DiscoveryPort": 8889
}
```
- `ServerHost` = `"auto"` (mặc định từ v1.3) hoặc chuỗi rỗng (không phân biệt hoa thường) → **tự dò tìm máy chủ bằng UDP** (Mục 1a); `ServerPort` khi đó bị bỏ qua (dùng `tcpPort` trong phản hồi). Đặt IP/tên máy cụ thể → kết nối thẳng như v1.1, không dò tìm (dùng khi mạng chặn broadcast, ví dụ máy chủ khác subnet/VLAN).
- `DiscoveryPort` (v1.3, mặc định 8889): cổng UDP của bộ trả lời discovery trên Server (`labmaster.discovery-port`).
- **Tự sửa cấu hình sai** (`AgentSettings.Normalize()`, unit-tested; mỗi chỗ sửa ghi 1 dòng WARN, Agent không dừng): `ServerHost` dạng `"ip:port"` → tách host + `ServerPort`; `ServerHost` là IPv6 hoặc không hợp lệ (có dấu cách, `http://...`) → `"auto"` (Agent chỉ dùng IPv4 – TCP client, Server và Multicast đều IPv4, host IPv6 sẽ không bao giờ kết nối được); `ServerPort`/`DiscoveryPort`/`MulticastPort` ngoài 1–65535 → 8888/8889/5005; `RoomId` âm → 0 (không gửi `roomId`, Server dùng `DEFAULT_ROOM_ID`); giá trị JSON `null` → mặc định.

### Tham số dòng lệnh (v1.3)
Ghi đè `appsettings.json` cho lần chạy đó (không sửa file):
| Tham số | Ý nghĩa |
| :--- | :--- |
| `--server <host>[:port]` (hoặc `--server=<host>[:port]`) | Bỏ dò tìm, kết nối thẳng `host` (cổng mặc định `ServerPort`). `host` = IPv4 hoặc tên máy; **IPv6 bị từ chối** (Agent chỉ dùng IPv4). `--server auto` → bật dò tìm. |
| `--room <id>` (hoặc `--room=<id>`) | Ghi đè `RoomId` (số nguyên > 0). |
| `--test-lock`, `--test-remote`, `--preview-*` | Như cũ (kiểm thử / xem trước giao diện). |

Thứ tự ưu tiên: **dòng lệnh > `appsettings.json` > mặc định**. Giá trị sai (cổng ngoài 1–65535, host IPv6 / không hợp lệ, `--room abc`, thiếu giá trị) → ghi log WARN và **bỏ qua** tham số đó (giữ giá trị từ `appsettings.json`), không làm Agent dừng. Phân tích bởi `Config/CommandLineOptions` (unit-tested; `TryParseServer` dùng chung với `ServerHost`).

### `scripts\run_agent.bat` (v1.3 – chạy Agent trên máy sinh viên, không cài đặt)
- `scripts\run_agent.bat [--server <ip>[:port]] [--room <id>]` – mọi tham số được chuyển nguyên cho `LabAgent.exe`.
- In **cảnh báo** (không dấu, tránh lỗi code page của cmd): máy sẽ chịu lệnh khóa / tắt máy / thi Kiosk / điều khiển từ xa của giáo viên; Fail-safe tự mở khóa sau 15 s không có máy chủ; rồi hỏi xác nhận `Y/N` (chỉ `Y` mới chạy; `N`, Ctrl+C → hủy).
- Tìm .NET 8 SDK (có `dotnet --list-sdks` ≥ 8): `PATH` → `%ProgramFiles%\dotnet\dotnet.exe` → `%TEMP%\dn8\dotnet.exe` (bản portable, tự đặt `DOTNET_ROOT`). Có SDK → `dotnet build agent\LabAgent -c Release` rồi `start` (tách tiến trình) `bin\Release\net8.0-windows\LabAgent.exe`. Không có SDK **hoặc build lỗi** (vd. máy lab không có Internet để restore NuGet) mà có `release\Agent\LabAgent.exe` (self-contained) → chạy bản đó. Không có gì → in hướng dẫn cài .NET 8 SDK.
- Agent đang chạy (`LabAgent.exe` trong `tasklist`, mọi phiên) → báo và thoát (Mutex `Global\` cũng sẽ chặn bản thứ hai); ở DRYRUN chỉ báo rồi kiểm tra tiếp.
- Biến môi trường: `LABMASTER_NO_PROMPT=1` bỏ câu hỏi xác nhận **và mọi `pause`** (chạy tự động không bị treo khi lỗi); `LABMASTER_DRYRUN=1` chỉ tìm dotnet + build và in lệnh, **không** khởi động Agent. Mã thoát: 0 = đã khởi động / DRYRUN ổn, 1 = lỗi hoặc hủy.

### 0b. Chế độ ứng dụng (v1.8.2 – máy ở mạng khác, người dùng tự mở / tự thoát)
Phòng lab dùng mặc định: Agent tự chạy khi đăng nhập (`install_agent.bat`, khóa `HKLM\…\Run`), **không có nút thoát**. Máy ở **mạng khác** (qua Tailscale – `docs/09`) dùng chế độ ứng dụng:
- **Bật bằng tham số** `--app-mode` (v1.8.6 – `scripts
un_agent.bat` luôn truyền, nên chạy bằng script là có nút Thoát; tham số chỉ bật, không tắt cấu hình) **hoặc bằng cấu hình:** `appsettings.json` có `"AppMode": true` (mặc định `false` = chế độ phòng lab, hành vi cũ giữ nguyên). Gói `release\AgentApp` (`build_release.bat`, cấu hình lấy từ `scripts\agentapp.appsettings.json`) bật sẵn `AppMode` và ghi `ServerHost` = IP Tailscale của máy chủ.
- **Cài đặt:** `install_agent_app.bat [<IP máy chủ>]`, **không cần quyền Administrator**:
  - chép `LabAgent.exe` (self-contained 1 file, không cần .NET) + `appsettings.json` vào `%LOCALAPPDATA%\Programs\HybridLabMaster`;
  - bật `AppMode` (đặt `ServerHost` nếu có tham số);
  - tạo biểu tượng **Hybrid LabMaster** trên Desktop + Start Menu;
  - **không** đăng ký tự chạy;
  - mở Agent qua `explorer.exe` để Agent không bị gắn với cửa sổ lệnh (`ParentProcessMonitor`).
- **Gỡ cài đặt:** `uninstall_agent_app.bat` tắt Agent, xóa biểu tượng và file chương trình, giữ lại log.
- **Khay hệ thống:**
  - Lúc mở, hiện bong bóng "Đã mở Hybrid LabMaster…".
  - Menu có thêm **"Thoát Hybrid LabMaster"**. Mục này **bị mờ** ("Thoát (đang bị khóa / thi / trình chiếu)") khi `AgentState.IsInputLocked` (khóa màn hình, Kiosk thi, xem trình chiếu), và được kiểm lại ngay lúc bấm.
  - Thoát hợp lệ → `ApplicationContext.ExitThread()` → `AgentController.Dispose` đóng phiên TCP → Server đánh dấu máy **Ngoại tuyến**.
- **Tailscale** không do Agent điều khiển: Tailscale cài như dịch vụ Windows, tự chạy khi bật máy. Agent chỉ là "công tắc" quyết định người quản lý có thấy máy hay không.
- Trình chiếu tới máy ở mạng khác dùng cách gửi thẳng + RX_HELLO (`docs/01` Mục 7.2), không cần mở tường lửa.
- Cài đặt: `Core/AppModeExit.cs`, `UI/TrayContext.cs`; test `AppModeTests`.

### Mô hình luồng
- **UI thread** (vòng lặp message WinForms): sở hữu mọi Form, **keyboard hook**, `SystemEvents`. Hook WH_KEYBOARD_LL chỉ hoạt động khi thread cài hook có message loop.
- **Network**: `async/await` trên ThreadPool (đọc gói, PING, METRICS).
- **Screen capture**: 1 thread riêng, chỉ chạy khi đang remote.
- **Keep-awake** (`SetThreadExecutionState`, Mục 5): chỉ gọi trên UI thread (hiệu lực theo thread).
- **Thumbnail capture** (v1.2): 1 thread riêng khác, chỉ chạy giữa `START_THUMBNAILS` và `STOP_THUMBNAILS`/mất kết nối (Mục 5.1).
- **Watchdog**: `System.Timers.Timer` (ThreadPool) – vẫn chạy kể cả khi UI thread bận.
- **Kiểm soát ứng dụng** (v1.6, Mục 13): `System.Threading.Timer` (ThreadPool) mỗi 2 s, chỉ chạy khi đang áp chính sách; **không bao giờ** quét/tắt tiến trình trên UI thread (UI chỉ nhận `Post` để hiện balloon).
- Mọi thao tác lên Form từ thread khác → `uiContext.Post(...)` / `form.BeginInvoke(...)` (**không dùng `Invoke` đồng bộ** trong watchdog để tránh deadlock).

### Thứ tự ưu tiên trạng thái
`EXAM (Kiosk)` > `LOCKED` > `BROADCAST` > `NORMAL`.

**Ba trạng thái đầu đều là trạng thái KHÓA ĐẦU VÀO** (`AgentState.IsInputLocked = IsKioskModeActive || IsScreenLocked || BroadcastRequested != null`): cài hook bàn phím (Mục 2), đặt `DisableTaskMgr` (`docs/07` Mục 1b) và Fail-safe 15s theo dõi (`docs/07` Mục 1). Riêng `BROADCAST` (`IsBroadcastLocked` = có `BroadcastRequested` và không bị EXAM/LOCKED che): cửa sổ bài giảng phủ mọi màn hình, sinh viên không thoát được bằng phím nào cho tới khi giáo viên bấm "Dừng" (Mục 11).

`AgentState` giữ **ý định** tách khỏi Form: `IsKioskModeActive`, `IsScreenLocked`, `PendingLock` (`message` hoặc `null`), `BroadcastRequested` (`group`, `port` hoặc `null`). Mọi thay đổi đi qua một hàm `ApplyState()` chạy trên UI thread, quyết định form nào hiển thị và gọi `UpdateHook()`.
- **Đang thi** (kể cả 3 giây hiện điểm và lúc "Đang nộp bài..."): `LOCK_MACHINE` → **không bỏ qua mà lưu vào `PendingLock`**; `UNLOCK_MACHINE` → xóa `PendingLock`; `BROADCAST_START` → lưu `BroadcastRequested` (vẫn join group, chỉ không hiện viewer). Khi Kiosk đóng → `ApplyState()`: có `PendingLock` → khóa ngay. (Server gửi `LOCK_MACHINE` ngay sau `EXAM_RESULT` khi `lock_requested = true`, lúc đó Kiosk vẫn đang hiện điểm.)
- **Đang khóa** mà nhận `START_EXAM` → đóng LockScreen, mở Kiosk; đặt `IsScreenLocked = false`, `PendingLock = null`. **Server là nguồn sự thật về ý định khóa:** trong giờ thi giáo viên có thể Mở khóa (Server chỉ đổi `lock_requested`, không gửi lệnh tới máy `IN_EXAM`), nên Agent không tự khóa lại; thi xong Server gửi `LOCK_MACHINE` nếu `lock_requested` vẫn `true` (sau `EXAM_RESULT` hoặc khi ca `FINISHED`) → vào `PendingLock` → khóa khi Kiosk đóng. `BROADCAST_START` khi đang khóa → lưu `BroadcastRequested` (vẫn join group, chỉ không hiện viewer).
- **Đang xem broadcast** mà nhận `LOCK_MACHINE` hoặc `START_EXAM` → ẩn cửa sổ broadcast (vẫn giữ `BroadcastRequested`). Trở về trạng thái bình thường mà `BroadcastRequested != null` → hiện lại cửa sổ bài giảng. `BROADCAST_STOP` → xóa `BroadcastRequested`.
- **Hook bàn phím do trạng thái quyết định, không do Form:** `UpdateHook()` cài hook (và đặt lại `Blocking = true`) khi `IsInputLocked` – tức `IsKioskModeActive || IsScreenLocked || BroadcastRequested != null` – gỡ khi cả ba đều không; cùng quyết định đó bật/khôi phục `DisableTaskMgr` (chỉ ghi registry khi đổi trạng thái). Chuyển LOCKED/EXAM ↔ BROADCAST không gỡ hook (không có khoảng hở). Form **không** tự gọi `Install()`/`Uninstall()` (nếu LockScreen tự gỡ hook khi đóng để nhường chỗ Kiosk, sinh viên sẽ dùng được Alt+Tab trong giờ thi).
- Fail-safe (`docs/07` Mục 1) xóa cả `IsScreenLocked`, `IsKioskModeActive`, `PendingLock` **và `BroadcastRequested`** (rời group, đóng viewer) – Server (`StateRestorer`) sẽ gửi lại `LOCK_MACHINE`/`START_EXAM`/`BROADCAST_START` khi kết nối lại. Giữ `BroadcastRequested` sẽ khóa lại máy sau cửa sổ bài giảng trong khi Server đã chết.

---

## 1. KẾT NỐI MẠNG (`AgentClient`)
- `TcpClient` tới `ServerHost:ServerPort` (hoặc host/cổng dò tìm được khi `ServerHost = "auto"`, Mục 1a), `NoDelay = true`, **timeout kết nối 5s** (`ConnectAsync` với `CancellationTokenSource(5s)`; mặc định Windows có thể treo ~21s khi máy chủ không phản hồi). Gửi ngay `HANDSHAKE_REQ`.
- Chờ `HANDSHAKE_RESP` tối đa **15s** (Server gửi RESP trong lock của phòng, có thể phải chờ ≤ ~12s nếu một máy khác trong phòng bị treo – `docs/05` Mục 5). `accepted=false` → log và chờ **30s** rồi thử lại.
- `HANDSHAKE_REQ.windowsUser` (v1.6, điểm danh): `Environment.UserName` (không kèm domain), trim, cắt **100** ký tự (không cắt đôi cặp surrogate); rỗng → `null`.
- `PING` mỗi 3s, `METRICS_REPORT` mỗi 2s (chỉ sau khi accepted).
- `lastServerPacketMs` cập nhật khi nhận **bất kỳ** gói hợp lệ nào (dùng chung cho watchdog). Dùng đồng hồ **đơn điệu** `Environment.TickCount64` (ms), KHÔNG dùng `DateTime.UtcNow`: đồng hồ hệ thống bị chỉnh lùi/tiến (NTP, chỉnh tay) sẽ làm Fail-safe 15s trễ hoặc mở khóa nhầm. `DateTime` chỉ dùng để ghi log. **v1.19:** mọi bộ đếm thời gian còn lại cũng dùng đồng hồ đơn điệu (`Core/MonotonicClock` = `TickCount64` dạng `DateTime`, chỉ dùng để trừ): chờ xác nhận nộp bài (10 s gửi lại / bỏ), máy "mồ côi" 5 s, giới hạn ảnh bằng chứng, cửa sổ gộp 5 s lúc phát đề, đếm ngược đóng Kiosk + giới hạn báo rời cửa sổ, lớp phủ "đang chờ hình" + huy hiệu trình chiếu – trước dùng `DateTime.UtcNow`: Windows chỉnh giờ lùi 1 giờ lúc đang "Đang nộp bài…" → Kiosk kẹt 1 giờ.
- **Phát hiện kết nối "chết im lặng":** rút dây mạng thường KHÔNG sinh `IOException` ngay. Vì vậy nếu `TickCount64 - lastServerPacketMs > 9s` → chủ động đóng socket và reconnect. **v1.19:** payload được đọc từng đoạn 64 KB; mỗi đoạn tới cũng cập nhật `lastServerPacketMs` (byte còn đang tới = Server còn sống) – gói vài MB (`START_EXAM` có ảnh) qua VPN ≈ 3 Mbit/s mất > 9 s, trước đây bị coi là chết giữa chừng rồi Server gửi lại mãi.
- Reconnect: đợi 3s **+ jitter ngẫu nhiên đều trong [0, 1000) ms** rồi thử lại, lặp vô hạn (30s + jitter sau khi bị từ chối). Không bao giờ thoát app vì lỗi mạng. Lý do có jitter: khi Server khởi động lại, ~50 Agent mất kết nối cùng lúc. Nếu cùng chờ đúng 3s, cả 50 máy sẽ handshake trong cùng một khoảnh khắc và tranh nhau lock của phòng (*thundering herd*). Jitter rải 50 lần handshake ra trong 1 giây. TC04 vẫn đạt (khóa lại ≤ 6s). Log WARN của lần thử thất bại được giới hạn: 3 lần đầu liên tiếp, sau đó mỗi lần thứ 20 (kèm số lần liên tiếp) – Server tắt cả buổi không làm phình file log.
- Ghi socket qua **một** `SemaphoreSlim(1,1)` – xem `docs/01` Mục 6.
- MAC (`MacAddressResolver.Choose`, hàm thuần, unit-tested): lấy `NetworkInterface` có `UnicastAddresses` chứa IP của `LocalEndPoint` sau khi connect **nếu đó là card thật** có MAC. Định dạng `00:1A:2B:3C:4D:5E`. IP là loopback, MAC rỗng (VPN) hoặc card đó là **card ảo** (VMware/VirtualBox/Hyper-V/VPN – v1.19) → lấy card Ethernet/Wi-Fi vật lý đầu tiên đang `Up` (Wake-on-LAN cần MAC của card trên dây); không có card vật lý → giữ MAC card đã khớp; không có gì → `00:00:00:00:00:00`.

### 1a. TỰ DÒ TÌM MÁY CHỦ QUA UDP (`ServerDiscovery`, `ServerEndpointResolver` – v1.3, `docs/01` §8)
Chỉ chạy khi `ServerHost` là `auto`/rỗng. Admin **không cần sửa IP** trong `appsettings.json` trên từng máy.
- **Yêu cầu** (Agent → Server), JSON UTF-8 ≤ 512 B, gửi từ một socket UDP cổng tạm (`EnableBroadcast`):
  `{"type":"LM_DISCOVER","v":1,"nonce":"<32 hex = 16 byte ngẫu nhiên>"}` tới `255.255.255.255:8889`, `127.0.0.1:8889` (Server chạy cùng máy) và **directed broadcast** của mọi card IPv4 đang `Up` (bỏ Loopback/Tunnel; `ip | ~mask`, bỏ /31 và /32; loại trùng; một card lỗi khi liệt kê chỉ bị bỏ qua, không làm mất các card khác; danh sách tính lại mỗi vòng nên cắm/rút card, đổi DHCP, bật VPN được cập nhật). Lý do: Windows chỉ đẩy `255.255.255.255` ra một card; còn directed broadcast `x.x.x.255` được bảng định tuyến đưa ra **đúng card** của subnet đó (route on-link `/32` của địa chỉ broadcast), nên một socket bind `0.0.0.0` là đủ cho máy nhiều card – không cần socket riêng cho từng card.
- **Phản hồi** (Server → unicast về ip:port nguồn): `{"type":"LM_SERVER","v":1,"nonce","tcpPort","httpPort","serverName","proof"}`, `proof` = hex thường của `HMAC-SHA256(key = UTF-8 SecretToken, msg = UTF-8 nonce + "|" + tcpPort)`.
- **Agent kiểm tra** (`DiscoveryProtocol.TryParseResponse`, hàm thuần, unit-tested) và **bỏ qua** gói: > 1024 B, JSON hỏng / không phải object, `type ≠ LM_SERVER`, `v ≠ 1`, `nonce` khác nonce của vòng hiện tại (chống phát lại), `tcpPort` ngoài 1–65535, `proof` không phải 64 hex hoặc **sai** (so sánh hằng thời gian `CryptographicOperations.FixedTimeEquals`) → máy chủ giả mạo không biết secret không thể chiếm Agent. **Chọn phản hồi theo hạng (v1.19 – `DiscoveryProtocol.ReplyRank`, hàm thuần, unit-tested):** hạng **0** = địa chỉ nằm trong subnet của một card **vật lý** (Ethernet/Wi-Fi) hoặc không thuộc subnet cục bộ nào (Server ở mạng khác); hạng **1** = chỉ thuộc subnet của card **ảo** (VMware VMnet, VirtualBox host-only, Hyper-V, VPN… – nhận theo tên/mô tả card, `MacAddressResolver.IsVirtual`); hạng **2** = loopback. Gói hạng 0 → dùng **ngay**. Gói hạng 1/2 → giữ gói tốt nhất và mở cửa sổ chờ **300 ms** (một lần) để gói tốt hơn kịp tới; hết giờ → dùng gói tốt nhất đã có. Lý do: Server chạy cùng máy có VMware trả lời cả qua `192.168.110.1` (VMnet1) – gói đó thường tới trước gói qua Wi-Fi; dùng nó làm Agent báo IP/MAC của card ảo (sai trên Admin App, Wake-on-LAN gửi tới MAC không tồn tại trên dây). Máy phòng lab chỉ có 1 card → gói hạng 0 đầu tiên, không chậm thêm.
- Phản hồi có `proof` sai (thường là Server cấu hình `AGENT_HANDSHAKE_SECRET` khác `SecretToken` của Agent) → log **WARN** "proof does not match our SecretToken" (tối đa 1 lần / 5 phút / IP) để người cài biết vì sao Agent cứ "đang tìm"; các gói hỏng khác chỉ log DEBUG (cũng 1 lần / 5 phút / IP). Không bao giờ log secret hay `proof`.
- **Host = IP nguồn của datagram** (không tin trường nào trong JSON), cổng = `tcpPort`.
- **Nhịp:** một vòng gửi lại yêu cầu mỗi **2 s** (cùng nonce), bỏ cuộc sau **6 s**; giữa các vòng thất bại chờ **2 → 4 → 8 → 10 → 10… s + jitter ngẫu nhiên [0, 1) s** (cả phòng bật máy cùng lúc không phát broadcast đồng loạt), lặp **vô hạn**. Log INFO "no server answered" ở vòng 1 và mỗi 10 vòng; lỗi mở socket UDP (vd. tắt IPv4) log WARN tối đa 1 lần / 5 phút; "server ... (proof OK)" của cùng một host:port tối đa 1 lần / 5 phút. Mỗi vòng dùng nonce mới và socket mới. ICMP *port unreachable* (vd không có Server trên 127.0.0.1) không được làm hỏng vòng (`SIO_UDP_CONNRESET` tắt + bỏ qua `ConnectionReset`).
- **Bộ nhớ đệm:** host tìm được được giữ **trong RAM**; khi mất kết nối, Agent thử lại host đó trước (nhịp reconnect 3 s + jitter như Mục 1). **3 lần connect thất bại liên tiếp** (không nhận được `HANDSHAKE_RESP`) → xóa cache và dò tìm lại. Nhận được `HANDSHAKE_RESP` (kể cả `accepted=false`) = máy chủ còn sống → đếm lại từ 0.
- **Luồng:** dò tìm chạy trong vòng reconnect của `AgentClient` trên ThreadPool; **không** đụng UI thread. Watchdog Fail-safe 15 s (`docs/07` §1) chỉ đọc `LastServerPacketMs`, nên dò tìm lâu bao nhiêu cũng không làm trễ việc mở khóa.
- Tray: trong lúc dò hiện "Đang tìm máy chủ trong mạng LAN...", kết nối xong hiện "Đã kết nối <ip>:<port>"; hộp Thông tin hiện "Tự động dò tìm trong mạng LAN" ở dòng Máy chủ.
- **Tắt Agent** khi đang dò: mọi chờ (nhận UDP, `Task.Delay` giữa các vòng) dùng token hủy của `AgentClient` → thoát ngay (unit-tested < 1 s); mỗi vòng mở và đóng (dispose) đúng một socket UDP, không rò rỉ qua nhiều vòng.
- Tường lửa máy trạm: phản hồi là UDP unicast trả về cổng tạm mà Agent vừa gửi đi. Tường lửa Windows mặc định cho qua *unicast response to broadcast* trong 3 s (Server trả lời ngay), nhưng chính sách nhóm có thể tắt tính năng này → `install_agent.bat` thêm rule `LabMaster Agent UDP` (UDP vào, chỉ chương trình `LabAgent.exe`, `remoteip=localsubnet`); `uninstall_agent.bat` gỡ rule. Máy chủ phải mở UDP 8889 vào (`docs/07`, `scripts\setup_server_firewall.bat`).
- Giới hạn: broadcast không đi qua router → máy trạm khác subnet/VLAN với Server phải đặt `ServerHost` = IP hoặc chạy với `--server <ip>`.
- Công cụ: `tools/mock-agent/mock_agent.py --discover` dùng đúng datagram này để tìm Server và kiểm tra `proof`.

---

## 2. LOW-LEVEL KEYBOARD HOOK (`KeyboardHookManager`)
```csharp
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

private const int WH_KEYBOARD_LL = 13;
private const int LLKHF_ALTDOWN = 0x20;
```
**Quy tắc bắt buộc:**
1. **Giữ delegate callback trong một field** (`private LowLevelKeyboardProc _proc;`). Nếu truyền lambda tạm, GC thu gom delegate → app crash ngẫu nhiên sau vài phút.
2. Cài hook trên **UI thread**, `hMod = GetModuleHandle(null)`, `dwThreadId = 0`.
3. Callback phải xử lý **< 50ms**, không gọi mạng/IO (Windows tự gỡ hook nếu callback chậm quá `LowLevelHooksTimeout`).
4. Có cờ `volatile bool _blocking`. Callback kiểm tra cờ đầu tiên: `false` → `CallNextHookEx` ngay. Nhờ vậy Fail-safe chỉ cần hạ cờ là phím hoạt động lại tức thì, kể cả khi `UnhookWindowsHookEx` chưa kịp chạy.
5. `InstallHook()` / `UninstallHook()` an toàn khi gọi nhiều lần (idempotent). **`InstallHook()` (và `UpdateHook()` khi cần hook) luôn đặt lại `Blocking = true`** – nếu không, sau một lần Fail-safe (`Blocking = false`) hook cài lại sẽ cho mọi phím đi qua suốt ca thi. Chỉ `UpdateHook()` (Mục 0 – cài khi Kiosk, Khóa **hoặc đang phát bài giảng**) gọi hai hàm này trong luồng bình thường; ngoài ra gỡ trong Fail-safe, `Application.ApplicationExit`, `AppDomain.ProcessExit`.
6. Không chạy việc chậm trên UI thread khi hook đang cài (WMI, IO, mạng): callback hook chạy trên UI thread nên UI thread bận > `LowLevelHooksTimeout` → Windows **âm thầm gỡ hook**. Kiểm tra máy ảo (Mục 9) chạy nền và cache kết quả ngay khi Agent khởi động.
7. Windows gỡ hook âm thầm nhưng handle của ta vẫn khác 0, nên `IsInstalled` không phát hiện được. Vì vậy sau khi dựng/hiện Form nặng trong lúc hook đang cài (mở Kiosk, dựng nhóm màn hình khóa hoặc nhóm cửa sổ bài giảng – kể cả dựng lại khi đổi màn hình), gọi `AgentState.RefreshHook()` → `ReinstallHook()`: cài hook mới trước rồi mới gỡ handle cũ (không có khoảng hở).

**Tổ hợp phím bị nuốt** (trả `(IntPtr)1`):
| Tổ hợp | Cách nhận biết |
| :--- | :--- |
| `Alt + Tab`, `Alt + Esc`, `Alt + F4` | `vk ∈ {VK_TAB, VK_ESCAPE, VK_F4}` và `flags & LLKHF_ALTDOWN` |
| `Win` trái/phải | `vk ∈ {VK_LWIN (0x5B), VK_RWIN (0x5C)}` |
| `Ctrl + Esc` (gồm cả `Ctrl + Shift + Esc`) | `vk == VK_ESCAPE` và `GetAsyncKeyState(VK_CONTROL) < 0` |

Các phím còn lại đi tới form đang có focus: LockScreen/viewer bài giảng nuốt hết (`ProcessCmdKey` trả `true`, chặn cả cuộn chuột), Kiosk chỉ cho phím cần để làm bài.

> **Giới hạn đã biết (ghi vào báo cáo):** `Ctrl+Alt+Del` là Secure Attention Sequence, **không thể** chặn bằng hook ở user-mode. Biện pháp bù: (a) trong mọi trạng thái khóa đầu vào Agent đặt `HKCU\...\Policies\System\DisableTaskMgr = 1` (`docs/07` Mục 1b) → mục "Task Manager" bị vô hiệu; (b) Kiosk phát hiện mất focus → báo `FOCUS_LOST`, viewer bài giảng tự giành lại focus; (c) nếu sinh viên vẫn kill được Agent → Server phát hiện mất kết nối → ghi `AGENT_DISCONNECTED` (trong ca thi). Màn hình Ctrl+Alt+Del vẫn hiện; "Sign out"/"Switch user" kết thúc phiên → Server thấy máy mất kết nối.

---

## 3. KIOSK EXAM FORM & LOCK SCREEN FORM
> **v1.8.9 – Thi nghiêm ngặt (§3a):** trong lúc Kiosk mở:
> - **(1) Khóa tiến trình — TẮT từ v1.22** (`AgentController.ExamClosesOtherApps = false`, theo yêu cầu người dùng): khi thi **không đóng** ứng dụng nào, mọi chương trình chạy bình thường; sinh viên chuyển sang cửa sổ khác → Kiosk tự giành lại focus và báo `FOCUS_LOST` (tối đa 1 lần / 10 s, kèm tên chương trình chen lên). Chính sách phòng (Mục 13) vẫn áp dụng như ngoài giờ thi. Mô tả cũ giữ lại để tham khảo:  `AppPolicyEnforcer.SetExamLockdown` + `DecideLockdown` – tắt MỌI tiến trình trong phiên của người dùng, **có cửa sổ hay chạy ngầm, đổi tên cũng vậy** (công cụ gian lận, AI, điều khiển từ xa…), trừ tiến trình hệ thống, Agent, bộ gõ (Unikey / EVKey) và cửa sổ dòng lệnh (cha của Agent khi chạy `run_agent.bat`); v1.22: bỏ qua cả **thành phần Windows / driver** chạy trong phiên (`ProcessEntry.SystemComponent`: file chạy nằm trong `%WINDIR%` hoặc thư mục Windows Defender, hoặc tiến trình thuộc tài khoản khác như SYSTEM / không truy vấn được) – vd. `unsecapp.exe`, `rtkauduservice64.exe`, `defendersessionhelper.exe` – sinh viên không thể tự mở, tắt luôn bị ACCESS_DENIED → trước đây báo nhầm "KHÔNG tắt được…"; công cụ sinh viên tự mở (kể cả "Run as administrator") vẫn thuộc tài khoản sinh viên nên vẫn bị tắt / báo; quét 2 s tới khi nộp bài → tiến trình mở mới trong giờ thi bị tắt ngay; độc lập với chính sách phòng (trả lại sau thi); Fail-safe vẫn dừng. Mỗi lần tắt → vi phạm `TOOL_BLOCKED` (`ExamController.ReportToolBlocked`): các tiến trình tắt trong 5 s đầu gộp 1 vi phạm "Khi phát đề đã tắt N chương trình…" (v1.15: `severity INFO`, không chụp – Mục 18), mở mới trong giờ thi "Mở X trong giờ thi – đã tắt ngay", không tắt được (quyền quản trị) "KHÔNG tắt được X…".
> - **(2) Chặn chụp / chia sẻ đề — TẮT từ v1.22** (`ExamCaptureShield.Enabled = false`): giảng viên phải xem được màn hình sinh viên làm bài (ảnh thu nhỏ, Điều khiển, ảnh bằng chứng). Mô tả cũ: `ExamCaptureShield` – `SetWindowDisplayAffinity(WDA_MONITOR)` cho cửa sổ bài thi → mọi phần mềm chụp / chia sẻ / điều khiển từ xa chỉ thấy màu đen (không dùng EXCLUDEFROMCAPTURE vì sẽ lộ màn hình nền). Ảnh thu nhỏ / Điều khiển của Admin cũng đen → khung thay thế "Đang làm bài kiểm tra – màn hình bài thi được bảo vệ". Hook chặn thêm Print Screen.
> - **(3) Chỉ dùng chuột thật — TẮT từ v1.22** (`AgentState.BlockInjectedInExam = false`): bộ gõ tiếng Việt (Unikey / EVKey) gửi ký tự có dấu bằng SendInput → bị chặn → sinh viên không nhập được họ tên; phím tắt thoát (Alt+Tab, Win…) vẫn bị chặn như Mục 2. Mô tả cũ: hook chặn MỌI phím / chuột có cờ `INJECTED` (phần mềm điều khiển từ xa, macro – kể cả Điều khiển của Admin); **v1.22: KHÔNG còn khóa bàn phím ở màn hình câu hỏi** (`ExamSession.LockKeyboardOnQuestions = false` – sinh viên dùng cả chuột và bàn phím, chỉ các phím thoát bị chặn như Mục 2); trước v1.22: sang màn hình câu hỏi (`ExamKioskForm.KeyboardLockChanged` → `AgentState.ExamKeyboardLocked`) khóa TOÀN BỘ bàn phím – màn hình nhập mã + họ tên vẫn gõ được. v1.9: đề có câu `SHORT` (trả lời ngắn) → KHÔNG khóa bàn phím thật ở màn hình câu hỏi (vẫn chặn phím "tiêm" và phím tắt).
> - **(4) Remote Desktop:** `SystemInformation.TerminalServerSession` → không hiện đề, báo `VM_DETECTED` (details "Remote Desktop session…") như máy ảo.
> - **(5) Rút mạng thoát Kiosk:** giữ luật Fail-safe 15 s; Server ghi `AGENT_DISCONNECTED` khi rớt và khi kết nối lại ghi thêm "Kết nối lại sau N giây – máy đã RỜI bài thi…" (≥ 15 s) → còi + bảng vi phạm (`ExamService.recordReconnect`).
> - Không chặn được bằng phần mềm: điện thoại / máy thứ hai, Ctrl+Alt+Del (vẫn ghi FOCUS_LOST).

> **v1.8.4 – Khóa máy kiểu "đóng băng" (thay cho màn hình khóa che toàn màn hình):** `LOCK_MACHINE` **không mở `LockScreenForm` nữa**.
> - **Màn hình giữ nguyên** như người dùng đang dùng.
> - Hook chặn **mọi** phím và sự kiện chuột **vật lý**:
>   - `AgentState.IsFreezeLocked` = khóa và không trong Kiosk → `IKeyboardHook.FreezeAll`.
>   - `WH_KEYBOARD_LL` bỏ mọi phím không có cờ `LLKHF_INJECTED`. **v1.19:** riêng sự kiện **nhả phím** (`LLKHF_UP`) luôn được đi qua – khi khóa máy, khi thi và khi `BlockAllKeys` – trừ Win, Print Screen, Esc. Phím đang giữ lúc bắt đầu khóa (Shift / Ctrl / Alt) đã xuống, nếu nuốt lần nhả thì sau khi mở khóa Windows vẫn tưởng đang giữ (mọi cú nhấp thành Shift+nhấp, gõ ra chữ hoa). Nhả phím không gõ được chữ, không kích hoạt Alt+Tab / Alt+F4 (hai tổ hợp này chạy lúc nhấn xuống).
>   - `WH_MOUSE_LL` (cài cùng hook phím, chỉ chặn khi `FreezeAll`) bỏ mọi sự kiện không có `LLMHF_INJECTED`.
> - **Thao tác được "tiêm" (`SendInput`) vẫn đi qua**, nên giáo viên vẫn **Điều khiển từ xa** máy đang khóa: Admin App không chặn nút Điều khiển với máy `LOCKED`. Huy hiệu "đang được điều khiển" vẫn hiện.
> - Lời nhắn, người khóa và giờ tự mở khóa hiện trong **bong bóng khay hệ thống**: `LockNotice.LockedText`, 1 lần mỗi lần khóa. Mở khóa → bong bóng "Máy đã được mở khóa…". Fail-safe dùng bong bóng riêng.
> - Kiosk thi không bị đóng băng (vẫn gõ được bài), khóa đến lúc thi vẫn hoãn (`PendingLock`). Trình chiếu chỉ chặn tổ hợp phím như cũ.
> - `DisableTaskMgr` vẫn bật khi khóa. Fail-safe 15 s hạ `Blocking` nên cả 2 hook thả hết.
> - **Không chặn được Ctrl+Alt+Del** (màn hình bảo mật của Windows – REQUIREMENTS: WON'T HAVE).
> - Phần mô tả `LockScreenForm` bên dưới chỉ còn giá trị tham khảo (form vẫn trong mã nhưng không được mở khi khóa).
**Thuộc tính chung:** `FormBorderStyle = None`, `TopMost = true`, `ShowInTaskbar = false`, `StartPosition = Manual`, `Bounds = Screen.PrimaryScreen.Bounds` (che cả Taskbar). LockScreen mở **1 form che cho mỗi màn hình** (`Screen.AllScreens`) để màn hình phụ không dùng được; Kiosk chỉ cần màn hình chính vì có > 1 màn hình là bị che đề (Mục 10). Chặn đóng form: `FormClosing` → `e.Cancel = true` trừ khi cờ `_allowClose` được bật bởi code.

**ExamKioskForm:**
1. Màn hình 1: nhập **Mã sinh viên** (bắt buộc, ≤ 20 ký tự) và **Họ tên** (bắt buộc, ≤ 100 ký tự).
2. Màn hình 2: danh sách câu hỏi (cuộn), mỗi câu 1 nhóm RadioButton theo `options`; đồng hồ đếm ngược; nút "Nộp bài" (xác nhận).
   - **Hộp xác nhận, màn hình "Đang nộp bài...", màn hình điểm và lớp phủ đỏ đa màn hình đều là `Panel` bên trong `ExamKioskForm`**, không dùng `MessageBox`/form riêng: cửa sổ khác của chính Agent nhận focus sẽ kích hoạt `Deactivate` (báo `FOCUS_LOST` nhầm), và `MessageBox` có thể nằm dưới form TopMost trong khi Alt+Tab bị chặn → sinh viên tưởng máy treo.
3. **Đồng hồ nằm trong `ExamSession`** (`deadlineUtc`), không trong Form. Hết giờ (kể cả khi Kiosk đang bị Fail-safe đóng) hoặc nhận `END_EXAM` → tự nộp (`autoSubmitted = true`); chưa gửi được (mất mạng) thì giữ bài ở trạng thái "chờ gửi".
4. Sau khi gửi `SUBMIT_EXAM`: hiện "Đang nộp bài...", chờ `EXAM_RESULT`. Quy tắc gửi lại (thống nhất với `docs/01` `0x0020`/`0x0023`): **mỗi lần kết nối lại** mà bài còn "chờ gửi/chờ kết quả" → gửi lại `SUBMIT_EXAM` (Server trả `DUPLICATE` nếu đã lưu) – **tối đa 1 lần cho mỗi kết nối** (cờ `SubmitSentOnThisConnection`, xóa khi kết nối mới; `START_EXAM`/`END_EXAM` do `StateRestorer` gửi tới ngay sau đó không gửi lại lần nữa). `EXAM_RESULT` đến khi phiên đã `Done` → bỏ qua (không hiện lại điểm). Đang kết nối mà 10s chưa có kết quả → gửi lại 1 lần; thêm 10s vẫn không có → hiện "Chưa nhận được xác nhận – báo giáo viên" 5 giây rồi **đóng Kiosk, gỡ hook** (không để máy kẹt khi Server còn sống nhưng lỗi chấm điểm); bài vẫn giữ để gửi lại ở lần kết nối sau. Nhận kết quả → hiện điểm 3 giây → đóng Kiosk → `ApplyState()` (Mục 0).
4b. **Phiên cũ/mồ côi** (theo `docs/01` `0x0020`): `START_EXAM` khác `examId` → bỏ phiên cũ; sau kết nối lại 5s không có `START_EXAM`/`END_EXAM` cho phiên đang giữ → nộp ngầm (chỉ khi chưa gửi trên kết nối này – `SubmitSentOnThisConnection = false`), `EXAM_RESULT` bất kỳ → xóa phiên; Kiosk không mở thì mọi lần tự nộp đều chạy ngầm, không mở lại Kiosk.
5. Sự kiện `Deactivate` → nếu cửa sổ foreground mới thuộc **chính tiến trình Agent** thì bỏ qua; ngược lại `Activate()` lại form + gửi `FOCUS_LOST` (tối đa 1 lần / 10s).
6. **Vi phạm phát sinh lúc mất kết nối** (`VM_DETECTED`, `MULTI_MONITOR`, `FOCUS_LOST`) hoặc gửi lỗi → xếp vào hàng đợi trong bộ nhớ (tối đa 32, đầy thì bỏ mục cũ nhất), gửi lại ngay sau `HANDSHAKE_RESP` kế tiếp **chỉ cho `examId` Agent còn giữ** (phiên thi hoặc thông báo máy ảo đang mở); mục của ca khác bị bỏ. `VM_DETECTED` chỉ được đánh dấu "đã báo" khi gửi thành công.

**BroadcastViewerForm / `BroadcastViewerGroup`** (Mục 11): cùng mô hình với LockScreen – 1 form cho mỗi màn hình, `TopMost`, không đóng được bằng Alt+F4 (`FormClosing` hủy trừ khi controller đóng), nuốt mọi phím và cuộn chuột; `Deactivate` mà cửa sổ foreground mới không thuộc Agent → `BeginInvoke` kích hoạt lại form chính (tick 1s kiểm tra lại).

**LockScreenForm:** nền tối, hiển thị `message` từ `LOCK_MACHINE`. Hook bàn phím do `UpdateHook()` quản lý (Mục 0). Đóng khi `UNLOCK_MACHINE` hoặc Fail-safe. Cắm/rút màn hình trong lúc khóa (`DisplaySettingsChanged` + kiểm tra mỗi 1s) → dựng lại bộ form cho đúng `Screen.AllScreens` (hiện bộ mới trước rồi mới đóng bộ cũ).


### 3b. THÔNG BÁO CỦA GIÁO VIÊN (`MessagePopupForm` – v1.2, `docs/01` §3 `0x0034 SHOW_MESSAGE`)
- Payload parse + chuẩn hóa ở `TeacherMessage.FromPayload` (thuần, có unit test): `message` rỗng/thiếu → bỏ qua; > 500 ký tự → cắt còn 500 (không cắt đôi cặp surrogate); bỏ ký tự điều khiển (giữ xuống dòng); `from` rỗng → "Giáo viên"; `durationSeconds` làm tròn rồi kẹp 5–120, thiếu → 15. JSON sai → WARN + bỏ qua.
- Thread mạng chỉ parse rồi `Post` sang UI thread. **Một instance**: tin mới khi hộp cũ còn hiện → thay nội dung, đặt lại đồng hồ.
- Hộp thẻ tối ở góc dưới phải `Screen.PrimaryScreen.WorkingArea`, tự vẽ toàn bộ (không có control con) theo `DeviceDpi`: thanh nhấn màu, tiêu đề "Thông báo từ giáo viên", người gửi · giờ nhận, nội dung tự xuống dòng, "Tự đóng sau N giây", nút "Đóng" + nút ×, thanh tiến trình đếm ngược.
- **Không bao giờ nhận focus** (để Kiosk không báo `FOCUS_LOST` và sinh viên đang gõ không bị mất phím): `ShowWithoutActivation = true`, `WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW | WS_EX_TOPMOST`, `WM_MOUSEACTIVATE → MA_NOACTIVATE`, form không `Selectable`. Không set thuộc tính `TopMost` (WinForms gọi `SetWindowPos` có thể kích hoạt); thay vào đó `SetWindowPos(HWND_TOPMOST, SWP_NOACTIVATE…)` khi hiện và mỗi 500 ms để luôn nằm trên Kiosk/màn hình khóa (các form này tự `Activate()` lại).
- Không đổi `AgentState`, không cài/gỡ hook, không liên quan Fail-safe. Chuột vẫn bấm được "Đóng" khi đang khóa/thi (hook chỉ chặn bàn phím).
- Xem trước: `--preview-message` (tin thứ hai thay tin đầu sau 6 s).
- **v1.7:** 3 mức màu (INFO xanh / WARNING vàng / URGENT đỏ); có `messageId` → nút "Đã hiểu" gửi `MESSAGE_ACK`; URGENT không tự đóng và không có ×. Hộp đếm ngược **khởi động lại / tắt máy** dùng cùng form nhưng là **instance riêng** (tin nhắn mới không thay mất cảnh báo tắt máy), tự đóng khi hết giờ, `CANCEL_POWER` đóng hộp và báo đã hủy. Logic hiển thị (tiêu đề, nút, chân hộp, kẹp giá trị) ở `TeacherMessage` – thuần, có unit test.
- **Màn hình khóa v1.7:** dòng dưới lời nhắn "Khóa bởi <giáo viên> lúc HH:mm · Tự mở khóa sau mm:ss (lúc HH:mm)" (`Core/LockInfo`, cập nhật mỗi giây cùng đồng hồ); không có thông tin → câu gợi ý cũ.

---

## 4. MÔ PHỎNG CHUỘT/PHÍM (`InputSimulator` – `SendInput`)
- **Chuột:** `MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE`, `dx = (int)(x * 65535)`, `dy = (int)(y * 65535)` (tọa độ chuẩn hóa của màn hình chính, không phụ thuộc DPI). `down/up` theo `btn`: 0 → LEFT, 1 → MIDDLE, 2 → RIGHT. `wheel` → `MOUSEEVENTF_WHEEL`, `mouseData = delta` (dương = cuộn lên, bội số 120 – Admin đã quy đổi, `docs/01` Mục 3).
- **Phím:** ánh xạ `KeyboardEvent.code` → Virtual-Key:

| `code` | VK |
| :--- | :--- |
| `KeyA`…`KeyZ` | `0x41`…`0x5A` |
| `Digit0`…`Digit9` | `0x30`…`0x39` |
| `F1`…`F12` | `0x70`…`0x7B` |
| `Enter` / `Backspace` / `Tab` / `Escape` / `Space` | `0x0D` / `0x08` / `0x09` / `0x1B` / `0x20` |
| `ArrowLeft` / `ArrowUp` / `ArrowRight` / `ArrowDown` | `0x25` / `0x26` / `0x27` / `0x28` |
| `ShiftLeft`,`ShiftRight` / `ControlLeft`,`ControlRight` / `AltLeft`,`AltRight` | `0x10` / `0x11` / `0x12` |
| `Delete` / `Home` / `End` / `PageUp` / `PageDown` | `0x2E` / `0x24` / `0x23` / `0x21` / `0x22` |
| `Minus` `Equal` `BracketLeft` `BracketRight` `Backslash` `Semicolon` `Quote` `Comma` `Period` `Slash` `Backquote` | `0xBD` `0xBB` `0xDB` `0xDD` `0xDC` `0xBA` `0xDE` `0xBC` `0xBE` `0xBF` `0xC0` |

Mã không có trong bảng → bỏ qua. Mũi tên/Home/End/Delete/PageUp/PageDown cần cờ `KEYEVENTF_EXTENDEDKEY`.
- **Chống kẹt phím:** `InputSimulator` ghi lại phím/nút chuột đã `down` mà chưa `up`; nhận `STOP_REMOTE` hoặc mất kết nối TCP → gửi `up` cho tất cả.

---

## 5. CHỤP MÀN HÌNH REMOTE (`ScreenCapturer`)
- Chụp `Screen.PrimaryScreen.Bounds` bằng `Graphics.CopyFromScreen` (yêu cầu DPI aware – Mục 0).
- Scale về khung **tối đa 1920×1080 giữ đúng tỉ lệ màn hình** (v1.18: đây là **mức 0**; khung / JPEG / fps / ngân sách đổi theo mức chất lượng hiệu lực – Mục 5.3) (v1.8.3, trước là 1280×720; `ScreenCapturer.FitSize`: 1920×1080 giữ nguyên, 2560×1440 → 1920×1080, 1920×1200 → 1728×1080, 3840×1080 → 1920×540; màn hình nhỏ hơn khung không phóng to; kích thước chẵn), `InterpolationMode.Bilinear`, nén JPEG chất lượng **80, thích ứng 70–85** (v1.8.5 – trước 55 / 30–65 làm chữ nhòe ở 1080p; khung > 360 KB → −5, < 180 KB → +5). **Màn hình ≤ 1920×1080 được nén thẳng ảnh chụp** (`IsNativeSize`), không vẽ lại qua bộ lọc bilinear (vẽ cùng kích thước vẫn làm chữ nhòe nửa điểm ảnh). v1.19: màn hình kích thước lẻ (1365×767 → khung chẵn 1364×766) cũng đi đường nén thẳng – cắt ≤ 1 điểm ảnh ở mép phải/dưới thay vì vẽ lại cả khung (trước đây mọi khung bị bilinear, chữ nhòe); chỉ cấp bitmap cỡ màn hình khi thật sự thu nhỏ. Đổi độ phân giải → dựng lại bitmap và gửi khung mới ngay. Tọa độ chuột/phím vẫn chuẩn hóa 0–1 nên không đổi.
- **Tái sử dụng** `Bitmap`/`Graphics`/`MemoryStream` giữa các frame (không `new` mỗi frame → tránh GC và rò rỉ GDI handle).
- Nhịp **30 fps** (mỗi 33 ms, v1.22 – trước 20 fps / 50 ms) và **ngân sách 4 MB/s** (v1.22; trước 2,5 MB/s) (`MaxBytesPerSecond`, ≈ 20 Mbps – v1.8.5, trước 1,5 MB/s): gửi hết ngân sách trong 1 giây → chờ sang giây kế (màn hình đổi liên tục trên mạng chậm giảm fps thay vì nghẽn). Nếu frame trước chưa gửi xong (khóa ghi socket đang bận) → **bỏ frame** hiện tại, không xếp hàng.
- Thích ứng (v1.18 – thay quy tắc cũ 80 KB / 40 KB): frame > ngưỡng cao → giảm quality 5, < ngưỡng thấp → tăng 5, trong khoảng [min, max] của mức hiện tại; ngưỡng 360 KB / 180 KB ở mức 0, các mức 1–4 nhân theo tỉ lệ diện tích khung thực tế / (1920×1080), tối thiểu 24 KB / 12 KB (Mục 5.3).
- **Bỏ frame không đổi (`FrameChangeDetector`):**
  - Sau khi scale, lấy mẫu ảnh 1280×720 theo lưới **160×90** (mỗi 8 điểm ảnh lấy 1) rồi đổi sang luma nguyên `Y = (77R + 150G + 29B) >> 8`.
  - So với frame **đã gửi** gần nhất: có ≥ 2 điểm lệch quá 6 mức sáng thì coi là đã thay đổi. Ngưỡng 6 bỏ qua nhiễu ClearType/JPEG, còn con trỏ chuột di chuyển vẫn làm đổi nhiều điểm.
  - Frame không đổi thì **không nén JPEG, không gửi** (tiết kiệm CPU và băng thông khi màn hình đứng yên).
  - Vẫn gửi **keyframe mỗi 1s**, để modal Admin không hiện lớp phủ "không có hình" (5s) và người xem mới có hình ngay.
- Không có `STOP_REMOTE` nhưng mất kết nối TCP → dừng chụp ngay.
- **Giữ máy thức khi giáo viên đang xem (`KeepAwake`):** khi có phiên Remote **hoặc** đang gửi ảnh thu nhỏ (Mục 5.1) và còn kết nối → `SetThreadExecutionState(ES_CONTINUOUS | ES_DISPLAY_REQUIRED | ES_SYSTEM_REQUIRED)` để màn hình không tắt / máy không ngủ vì không có thao tác. Hết cả hai, mất kết nối, Fail-safe, thoát Agent → `SetThreadExecutionState(ES_CONTINUOUS)` (trả lại chính sách nguồn bình thường).
  - Hàm này có hiệu lực **theo thread** (thread chết là mất) → chỉ gọi trên **UI thread** (`Post` sau `START_REMOTE`/`STOP_REMOTE`/`START_THUMBNAILS`/`STOP_THUMBNAILS`/mất kết nối, kiểm lại mỗi 1 s cùng timer viewer). Không gọi từ thread capture hay ThreadPool.
  - Quyết định là hàm thuần (`KeepAwake.ShouldKeepAwake(remote, thumbnails, connected)`, có unit test); chỉ gọi Win32 khi trạng thái đổi; gọi thất bại (trả 0) → ghi WARN, lần sau thử lại. `--test-remote` (chụp thử) không giữ máy thức.
- **Ảnh thay thế "màn hình không khả dụng" (`ScreenAvailability` + `ScreenAvailabilityTracker` + `PlaceholderRenderer`)** – giáo viên không bao giờ chỉ thấy màn đen hoặc hình đứng yên không lời giải thích. Không đổi giao thức: vẫn là `SCREEN_FRAME` JPEG cùng kích thước 1280×720.
  - Mỗi nhịp, trước khi chụp: dò desktop nhận input bằng `OpenInputDesktop` + `GetUserObjectInformation(UOI_NAME)` (luôn `CloseDesktop`, nuốt mọi lỗi). Tên khác `"Default"` (Winlogon / UAC) → **màn hình bảo mật**, bỏ qua chụp.
  - Phân loại (hàm thuần `Classify`): `CopyFromScreen` ném lỗi → **màn hình bảo mật**; ảnh **đen hoàn toàn** (mọi điểm mẫu luma của lưới 160×90 – cùng lưới `FrameChangeDetector` – đều ≤ `BlackLumaMax = 3`) → **màn hình tắt / ngủ / nội dung được bảo vệ** (DRM, `SetWindowDisplayAffinity`, game toàn màn hình độc quyền); riêng ảnh đen mà không mở được input desktop (Winlogon đang hiện) → màn hình bảo mật. Ảnh không đen luôn được tin (gửi bình thường).
  - **Chống nháy:** chỉ đổi sang ảnh thay thế khi trạng thái xấu xuất hiện **≥ 2 lần chụp liên tiếp và kéo dài ≥ 1 s** (1 frame đen thoáng qua khi đổi độ phân giải / chuyển cửa sổ không làm hiện ảnh thay thế; trong lúc chờ không gửi gì, giữ frame thật cuối).
  - Ảnh thay thế: nền xám xanh đậm (slate), vạch nhấn vàng, câu tiếng Việt ở giữa – lỗi chụp/desktop bảo mật: *"Máy trạm đang ở màn hình bảo mật của Windows (khóa máy / UAC / Ctrl+Alt+Del)"*; ảnh đen: *"Màn hình máy trạm đang tắt, ở chế độ ngủ, hoặc nội dung được bảo vệ (không cho phép chụp)"* – kèm dòng nhỏ *"Cập nhật lúc HH:mm:ss"*. Vẽ thẳng lên Bitmap đầu ra của vòng chụp (cùng kích thước, cùng đường nén JPEG). Gửi **tối đa 1 lần / giây** (đổi lý do → gửi ngay; bị bỏ vì khóa ghi bận → thử lại nhịp sau) → đóng vai keyframe, modal Admin không hiện lớp phủ "không có hình".
  - Trong lúc không khả dụng, vòng chụp chậm lại còn 250 ms/nhịp (vẫn chụp để phát hiện phục hồi). Lần chụp **không đen đầu tiên** → quay lại frame thật ngay và ép keyframe (`FrameChangeDetector.ForceKeyframe()`), kể cả khi màn hình giống hệt frame thật cuối cùng.
  - **Giới hạn còn lại:** máy đang ở phiên người dùng khác (Fast User Switching), gập nắp laptop/không còn màn hình nào hoạt động, hoặc máy đã ngủ trước khi giáo viên bắt đầu xem → Agent không chụp được (hoặc không chạy) – giáo viên thấy ảnh thay thế (nếu Agent còn gửi được) hoặc lớp phủ "không có hình"/mất kết nối của Admin. Màn hình thật sự đen hoàn toàn ≥ 1 s (video cảnh đen, slide đen) cũng hiện ảnh thay thế "đang tắt / được bảo vệ" – chấp nhận được, tự hết khi có điểm ảnh sáng.

### 5.1. ẢNH THU NHỎ CHO LƯỚI GIÁM SÁT (`ThumbnailCapturer` – v1.2, `docs/01` §3 `0x0014`–`0x0016`)
- `START_THUMBNAILS` `{intervalMs, width}` → kẹp `intervalMs` 1000–10000 (mặc định 2000), `width` 160–480 (mặc định 320); payload rỗng → mặc định; JSON hỏng → WARN + bỏ qua.
- **1 thread nền riêng** (`ThumbnailCapturer`, BelowNormal), độc lập với `ScreenCapturer` (Bitmap/Graphics riêng) → chạy song song với remote 1-1 mà không ảnh hưởng nhau. Không chạy trên UI thread.
- Mỗi `intervalMs`: chụp `Screen.PrimaryScreen` (cùng nguồn với remote) → thu về rộng `width`, cao theo tỉ lệ màn hình (`HighQualityBilinear`) → `FrameChangeDetector` với **keyframe 10 s** (ảnh không đổi → không nén, không gửi; ít nhất 10 s gửi lại 1 ảnh) → JPEG chất lượng **50**; > 64 KB → thử 35 rồi 20; vẫn > 64 KB → bỏ ảnh đó.
- Gửi `THUMBNAIL_FRAME` qua `TrySendImmediate` (khóa ghi duy nhất của socket, không chờ khóa): khóa đang bận (frame remote/PING) → thử lại tối đa 5 lần cách 40 ms, rồi chờ nhịp sau (chưa `MarkSent` nên ảnh sẽ được gửi lại).
- `START_THUMBNAILS` lặp lại khi đang chạy → **idempotent**: chỉ cập nhật `intervalMs`/`width` (đánh thức vòng lặp để áp dụng ngay; đổi kích thước → gửi ảnh mới ngay). `STOP_THUMBNAILS` hoặc mất kết nối TCP → dừng (Server gửi lại `START_THUMBNAILS` sau handshake, `docs/01` §4).
- Lỗi chụp tạm thời (màn hình bảo mật UAC/Ctrl+Alt+Del) hoặc ảnh đen hoàn toàn → **ảnh thu nhỏ thay thế** theo đúng quy tắc Mục 5 (dò input desktop, ngưỡng luma ≤ 3, chống nháy ≥ 2 lần chụp và ≥ 1 s, cùng câu tiếng Việt + giờ cập nhật), cùng kích thước ảnh thu nhỏ, qua cùng thang chất lượng 50/35/20 và giới hạn 64 KB; ảnh thật trở lại ngay khi chụp được ảnh không đen (ép keyframe). Lỗi GDI+ bất ngờ → hủy Bitmap cache, lùi 5 s, **không bao giờ** làm sập Agent (mọi exception bị chặn trong thread).
- Đang gửi ảnh thu nhỏ (giáo viên đang xem lưới) cũng **giữ máy thức** như phiên Remote (Mục 5, `KeepAwake`).


### 5.2. CHỈ BÁO MINH BẠCH KHI GIÁO VIÊN ĐIỀU KHIỂN (`RemoteIndicatorState` + `RemoteIndicatorForm` – v1.5)
- Khi nhận `START_REMOTE` và `ScreenCapturer` thực sự chạy → báo cho sinh viên **"Giáo viên đang xem và điều khiển màn hình"**:
  - Tooltip tray đổi thành câu trên (thay trạng thái kết nối) trong suốt phiên; **1 balloon tray / phiên** (`START_REMOTE` lặp lại không hiện lại).
  - Một nhãn nhỏ (viên thuốc tối, chấm đỏ) ở **góc trên phải** `Screen.PrimaryScreen.WorkingArea`, tự vẽ theo `DeviceDpi` (PerMonitorV2), không có control con.
- **Không chiếm focus, không chặn chuột:** `ShowWithoutActivation = true`, `WS_EX_NOACTIVATE | WS_EX_TRANSPARENT | WS_EX_LAYERED | WS_EX_TOOLWINDOW | WS_EX_TOPMOST`, `WM_NCHITTEST → HTTRANSPARENT`, `WM_MOUSEACTIVATE → MA_NOACTIVATE`; lên trên bằng `SetWindowPos(HWND_TOPMOST, SWP_NOACTIVATE…)` (không set `TopMost`).
- **Không lọt vào frame Remote:** `SetWindowDisplayAffinity(hwnd, WDA_EXCLUDEFROMCAPTURE = 0x11)` (Windows 10 2004+). Lỗi / Windows cũ → ghi log INFO và bỏ qua (nhãn có thể xuất hiện trong ảnh gửi giáo viên – chấp nhận được).
- **Quyết định hiển thị là hàm thuần** (`RemoteIndicatorState`, có unit test): `nhãn hiện = remoteActive && connected && !locked && !kiosk`; tooltip = `remoteActive && connected`. Balloon chờ tới lúc nhãn được hiện lần đầu trong phiên (phiên bắt đầu khi đang khóa/thi → balloon hiện khi về màn hình bình thường; dừng trước đó → bỏ).
- **Ẩn khi:** `STOP_REMOTE`; mất kết nối TCP (phiên kết thúc – kết nối lại không tự hiện lại, Server phải gửi `START_REMOTE` mới); Fail-safe; và **trong lúc LockScreen / Kiosk** (hiện lại khi về trạng thái bình thường nếu phiên còn). Nhãn không bao giờ che màn hình khóa/bài thi.
- Luồng: thread mạng chỉ `Post` sang UI thread; cập nhật được gọi **đầu** `ApplyForms()` (ẩn trước khi dựng LockScreen), trong `FailSafeUnlock` (qua `ApplyState`) và mỗi 1 s (cùng timer viewer). Hàm cập nhật nuốt mọi exception → không bao giờ làm hỏng `UpdateHook()` hay Fail-safe; không đổi `AgentState`, không cài/gỡ hook.
- `--test-remote` (chụp thử, không gửi) **không** hiện chỉ báo; `START_REMOTE` thay luồng thử bằng luồng thật thì mới hiện. Không đổi giao thức / opcode.
- **Chiếu màn hình sinh viên cho cả lớp (Student Showcase, v1.6):** `START_REMOTE` có thể kèm JSON `{"showcase":true|false}` (`docs/01` §3). Chỉ giá trị JSON `true` mới bật showcase; payload rỗng / hỏng / kiểu khác → `false` (nhãn thường). Khi showcase: nhãn, tooltip tray và balloon dùng câu **"Màn hình của bạn đang được chiếu cho cả lớp"** (`RemoteIndicatorState.Text`; `RemoteIndicatorForm.SetText` đo lại kích thước). `START_REMOTE` lặp lại khi đang stream **không khởi động lại capture** (`ScreenCapturer.Start` là no-op khi đang chạy) – chỉ đổi chữ. Phiên đang chạy chuyển sang showcase → hiện **thêm 1 balloon** (sinh viên phải biết cả lớp đang thấy màn hình mình); `{"showcase":false}` chỉ đổi chữ về câu thường. `STOP_REMOTE` / mất kết nối / Fail-safe → xóa cờ showcase.
- Xem trước: `--preview-remote-badge` (tự đóng sau 15 s).

---

### 5.3. ĐIỀU KHIỂN TỪ XA THÍCH ỨNG MẠNG (v1.18 – `RemoteQualityProfile` + `RemoteQualityGovernor`, `docs/01` `0x001C REMOTE_QUALITY`, `0x0017 REMOTE_INFO.quality`)
Mạng yếu (Wi-Fi kém, VPN/ZeroTier khác mạng) → vòng chụp tự giảm độ phân giải / chất lượng JPEG / fps để hình vẫn mượt, độ trễ thấp; mạng tốt → tự nâng lại. **Không** đụng ảnh thu nhỏ (Mục 5.1) và trình chiếu UDP.
- **Bảng mức (`RemoteQualityProfile`, thuần, có unit test):**

  | level | Khung tối đa | JPEG min–max (bắt đầu) | fps tối đa (chu kỳ) | Ngân sách byte/s |
  |---|---|---|---|---|
  | 0 | 1920×1080 | 70–85 (80) | 30 (33 ms) | 4096 KB |
  | 1 | 1600×900 | 65–80 (75) | 25 (40 ms) | 2560 KB |
  | 2 | 1280×720 | 60–75 (70) | 20 (50 ms) | 1536 KB |
  | 3 | 1024×576 | 50–65 (60) | 15 (66 ms) | 800 KB |
  | 4 | 800×450 | 40–55 (50) | 12 (83 ms) | 400 KB |

  v1.22: tăng fps + ngân sách mọi mức (trước: 20/15/15/12/10 fps, 2560/1600/900/450/220 KB) – xem / điều khiển mượt hơn; mức 0 = hằng số `ScreenCapturer` (33 ms, 4 MB/s).

  "Khung tối đa" là hộp chứa: `ScreenCapturer.FitSize(screen, box)` giữ tỉ lệ, không phóng to, kích thước chẵn; màn hình nhỏ hơn hộp → nén thẳng (native). **Mức 0 = đúng hành vi v1.17** (kể cả ngưỡng 360/180 KB không nhân diện tích).
- **Mode (giảng viên chọn):** `AUTO` (mặc định) | `HIGH` | `BALANCED` | `LOW`. Mức hiệu lực: `AUTO` → `max(serverLevel, localLevel)`; mode cố định → đúng `level` Server gửi (localLevel vẫn tính nhưng không áp dụng).
- **`REMOTE_QUALITY` (S→A) `{"mode":"AUTO","level":2}`** – xử lý trên luồng mạng, chỉ ghi vào governor dưới 1 lock nhỏ (không chặn, không UI). `level` phải là số nguyên JSON (thiếu / chuỗi / null / số lẻ → bỏ cả gói + WARN), ngoài 0–4 → kẹp; `mode` lạ / thiếu / không phải chuỗi → `AUTO`. Đang stream → áp dụng ở khung kế tiếp; không stream → **ghi nhớ**. Mỗi phiên stream MỚI (capture chưa chạy lúc `START_REMOTE` → `ScreenCapturer.Start` gọi `BeginSession`) bắt đầu ở mode/level đã nhớ **nếu nhận trong 5 s trước đó**, ngược lại `AUTO` / level 0; localLevel = 0, chuỗi cửa sổ tốt = 0.
- **Bộ tự điều chỉnh phía máy trạm (`RemoteQualityGovernor`, thuần, đồng hồ đơn điệu truyền vào, có unit test)** – chiều lên của máy trạm chậm thì Server không thấy, nhưng `stream.Write` trong `TrySendImmediate` bị chặn lâu:
  - Mỗi khung **thật**: đo `writeMs` quanh sink (`Stopwatch`), gửi được → ghi `bytes` + `writeMs`; sink trả false → đếm `dropped`. Ảnh thay thế không tính.
  - Cửa sổ 2 s; < 4 khung (gửi + bỏ) → không kết luận (giữ nguyên chuỗi tốt). **Xấu**: avgWriteMs ≥ 70 **hoặc** tỉ lệ bỏ ≥ 0,3 → localLevel + 1 (tối đa 4), chuỗi tốt = 0. **Tốt**: avgWriteMs ≤ 20 và tỉ lệ bỏ ≤ 0,05 → chuỗi tốt + 1; đủ 3 cửa sổ tốt liên tiếp → localLevel − 1 (tối thiểu 0). Còn lại → chuỗi tốt = 0. **v1.19 (giữ mức, như Server):** cửa sổ Xấu ở mức L ghi `failedAt[L] = now`; nâng lên mức vừa hỏng trong 60 s cần **8** cửa sổ tốt (thay vì 3) – đường lên chịu được mức 2 nhưng không chịu mức 1 trước đây dao động 2 → 1 → 2 mỗi ≈ 8 s mãi mãi.
- **Vòng capture** (không thêm thread): đầu mỗi nhịp đọc `Snapshot()` của governor; mức hiệu lực đổi → đổi hộp khung, chất lượng về "bắt đầu" của mức mới, chu kỳ, ngân sách byte ngay khung đó + `ForceKeyframe`; JPEG luôn kẹp vào [min, max] của mức. Log 1 dòng mỗi lần đổi: `Remote quality: level 0→2 (server 2, local 0, AUTO) 1280x720`. Dòng "Capture stats" 5 s thêm `level N, write avg X ms`.
- **`REMOTE_INFO.quality`** `{"mode","level","serverLevel","localLevel","width","height","maxFps"}` (`level` = mức đang áp dụng, `width/height` = khung đang gửi): có trong **mọi** `REMOTE_INFO` khi đang stream, không có trường khi không stream (JSON y như v1.17). Mức hiệu lực hoặc kích thước khung đổi → vòng capture gửi thêm `REMOTE_INFO` (lý do `"quality"`) qua `_client.Post` (không chặn, không UI), **tối đa 1 lần / 1 s**, đổi liên tục → gửi trạng thái cuối (`RemoteInfoThrottle`).
- Tương thích: Server cũ không gửi `REMOTE_QUALITY` → localLevel vẫn tự giảm khi chiều lên chậm; Server cũ bỏ qua trường `quality`. Watchdog / fail-safe không liên quan.

## 6. THU THẬP HIỆU NĂNG (`MetricCollector`)
- **CPU (v1.19):** `PerformanceCounter("Processor Information", "% Processor Utility", "_Total")` – **đúng số Task Manager** (Windows 8+): thời gian bận × (xung hiện tại ÷ xung gốc), nên tính cả turbo, có thể > 100 → kẹp 100. Không có counter này → dự phòng `("Processor", "% Processor Time", "_Total")` (chỉ thời gian bận – trên CPU turbo thấp hơn Task Manager 20–40 %; đo trên i7-1255U: Time 33 % ↔ Utility 45 %). Giá trị là **trung bình** từ lần đọc trước (≈ 2 s nhịp METRICS), làm tròn 1 chữ số. Lần gọi `NextValue()` đầu luôn trả 0 → gọi bỏ 1 lần lúc khởi tạo.
- **RAM:** P/Invoke `GlobalMemoryStatusEx` → `dwMemoryLoad` (%) và `ullTotalPhys`. ⚠️ **Không** dùng `GC.GetGCMemoryInfo()` (đó là bộ nhớ của riêng tiến trình Agent, không phải của máy).
- **Disk:** `new DriveInfo(Path.GetPathRoot(Environment.SystemDirectory))` → `% used = (Total - AvailableFree) / Total * 100`.
- **Specs (gửi 1 lần trong Handshake):** WMI `Win32_OperatingSystem.Caption`, `Win32_Processor.Name`, tổng RAM, tổng dung lượng ổ hệ thống.

---

## 7. TIẾN TRÌNH (`ProcessManager`)
- **v1.7:** % CPU từng tiến trình (2 lần đọc `TotalProcessorTime` cách 0,5 s, chạy trên thread nền), tiêu đề cửa sổ chính, cờ `isProtected`; danh sách = top 30 RAM ∪ tiến trình ≥ 5 % CPU. Danh sách bảo vệ **dùng chung** `Focus.ProtectedProcesses` (36 tên: shell, bộ gõ `ctfmon`, `sihost`, `dwm`… + chính Agent) – trước v1.7 chỉ 11 tên nên lỡ tay có thể tắt bộ gõ tiếng Việt.
- `Process.GetProcesses()` → `Id`, `ProcessName + ".exe"`, `WorkingSet64 / 1024 / 1024` → top 30 theo RAM. Bọc `try/catch` từng process (một số process hệ thống ném `Win32Exception`).
- **Kill:** từ chối (`PROTECTED_PROCESS`) với: chính Agent, `System`, `Idle`, `csrss`, `wininit`, `winlogon`, `services`, `lsass`, `smss`, `svchost`, `dwm`, `explorer`. Còn lại → `process.Kill(entireProcessTree: true)`.

---

## 8. LỆNH NGUỒN
- `REBOOT` → `Process.Start("shutdown", "/r /t N /c \"…\"")`; `SHUTDOWN` → `/s`. v1.7: `N` = `delaySeconds` (0–600, thiếu → 5), chú thích = "Hybrid LabMaster – <giáo viên>: <ghi chú>" (đã bỏ `"`/ký tự điều khiển, ≤ 200) – `PowerCommands.BuildArguments` thuần, có unit test. Hiện hộp đếm ngược đỏ (Mục 3b).
- `CANCEL_POWER` (v1.7) → `shutdown /a`, đóng hộp đếm ngược, báo sinh viên máy tiếp tục hoạt động.

---

## 9. PHÁT HIỆN MÁY ẢO (`AntiCheatDetector.IsVirtualMachine`)
```csharp
public static bool IsVirtualMachine() {
    using var searcher = new ManagementObjectSearcher("SELECT Manufacturer, Model FROM Win32_ComputerSystem");
    foreach (ManagementObject obj in searcher.Get()) {
        string m = obj["Manufacturer"]?.ToString()?.ToLowerInvariant() ?? "";
        string model = obj["Model"]?.ToString()?.ToLowerInvariant() ?? "";
        if (m.Contains("vmware") || model.Contains("vmware") ||
            model.Contains("virtualbox") || m.Contains("innotek") ||
            m.Contains("qemu") || model.Contains("kvm") || m.Contains("xen") ||
            m.Contains("parallels") ||
            (m.Contains("microsoft corporation") && model.Contains("virtual"))) // Hyper-V; KHÔNG chặn máy Surface thật
            return true;
    }
    return false;
}
```
Bọc `try/catch`: WMI lỗi → coi như **không phải VM** (ghi log), không được chặn nhầm sinh viên.
Khi nhận `START_EXAM` mà là VM → **không hiển thị đề**, hiện thông báo "Không được làm bài trên máy ảo", gửi `EXAM_VIOLATION { VM_DETECTED }` (TC09).
- Kết quả kiểm tra VM được tính **1 lần trên thread nền khi Agent khởi động** và cache (WMI lần đầu có thể mất vài giây – không được chạy trên UI thread, xem Mục 2 quy tắc 6).
- `START_EXAM` đến khi kiểm tra VM **chưa xong** (Agent vừa khởi động lại giữa ca thi) → **hoãn** xử lý, không coi là máy thật: chỉ giữ `START_EXAM` mới nhất (gói gửi lại thay gói cũ → Kiosk chỉ mở 1 lần), xử lý tiếp trên UI thread (`Post`) khi WMI xong. WMI treo quá 15s → coi như **không phải VM** (giống lỗi WMI). `END_EXAM` cùng `examId` trong lúc chờ → bỏ gói đã hoãn; kết nối đổi trong lúc chờ → bỏ (Server sẽ gửi lại).
- Form thông báo VM là form thường (**không** TopMost, **không** cài hook, `IsKioskModeActive = false`) → không thể làm kẹt máy. Đóng khi nhận `END_EXAM` (không nộp bài), hoặc khi sau một lần kết nối lại 5s không nhận `START_EXAM`/`END_EXAM` của ca đó (ca đã kết thúc lúc Agent offline – cùng quy tắc phiên mồ côi, Mục 3 4b). Mất kết nối/Fail-safe **không** đóng form này (nó không khóa máy). `VM_DETECTED` chỉ gửi **1 lần / `examId`** (`START_EXAM` gửi lại do reconnect không gửi lại vi phạm).

---

## 10. GIÁM SÁT ĐA MÀN HÌNH
- `Screen.AllScreens.Length > 1` kiểm tra khi bắt đầu thi.
- Đăng ký `SystemEvents.DisplaySettingsChanged` (cần UI thread có message loop) **và** poll dự phòng mỗi 2 giây.
- Phát hiện > 1 màn hình trong lúc thi → che form thi bằng lớp cảnh báo đỏ, gửi `EXAM_VIOLATION { MULTI_MONITOR }` (1 lần cho mỗi lần chuyển trạng thái 1→2 màn hình). Rút màn hình phụ → tự mở lại form thi, giữ nguyên đáp án.
- Hủy đăng ký `SystemEvents` khi thoát (static event → rò rỉ bộ nhớ nếu không hủy).

---

## 11. NHẬN BÀI GIẢNG UDP MULTICAST (`MulticastReceiver` + `BroadcastViewerForm`)
- Tạo socket theo thứ tự: `new UdpClient()` → `Client.SetSocketOption(Socket, ReuseAddress, true)` → `Client.Bind(new IPEndPoint(IPAddress.Any, 5005))` → `JoinMulticastGroup(group, localIp)`. (`new UdpClient(5005)` bind ngay nên **không** đặt được ReuseAddress.)
- `localIp` = IP local của kết nối TCP tới Server, để join đúng card LAN (máy có card ảo VirtualBox/VPN sẽ join sai nếu để mặc định).
- Ráp frame theo `docs/01` Mục 7 (FrameId **khác** → bỏ frame đang ráp; reset bộ ráp khi nhận `BROADCAST_START`); decode bằng `Image.FromStream`; dispose ảnh cũ sau khi thay.
- `BROADCAST_START` → lưu `BroadcastRequested`, join group (group/port lấy từ payload, `appsettings` chỉ dự phòng). **Nhận lại** khi đang xem (Server gửi lại sau khi khởi động lại/Admin gọi lại `start`): cùng group/port → chỉ reset bộ ráp, **không** join lại (tránh `SocketException` vì đã là thành viên); khác group/port → rời nhóm cũ rồi join nhóm mới. **Phát bài giảng = khóa máy vào màn hình bài giảng** (Mục 0, trạng thái `BROADCAST`; chính sách nằm trong `BroadcastViewerPresenter`, có unit test):
  - Viewer **hiện NGAY khi nhận `BROADCAST_START`** (không chờ frame đầu) nếu không bị EXAM/LOCKED che, với trạng thái chờ "Đang chờ hình bài giảng từ giáo viên…". Hook bàn phím + `DisableTaskMgr` bật cùng lúc (`UpdateHook()`).
  - Phủ **mọi màn hình** (`BroadcastViewerGroup`, 1 form/màn hình như LockScreen): màn hình chính hiện ảnh bài giảng (không viền, fullscreen, `PictureBox.SizeMode = Zoom`), màn hình phụ là nền tối "Đang phát bài giảng – màn hình chính". Cắm/rút màn hình (kiểm tra mỗi 1s) → dựng lại bộ form (hiện bộ mới, giữ frame cuối, rồi đóng bộ cũ; sau đó `RefreshHook()`).
  - 5 giây không có frame → **không ẩn nữa**: hiện lại thẻ chờ đè lên frame cuối (máy vẫn khóa). Có frame mới → ẩn thẻ chờ. Admin App chết hẳn → Server tự dừng phát sau 30s mất WebSocket (`BroadcastService`) → `BROADCAST_STOP` → máy trở lại bình thường.
  - Chỉ đóng khi: `BROADCAST_STOP`; bị `LOCK_MACHINE`/`START_EXAM` che (giữ `BroadcastRequested`, hết khóa/thi → hiện lại); hoặc Fail-safe 15s (`docs/07` Mục 1 – xóa `BroadcastRequested`, rời group; Server gửi lại `BROADCAST_START` khi kết nối lại).
- **v1.7 – báo chất lượng nhận hình:** trong lúc có `BroadcastRequested`, mỗi gói `METRICS_REPORT` kèm `broadcast {fps, lossPercent, lastFrameAgeMs, state}` (`Broadcast/BroadcastReception` – thuần, có unit test; đếm khung giải mã được và khung bộ ráp bỏ).
- `BROADCAST_STOP` → đóng viewer, `DropMulticastGroup`, xóa `BroadcastRequested` → `ApplyState()` gỡ hook, khôi phục `DisableTaskMgr` (trừ khi vẫn đang khóa/thi) → sinh viên trở lại desktop.

---

## 12. NGÂN SÁCH TÀI NGUYÊN (ĐO BẰNG TASK MANAGER / PerfMon)
| Trạng thái | CPU | RAM (Working Set) |
| :--- | :--- | :--- |
| Chạy ngầm (chỉ PING + METRICS) | ≤ 2% | ≤ 60 MB |
| Đang remote 20 fps 1080p (v1.8.3) | ≤ 15% (đo lại trên máy thật – nén 1080p tốn hơn 720p) | ≤ 120 MB |
| Đang xem broadcast | ≤ 10% | ≤ 120 MB |

---

## 13. CHẾ ĐỘ TẬP TRUNG – CHẶN ỨNG DỤNG (`Focus/AppPolicyEnforcer` – v1.6, `docs/01` §3 `0x0060`/`0x0061`)
Giáo viên chọn cho cả phòng: **Tắt** / **Chặn danh sách** (`BLACKLIST`) / **Chỉ cho phép danh sách** (`WHITELIST`). Agent tự tắt ứng dụng vi phạm và báo về Server.

**Nhận `APP_POLICY` (`AppPolicy.Parse`, không bao giờ ném lỗi):**
- Payload rỗng, không phải object, thiếu/sai `mode` (không phân biệt hoa thường), JSON hỏng → **WARN + bỏ qua** (giữ chính sách cũ, `docs/01` §2).
- `processes`: mỗi mục trim + chữ thường rồi so regex `docs/01` (`^[a-z0-9._+ -]{1,60}\.exe$`, có `+` để nhận `notepad++.exe`); mục sai (đường dẫn, wildcard, thiếu `.exe`, không phải chuỗi…) bị bỏ, bỏ trùng, giữ tối đa 200.
- `BLACKLIST`/`WHITELIST` mà không còn tên hợp lệ nào → coi như **OFF** (whitelist rỗng sẽ tắt mọi ứng dụng có cửa sổ – không bao giờ được làm kẹt máy).
- `message`: 1 dòng, bỏ ký tự điều khiển, ≤ 200 ký tự, rỗng → `null`.
- Mỗi gói **thay toàn bộ** chính sách cũ và gỡ trạng thái tạm ngưng. Xử lý ngay trên thread mạng (thread-safe, không đụng UI).

**Quét (timer ThreadPool 2 s, lượt đầu chạy ngay khi nhận chính sách; `OFF` → dừng timer):**
- `Process.GetProcesses()`, chỉ xét tiến trình **cùng `SessionId` với Agent** (không đụng phiên người khác / dịch vụ session 0). Tên so sánh = `ProcessName` chữ thường + `.exe`.
- **Danh sách bảo vệ cứng** (`ProtectedProcesses`, không bao giờ tắt kể cả khi có trong `processes`; v1.19 thêm các tiến trình trợ giúp Windows tự bật lại theo nhu cầu – `backgroundtaskhost`, `shellhost`, `systemsettingsbroker`, `useroobebroker`, `credentialuibroker`, `pickerhost`, `comppkgsrv`, `searchprotocolhost`, `searchfilterhost`, `werfault`, `wermgr`, `widgets`, `widgetservice` – trước đây khóa tiến trình giờ thi tắt chúng, Windows bật lại, mỗi lần thành 1 vi phạm `TOOL_BLOCKED` oan; `PhoneExperienceHost` / `CrossDevice` vẫn bị tắt vì là kênh chiếu điện thoại): `system`, `idle`, `registry`, `memory compression`, `secure system`, `smss`, `csrss`, `wininit`, `winlogon`, `services`, `lsass`, `svchost`, `dwm`, `explorer`, `sihost`, `ctfmon`, `conhost`, `fontdrvhost`, `runtimebroker`, `taskhostw`, `searchhost`, `searchapp`, `searchui`, `startmenuexperiencehost`, `shellexperiencehost`, `textinputhost`, `applicationframehost`, `securityhealthsystray`, `dllhost`, `audiodg`, `smartscreen`, `lockapp`, `logonui`, `userinit`, `consent`, `labagent`; cộng PID 0–4, **PID của chính Agent** và **tên file thực thi của chính Agent** (kể cả khi bị đổi tên).
- `BLACKLIST`: tên có trong danh sách → tắt.
- `WHITELIST`: tiến trình **có cửa sổ chính hiển thị** mà tên không có trong danh sách → tắt; tiến trình không cửa sổ không bị đụng tới. "Cửa sổ chính hiển thị" = cùng quy tắc `Process.MainWindowHandle` (cửa sổ top-level không có owner và `IsWindowVisible`), tính bằng **một** lượt `EnumWindows` mỗi lần quét (không gọi `MainWindowHandle` cho từng tiến trình); bỏ qua cửa sổ bị DWM "cloak" (ứng dụng UWP chạy nền).
- Hàm quyết định thuần `AppPolicyEnforcer.Decide(policy, name, hasVisibleWindow, pid, ownPid, ownName)` / `ShouldKill(name, hasVisibleWindow, pid)` có unit test; phần gọi Win32 (`WindowsProcessPlatform` qua interface `IProcessPlatform`) mỏng – test chỉ dùng fake, không bao giờ liệt kê/tắt tiến trình thật.
- Tắt = `Process.Kill(entireProcessTree: true)` sau khi kiểm lại PID vẫn mang đúng tên (tránh PID bị tái sử dụng). Đã thoát → bỏ qua, không báo. Lỗi → `FAILED` + lý do ngắn (vd. `Không đủ quyền (ACCESS_DENIED)` khi sinh viên chạy ứng dụng bằng quyền admin; .NET từ chối tắt cây chứa chính Agent).

**Báo cáo & thông báo:**
- `APP_BLOCKED {processName, windowTitle (≤ 200, có thể rỗng), action: KILLED|FAILED, error, timestamp}` gửi fire-and-forget qua `AgentClient.Post` (cùng **một** write lock – Single Writer Law). Giới hạn **1 gói / tên tiến trình / 10 s** (ứng dụng tự mở lại vẫn bị tắt mỗi lượt 2 s, chỉ báo thưa).
- Balloon tray cho sinh viên (chỉ khi `KILLED`): "Ứng dụng `<tên>` bị chặn trong giờ học." + lời nhắn của giáo viên (≤ 255 ký tự), tối đa **1 balloon / 10 s**; hiện qua `Post` trên UI thread, không chiếm focus.

**Fail-safe & kết nối lại** (`docs/07` Mục 1c): chính sách bị **tạm ngưng** (giữ nhưng không tắt gì) khi
1. ≥ 15 s không nhận gói nào từ Server (enforcer tự kiểm mỗi lượt quét – watchdog chỉ hoạt động khi đang khóa đầu vào), hoặc Fail-safe của watchdog kích hoạt;
2. **handshake mới được chấp nhận** (gọi đồng bộ trong sự kiện `Connected`, trước khi vòng đọc xử lý các gói Server gửi ngay sau handshake): Server (`StateRestorer`) gửi lại `APP_POLICY` nếu phòng đang bật; nếu giáo viên đã tắt trong lúc máy mất kết nối thì không có gói nào → chính sách cũ không được sống sót qua lần kết nối lại.
Chỉ một `APP_POLICY` mới mới gỡ tạm ngưng. Mất kết nối ngắn (< 15 s) không làm ngưng chặn cho tới khi kết nối lại.

**Giới hạn đã biết:** ứng dụng UWP/Store (cửa sổ thuộc `ApplicationFrameHost` – được bảo vệ) không bị chặn bởi WHITELIST; ứng dụng chạy bằng quyền admin không tắt được từ Agent quyền user (báo `FAILED`); tên chứa ký tự ngoài regex `docs/01` (vd. chữ có dấu, đường dẫn) bị lọc bỏ.

---

## 14. VÀO BUỔI – DANH SÁCH LỚP + MÃ PHÒNG + PHÒNG CHỜ (v1.8, `docs/01` §3 `0x0080`–`0x0082`)

- **Trạng thái** (`Core/StudentPresence.cs`): `STUDENT_STATUS` được làm sạch bằng hàm thuần `StudentStatus.FromPayload` (state lạ/thiếu → `NONE`; `student` bỏ khi `NONE`; `retryAfterSeconds` → 0–3600) và giữ trong `StudentPresence` (bản ghi bất biến, đổi nguyên tử). Mất kết nối / Fail-safe → về "không có buổi" (đóng cửa sổ, ẩn mục tray); Server gửi lại sau handshake. Agent **không lưu PIN** (chỉ nằm trong ô nhập của cửa sổ và trong gói `STUDENT_JOIN`).
- **Cửa sổ "Vào buổi"** (`UI/StudentJoinForm`): cửa sổ thường (không TopMost, không modal, đóng được), giữa màn hình chính. Tiêu đề "`<teacher>` đã mở `<session>` “`<title>`”" + "Lớp: `<className>`". 3 mục: *Đã có tài khoản* (mã + PIN), *Kích hoạt lần đầu* (mã + mã kích hoạt lớp + PIN + nhập lại – kiểm 4–6 chữ số và khớp ở client), *Vào bằng mã phòng* (mã phòng + mã + họ tên 2–100). Lỗi `error` hiện ngay dưới form; nút gửi khóa trong lúc chờ trả lời (quá 10 s → báo "Máy chủ chưa phản hồi"); `retryAfterSeconds` > 0 → đếm ngược và khóa nút. `PENDING` → "Đang chờ `<manager>` duyệt…" + "Hủy yêu cầu" (`STUDENT_LEAVE`); `REJECTED` → dòng báo bị từ chối, cho thử lại; `ADMITTED` → đóng cửa sổ, balloon "Đã vào `<session>` … – xin chào `<name>`" (một lần cho mỗi buổi + người, không lặp sau khi kết nối lại).
- **Tự mở** (hàm thuần `StudentJoinPolicy.Decide`): chỉ khi có `session` và `state = NONE`, cửa sổ chưa mở, **không** đang khóa màn hình / Kiosk thi / xem bài giảng, và người dùng chưa đóng cửa sổ (hoặc chưa "Rời") cho cùng `session.id`. Khi Lock / Kiosk / bài giảng bắt đầu, cửa sổ đang mở bị đóng (không tính là người dùng đóng); sau đó chỉ mở lại qua tray.
- **Tray**: "Vào `<session>`…" (NONE / REJECTED), "Đang chờ duyệt…" (mờ, PENDING), "Rời `<session>` (`<code>` – `<name>`)" (ADMITTED → `STUDENT_LEAVE`); ẩn khi `session = null`. Mọi chữ vai trò lấy từ `AgentTerms`.
- **Kiosk thi**: nếu đang `ADMITTED` khi Kiosk được dựng và `ExamSession` chưa có thông tin, mã + họ tên được điền sẵn (chuẩn hóa như Kiosk, chỉ đọc); sinh viên chỉ bấm "Bắt đầu làm bài". Không `ADMITTED` / dữ liệu không hợp lệ theo Kiosk → nhập tay như cũ.
- Gửi `STUDENT_JOIN` / `STUDENT_LEAVE` qua `AgentClient.SendAsync` (cùng một write lock). Mọi xử lý UI chạy trên UI thread qua `Post`, không liên quan tới watchdog / hook.

---

## 15. BÀI TẬP THỰC HÀNH – NHẬN ĐỀ & NỘP BÀI (v1.10, `docs/01` `0x0090`–`0x0093`, `docs/03` Mục 15)

- **`Workspace/WorkspaceManager`** (logic thuần, test được): giữ bài đang chạy (`workspaceId`, `title`, `folderName`, `deadline` theo đồng hồ máy = `now + (deadlineAt − serverNow)`, `token`, đường dẫn tải / nộp). Mọi việc mạng / đĩa chạy trên **luồng nền** (`Task.Run`), không chặn luồng đọc TCP và không chặn UI; cập nhật UI bằng `BeginInvoke`.
- **Nhận đề:** tải `http://<ServerHost>:<httpPort><path>?computerId&token` (HttpClient, timeout 60 s, ≤ 50 MB – đọc theo luồng, quá cỡ thì hủy), kiểm `sha256`, sai → tải lại (tối đa 3 lần). Thư mục: `Environment.GetFolderPath(Desktop)\BaiTap\<folderName>`; đã có file ẩn `.labmaster-workspace` cùng `workspaceId` → **không giải nén lại** (giữ bài đang làm); thư mục trùng tên của bài khác → `<folderName> (2)`… Giải nén an toàn: bỏ mục có đường dẫn tuyệt đối / `..` / đi ra ngoài thư mục đích (zip slip), không ghi đè file đã có. Xong → `WORKSPACE_STATUS READY` (kèm `folder`); lỗi → `DOWNLOAD_FAILED` + `detail`.
- **Nộp bài** (`WORKSPACE_COLLECT`, hoặc `collecting = true`): nén thư mục (bỏ `bin`, `obj`, `.vs`, `.idea`, `.vscode`, `node_modules`, `.git`, `__pycache__`, `x64`, `Debug`, `Release`, file đánh dấu; file đang bị IDE khóa → mở với `FileShare.ReadWrite | Delete`, vẫn không đọc được thì bỏ qua và ghi vào `detail`), tối đa 50 MB / 5 000 file → POST `application/zip` kèm `X-Student-Code` / `X-Student-Name`; thử lại 3 lần (2 s, 5 s, 10 s). Xong → `SUBMITTED`; lỗi → `SUBMIT_FAILED` + `detail`. Thư mục bài làm **không bị xóa**.
- **Cửa sổ đồng hồ `UI/WorkspaceTimerForm`:** cửa sổ nhỏ luôn nổi (`TopMost`, không chiếm Alt+Tab, kéo di chuyển được, mặc định góc dưới phải, không giành focus khi hiện – `WS_EX_NOACTIVATE`), DPI-aware như các form khác:
  - Tên bài + "Còn mm:ss" (≥ 1 giờ: "h:mm:ss"); còn ≤ 5 phút đổi màu cam.
  - Hết giờ: nền đỏ "Đã hết giờ – chờ giảng viên thu bài" + "Trễ N phút" (KHÔNG tự nộp, vẫn sửa được).
  - Nút **Mở thư mục** (Explorer), ô **Mã** / **Họ tên** (điền sẵn từ `STUDENT_STATUS` nếu đã vào buổi; sinh viên sửa được; dùng làm `X-Student-Code/Name`).
  - Đang nộp: "Đang nộp bài…"; xong: "Đã nộp lúc hh:mm ✓" (đồng hồ dừng, giữ cửa sổ tới khi nhận `WORKSPACE_END` hoặc bài khác); lỗi: "Nộp bài lỗi – giảng viên sẽ thu lại".
  - `WORKSPACE_END` → đóng cửa sổ. Fail-safe 15 s không áp dụng (không khóa máy). Đang thi (Kiosk) → cửa sổ đồng hồ ẩn, hiện lại sau khi thi xong.
- Không dùng tới quyền quản trị; mọi thứ nằm trong hồ sơ người dùng đang đăng nhập.

---

## 16. NHẮN GIẢNG VIÊN & GIƠ TAY (v1.11, `docs/01` `0x0037`–`0x0039`)

- **Menu khay** thêm: **"✋ Giơ tay"** / **"Hạ tay"** (đổi theo `HAND_STATE`), **"Nhắn giảng viên…"**. Ẩn / mờ khi đang thi (Kiosk) hoặc chưa kết nối Server.
- **v1.22 – "Nhắn quản trị viên…"** (ngay dưới "Nhắn giảng viên…", cùng quy tắc ẩn / mờ): cửa sổ `ChatForm` thứ hai, nhật ký riêng (không có hàng Giơ tay). Gửi → `STUDENT_MESSAGE` có `"to":"ADMIN"`. Tin `SHOW_MESSAGE` có `"audience":"ADMIN"` vào hội thoại này; nút "Trả lời" của hộp tin mở đúng hội thoại của tin đó.
- **`UI/ChatForm`** (cửa sổ nhỏ thường, có thanh tiêu đề, DPI-aware, luôn nổi khi mở, chỉ 1 cửa sổ): danh sách hội thoại của lần chạy Agent này (tin giảng viên nhận qua `SHOW_MESSAGE` + tin mình đã gửi, kèm giờ), ô nhập (≤ 500 ký tự, Enter = gửi, Shift+Enter = xuống dòng), nút **Gửi**, nút **Giơ tay / Hạ tay** + ô "Lý do" ngắn (≤ 100). Gửi → `STUDENT_MESSAGE` (kèm `replyTo` nếu mở từ nút **Trả lời** của một tin); cách tin trước < 2 s → không gửi, hiện "Gửi chậm lại một chút".
- **Hộp tin nhắn giảng viên** (`SHOW_MESSAGE`): thêm nút **"Trả lời"** → mở `ChatForm` với `replyTo = messageId` (vẫn giữ "Đã hiểu" / Đóng như cũ).
- **Giơ tay:** gửi `HAND_RAISE {raised:true, note}`; khi `HAND_STATE.raised = true` hiện huy hiệu nhỏ luôn nổi ở góc trên phải "✋ Đang chờ hỗ trợ · thứ N" (không giành focus, bấm để Hạ tay); `raised = false` với `reason = TEACHER` → thông báo ngắn "Giảng viên đã thấy yêu cầu của bạn". Kết nối lại nhận `HAND_STATE` `SYNC` để khôi phục huy hiệu.
- Danh tính gửi kèm: `studentCode` / `studentName` từ `STUDENT_STATUS` (nếu đã vào buổi).

---

## 17. GIÁM SÁT CHUYÊN SÂU & ĐIỀU KHIỂN NÂNG CAO (v1.12, `docs/01` `0x0003` v1.12, `0x0017`–`0x001B`, `0x00A0`)

- **`Monitoring/ActivityProbe`**: mỗi lần gửi `METRICS_REPORT` (2 s) đọc `GetForegroundWindow` → `GetWindowThreadProcessId` → tên tiến trình (`Process.ProcessName + ".exe"`, lỗi quyền → `null`) và `GetWindowText` (cắt 200); `GetLastInputInfo` → `idleSeconds` (dùng `Environment.TickCount64` để tránh tràn 49 ngày). Cửa sổ của chính Agent (Kiosk, đồng hồ bài tập…) vẫn báo đúng tên. Chi phí ≤ 1 ms / lần, không cấp phát lớn.
  **v1.22 `ActivityProbe.OpenApps()`**: cùng nhịp 2 s, `EnumWindows` lấy các cửa sổ ứng dụng như thanh tác vụ (`IsWindowVisible`, không owner, không `DWMWA_CLOAKED`, không `WS_EX_TOOLWINDOW`, có tiêu đề, bỏ lớp `Progman`/`WorkerW`/`Shell_TrayWnd`) → `openApps` (cửa sổ phía trước đầu tiên, bỏ cửa sổ của chính Agent, trùng tiến trình + tiêu đề 1 lần, ≤ 20; tên tiến trình nhớ theo PID). Không bao giờ ném lỗi (lỗi → danh sách rỗng).
- **`Monitoring/UsbWatcher`**: theo dõi `Win32_DeviceChangeEvent` (WMI, `ManagementEventWatcher`) – có sự kiện thì quét `Win32_PnPEntity` (chỉ thiết bị `PNPDeviceID` bắt đầu `USB\`, `USBSTOR\`, `HID\`, `SWD\WPDBUSENUM\`, `BTH`) và so với ảnh chụp trước; không có WMI → quét định kỳ 5 s. Phân loại theo `PNPClass`/`Service`: Keyboard/Mouse/HIDClass → HID; DiskDrive/USBSTOR/Volume → STORAGE; WPD → PHONE; Net → NETWORK; Bluetooth → BLUETOOTH; Image/Camera → CAMERA; Media/AudioEndpoint → AUDIO; còn lại OTHER; bỏ USB hub / host controller / composite parent. Gom các thành phần cùng `VID&PID` xuất hiện trong 2 s thành 1 sự kiện (lớp nguy hiểm nhất). Logic phân loại / gom / so sánh tách thành hàm thuần có test. Đang thi + lớp STORAGE/PHONE/NETWORK → thêm `EXAM_VIOLATION USB_DEVICE`.
- **Remote nhiều màn hình**: `ScreenCapturer` nhận chỉ số màn hình (`Screen.AllScreens`, sắp màn hình chính trước), tọa độ `INPUT_EVENT` quy đổi theo vùng của màn hình đang stream; gửi `REMOTE_INFO` khi bắt đầu stream, khi đổi màn hình và khi `SystemEvents.DisplaySettingsChanged`.
- **Clipboard**: `CLIPBOARD_SET` / `CLIPBOARD_GET` thực hiện trên luồng UI (`BeginInvoke`; `Clipboard.SetText` thử lại 3 lần khi clipboard đang bị khóa); chỉ khi đang stream và không ở Kiosk.

## 18. CHỐNG GIAN LẬN: ẢNH BẰNG CHỨNG (v1.15, `docs/01` `0x0021` v1.15, `0x0025`/`0x0026`)

- **`EXAM_VIOLATION` thêm `eventId` + `severity`** (`ExamController.BuildViolation`): mọi vi phạm `WARN` (FOCUS_LOST, MULTI_MONITOR, USB_DEVICE, TOOL_BLOCKED mở mới / không tắt được, VM_DETECTED) sinh `eventId` = "e-" + 8 hex thường (`EvidencePayload.NewEventId`, RNG mật mã). Lần quét lúc phát đề ("Khi phát đề đã tắt N chương trình…", `BuildSweepViolation`) gửi `severity: "INFO"`, **không** `eventId`, **không** chụp – Server ghi nhận nhưng không tính điểm rủi ro.
- **`Exam/EvidenceService`** (không phụ thuộc WinForms, có test): sau khi gửi (hoặc xếp hàng) `EXAM_VIOLATION` WARN → `Task.Run` chụp + mã hóa + gửi `VIOLATION_EVIDENCE` `kind: "VIOLATION"` **ngoài luồng UI** (không bao giờ chặn watchdog / hook); ảnh chỉ được gửi sau khi tác vụ gửi vi phạm cùng `eventId` xong (Server thấy vi phạm trước). Các lần chụp chạy tuần tự (`SemaphoreSlim`). `FOCUS_LOST` chờ **300 ms** rồi mới chụp (để cửa sổ chen lên kịp vẽ).
- **`Exam/EvidenceCapturer`** (`ScreenEvidenceCapture`): chụp THẬT toàn bộ màn hình ảo `SystemInformation.VirtualScreen` (mọi màn hình) bằng `CopyFromScreen` – **không** dùng khung thay thế `PlaceholderRenderer`; vùng cửa sổ bài thi đen (WDA_MONITOR, §3a) là bình thường → bằng chứng chỉ cho thấy cửa sổ khác chen lên, không lộ đề. Đọc cửa sổ foreground lúc chụp (`IActivityPlatform`): tên tiến trình (≤ 120), tiêu đề (≤ 200, rỗng → null), số màn hình. Màn hình bảo mật / lỗi GDI → bỏ ảnh (vi phạm vẫn đã gửi).
- **Kích thước ảnh** (`EvidenceJpeg`, hàm thuần có test): thu nhỏ để cạnh dài ≤ 1600 px, JPEG chất lượng 60; > 1 MB → 45 → 30; vẫn > 1 MB → thu nhỏ tiếp ×0,75 (chất lượng 30) tới cạnh dài 320 px.
- **Giới hạn** (`EvidenceRateLimiter`): mỗi loại vi phạm ≤ 1 ảnh / 20 giây; ≤ 40 ảnh / phiên thi (đổi `examId` = phiên mới). `MANUAL` không tính giới hạn 20 giây nhưng tính vào 40. Vượt → `EXAM_VIOLATION` vẫn gửi (có `eventId`), chỉ không có ảnh.
- **Mất kết nối** (`EvidenceQueue`): vi phạm vào hàng đợi như cũ (§3 mục 6); ảnh đã mã hóa giữ tối đa **5 ảnh mới nhất** trong bộ nhớ. Sau `HANDSHAKE_RESP`: gửi lần lượt các vi phạm trong hàng đợi, **rồi** mới gửi ảnh (chỉ của ca thi Agent còn giữ; ca khác bỏ); gửi lỗi giữa chừng → phần còn lại trả về đầu hàng đợi.
- **`CAPTURE_EVIDENCE {examId, requestId}`** (`ExamController.OnCaptureEvidence`, luồng UI chỉ chuyển tiếp): chỉ xử lý khi đang có phiên thi đúng `examId` ở Kiosk và `requestId` hợp lệ (≤ 40, `[A-Za-z0-9_-]`) → chụp và gửi `kind: "MANUAL"`, `eventId = requestId`, `violationType: null`. Không thi / ca khác → bỏ qua (ghi log).
- **Payload** `[4 byte Big-Endian: J][J byte JSON UTF-8][JPEG]` (`EvidencePayload.Encode` / `TryDecode`) – test vector `docs/01` (`{"examId":1}` + `FF D8 FF D9` → 20 byte). Ghi bằng `AgentClient.SendAsync` (cùng khóa ghi duy nhất của socket).
- **Thông báo minh bạch:** màn hình thông tin trước khi làm bài của `ExamKioskForm` hiện dòng "Bài kiểm tra được giám sát: khi có vi phạm, màn hình sẽ được chụp lại làm bằng chứng gửi giảng viên."
- Unit test (`EvidenceV115Tests`) dùng `IEvidenceCapture` giả – không bao giờ chụp màn hình thật.

## 19. TIỆN ÍCH LỚP HỌC v1.19 – MỞ CHƯƠNG TRÌNH / WEB, NHẬN FILE, ĐĂNG XUẤT (`docs/01` `0x003A`–`0x003E`)
- `LAUNCH` (`Classroom/ProgramLauncher`): kiểm lại payload như Server; chạy `Process.Start(UseShellExecute=true)` trên **luồng STA ngắn hạn** (không phải luồng UI – chương trình mở chậm không làm treo hook / form), mở rộng `%BIẾN%`; trả `LAUNCH_RESULT` (lỗi Win32 2/3/5/1155/1223 → câu tiếng Việt). Kiosk thi đang mở → từ chối.
- `FILE_PUSH` (`Classroom/FileReceiver`): HTTP + đĩa trên thread pool, dùng chung `HttpWorkspaceClient`; file tạm `.labmaster-<id>-<n>.part` trong `Desktop\TaiLieu` rồi đổi tên (không ghi đè); kiểm sha256; 3 lần thử. Xong → popup "Đã nhận file …" (ẩn khi đang thi) + `FILE_STATUS`. v1.19+: nhiều file đến cách nhau ≤ 30 s gộp vào **1** thông báo (`Classroom/ReceivedFilesNotice`: "Đã nhận 3 file: “a.pdf”, … Các file được lưu trong thư mục Desktop\TaiLieu.", tối đa 4 tên + "và N file khác").
- `LOGOFF` (`Classroom/LogoffScheduler`): popup đếm ngược dùng chung với `REBOOT` / `SHUTDOWN` (tiêu đề "Máy sắp đăng xuất"), timer riêng → `ExitWindowsEx(EWX_LOGOFF | EWX_FORCEIFHUNG)`; `CANCEL_POWER` hủy; lệnh mới thay lệnh cũ; Kiosk thi đang mở → bỏ qua.
