# SPECIFICATION: FAIL-SAFE RECOVERY & SECURITY MECHANISMS – v1.1

> **Mục tiêu:** Không bao giờ để máy phòng lab bị kẹt; chặn thiết bị lạ; bảo vệ đề thi.

---

## 1. FAIL-SAFE WATCHDOG 15 GIÂY

### Bài toán
Giáo viên đang Khóa máy, đang thi (Kiosk) hoặc **đang phát bài giảng** (máy bị giữ trong màn hình bài giảng, `docs/04` Mục 0/11) mà Server sập / mất điện / đứt cáp → máy trạm bị khóa cứng vĩnh viễn.

### Định nghĩa chính xác
- `lastServerPacketUtc`: thời điểm nhận **gói hợp lệ bất kỳ** từ Server (PONG, lệnh...). Khởi tạo = thời điểm Handshake được chấp thuận.
- Watchdog **chỉ** hành động khi máy đang **khóa đầu vào**: `isScreenLocked || isKioskModeActive || broadcastRequested != null` (`AgentState.IsInputLocked`).
- Ngưỡng: `now - lastServerPacketMs ≥ 15000 ms` → `TriggerEmergencyFailSafeUnlock()`.
- Dùng **đồng hồ đơn điệu** `Environment.TickCount64` (không dùng `DateTime`): đồng bộ giờ Windows lùi/tiến đồng hồ không làm Fail-safe chậm hàng giờ hoặc kích hoạt nhầm. `DateTime` chỉ dùng để ghi log.

### Cài đặt trên C# Agent
```csharp
private readonly System.Timers.Timer _watchdog = new(1000) { AutoReset = true };

private void WatchdogCheck(object? sender, ElapsedEventArgs e) {
    if (!_state.IsInputLocked) return;   // Khóa || Kiosk || đang phát bài giảng
    var elapsed = (Environment.TickCount64 - _client.LastServerPacketMs) / 1000.0;
    if (elapsed >= 15.0) TriggerEmergencyFailSafeUnlock();
}

private void TriggerEmergencyFailSafeUnlock() {
    // 1. Thread timer CHỈ hạ cờ chặn phím -> bàn phím dùng lại được tức thì (kể cả khi UI thread đang bận)
    _keyboardHook.Blocking = false;
    _taskManagerPolicy.Release();       // Mục 1b: khôi phục DisableTaskMgr (không bao giờ ném lỗi)
    // 2. Mọi thay đổi trạng thái/Form làm trên UI thread qua ApplyState() (docs/04 Mục 0), KHÔNG chờ (Post, không Invoke)
    _uiContext.Post(_ => {
        // Kiểm lại: trong lúc chờ Post có thể đã kết nối lại và vừa nhận LOCK/START_EXAM mới -> không được xóa trạng thái mới
        var elapsed = (Environment.TickCount64 - _client.LastServerPacketMs) / 1000.0;
        if (elapsed < 15.0) { _state.ApplyState(); return; }   // ApplyState -> UpdateHook -> InstallHook đặt lại Blocking = true nếu còn khóa/thi
        _state.IsScreenLocked = false;
        _state.IsKioskModeActive = false;
        _state.PendingLock = null;      // Server sẽ gửi lại LOCK_MACHINE khi kết nối lại
        _state.BroadcastRequested = null; // Server (StateRestorer) gửi lại BROADCAST_START khi kết nối lại
        _multicast.Stop();              // rời group multicast
        _kioskForm?.ForceClose();       // bật _allowClose rồi Close()
        _lockForm?.ForceClose();
        _state.ApplyState();            // đóng viewer bài giảng, gỡ hook (UpdateHook), khôi phục DisableTaskMgr
        _log.Warn($"FAIL-SAFE ACTIVATED: Screen unlocked due to server heartbeat timeout at {DateTime.Now:O}");
    }, null);
}
```

### Sau khi Fail-safe kích hoạt
- Agent vẫn tiếp tục thử kết nối lại mỗi 3s.
- Đáp án đang làm được giữ trong đối tượng `ExamSession` (tách khỏi Form) → không mất khi form bị đóng.
- Kết nối lại thành công → Server **khôi phục trạng thái** (`docs/01` Mục 4): ca thi còn `ACTIVE` và máy chưa nộp → gửi lại `START_EXAM` (cùng `examId` → Agent mở lại Kiosk với đáp án cũ); ca đang `ENDING` → gửi `END_EXAM` (Agent tự nộp bài còn giữ); `computers.lock_requested = true` → gửi lại `LOCK_MACHINE`; phòng còn đang phát bài giảng → gửi lại `BROADCAST_START` (máy lại bị giữ trong màn hình bài giảng).
- Ý định khóa và hẹn giờ ca thi được lưu/tính lại từ **DB**, nên vẫn khôi phục đúng kể cả khi nguyên nhân Fail-safe là **chính Server bị tắt rồi bật lại** (trường hợp phổ biến nhất).

### Thời gian kích hoạt thực tế (dùng khi đo TC04)
Server chỉ gửi PONG mỗi ~3s, nên gói cuối cùng đến **trước** thời điểm tắt Server từ 0 đến ~3s. Watchdog tính 15s từ gói cuối và kiểm tra mỗi 1s, vì vậy:
- Tính từ **gói cuối cùng của Server** (xem Wireshark): mở khóa sau **15–16s** ← tiêu chí chính.
- Tính từ **lúc tắt Server**: mở khóa sau **12–17s** ← chỉ để tham khảo.
- Lưu ý: khi **chính Server tắt**, Server không thể ghi vi phạm cho khoảng thời gian đó. `AGENT_DISCONNECTED` chỉ được ghi khi Server còn sống mà một Agent mất kết nối (rút dây, tắt máy, kill Agent) – `docs/05` Mục 2 `OfflineScanner`.

### An toàn khi thoát / crash
- Agent crash → Windows tự gỡ hook của tiến trình đã chết; form TopMost biến mất theo tiến trình → máy không bị kẹt.
- `Application.ApplicationExit` và `AppDomain.CurrentDomain.ProcessExit` đều gọi `UninstallHook()` và khôi phục `DisableTaskMgr` (Mục 1b).
- Crash/bị kill khi đang khóa → giá trị `DisableTaskMgr` có thể còn lại; lần khởi động Agent kế tiếp (đăng nhập lại) tự khôi phục nhờ marker (Mục 1b).
- **v1.7:** ngoại lệ không bắt được sắp làm chết tiến trình (`AppDomain.UnhandledException` với `IsTerminating`) → Agent gọi `EmergencyRelease` (hạ `Blocking`, khôi phục `DisableTaskMgr`) và ghi log trước khi thoát, nên không phải chờ lần đăng nhập sau.

### 1d. BÁO CÁO FAIL-SAFE & GIỮ HOOK SỐNG (v1.7)
- **Báo giảng viên:** lúc kích hoạt, Agent ghi lại thời điểm, số giây im lặng và các trạng thái vừa được trả (`EXAM`/`LOCKED`/`BROADCAST`) vào `FailSafeJournal` (gộp nhiều lần: giữ lần mới nhất + đếm). Báo cáo đi kèm `HANDSHAKE_REQ.failSafe` (`docs/01` Mục 3) ở lần kết nối lại; chỉ xóa khi handshake chứa nó được chấp nhận (handshake bị từ chối / rớt → gửi lại lần sau). Server ghi audit `FAILSAFE_UNLOCK` (người thực hiện = hệ thống, chi tiết `silence=17.3s, states=LOCKED, count=1, at=…, RELOCKED`) và đẩy sự kiện `FAILSAFE` lên `/topic/computers/events`; Admin App hiện thông báo vàng "LAB01-PC05 đã tự mở khóa – mất kết nối máy chủ 17 giây khi đang bị khóa. Máy đã được khóa lại tự động" (`relocked` = máy còn `lock_requested` nên `StateRestorer` vừa khóa lại).
- **Báo sinh viên:** bong bóng khay hệ thống 8 giây "Không liên lạc được máy chủ quá 15 giây nên máy đã tự mở khóa màn hình…" để sinh viên biết vì sao màn hình mở (không phải do giảng viên).
- **Hook không bị Windows gỡ âm thầm:** trong lúc khóa đầu vào, watchdog thay hook bàn phím mới mỗi **30 giây** (`ReinstallHook`, chạy trên UI thread qua `Post`). Windows tự gỡ LL hook có callback từng vượt `LowLevelHooksTimeout` mà không báo; trước v1.7 chỉ cài lại sau khi dựng Form nặng, nay một ca thi dài cũng không mất chặn Alt+Tab quá 30 giây. Fail-safe luôn được kiểm trước (đã quá 15 s thì không làm mới mà mở khóa).

### 1b. VÔ HIỆU TASK MANAGER KHI KHÓA ĐẦU VÀO (`TaskManagerPolicyGuard`)
- `Ctrl+Alt+Del` không chặn được ở user-mode (`docs/04` Mục 2). Vì vậy trong **mọi** trạng thái khóa đầu vào (LOCKED, Kiosk, đang phát bài giảng) Agent đặt `HKCU\Software\Microsoft\Windows\CurrentVersion\Policies\System\DisableTaskMgr = 1` (DWORD) → mục "Task Manager" trên màn hình Ctrl+Alt+Del và `Ctrl+Shift+Esc` báo "Task Manager has been disabled by your administrator". HKCU nên không cần quyền admin.
- **Chỉ gỡ cái Agent đã đặt:** trước lần ghi đầu, trạng thái cũ được lưu vào marker `HKCU\Software\HybridLabMaster\DisableTaskMgrBackup` (`absent` hoặc `dword:N`). Khôi phục = ghi lại đúng giá trị cũ (hoặc xóa nếu trước đó không có) rồi xóa marker. Không có marker → không đụng vào giá trị (ví dụ GPO của trường đã đặt sẵn).
- Khôi phục khi: rời mọi trạng thái khóa (`UpdateHook()`), Fail-safe (ngay trên thread timer, cùng lúc hạ `Blocking`), thoát bình thường (`ApplicationExit`/`ProcessExit`/Dispose), và **lúc Agent khởi động** (`RecoverStale()` – dọn giá trị do lần chạy trước bị crash/kill để lại).
- Không bao giờ ném lỗi: bị từ chối quyền (GPO khóa nhánh Policies) → log `WARN`, phần còn lại vẫn chạy. Chỉ ghi registry khi đổi trạng thái (vài thao tác < 1 ms trên UI thread). Có interface `IPolicyRegistry` để unit test không chạm registry thật.
- **Giới hạn còn lại (ghi vào báo cáo):** màn hình Ctrl+Alt+Del vẫn hiện; "Lock" quay lại đúng màn hình đang khóa; **"Sign out"/"Switch user"** kết thúc/rời phiên → Agent mất kết nối → Server thấy máy offline (`AGENT_DISCONNECTED` trong ca thi). Switch user đã bị tắt bởi script cài đặt (`HideFastUserSwitching`, `docs/04` Mục 0). Agent bị kill bằng công cụ khác (ví dụ `taskkill` từ cmd nếu chưa bị chặn) → `DisableTaskMgr` còn lại tới lần đăng nhập kế tiếp.

### 1c. FAIL-SAFE VỚI CHẾ ĐỘ TẬP TRUNG (v1.6, `docs/04` Mục 13)
Kiểm soát ứng dụng **không** khóa đầu vào (không hook, không `DisableTaskMgr`, không Form), nhưng tự tắt ứng dụng – Server chết mà Agent vẫn chặn thì sinh viên bị kẹt với một chính sách không ai gỡ được. Quy tắc:
- **≥ 15 s không nhận gói nào từ Server** (cùng ngưỡng, cùng đồng hồ đơn điệu `LastServerPacketMs`) → **tạm ngưng chặn**: giữ chính sách trong bộ nhớ nhưng không tắt gì nữa, dừng timer quét. `AppPolicyEnforcer` tự kiểm điều kiện này ở mỗi lượt quét 2 s, vì watchdog Mục 1 chỉ hành động khi máy đang khóa đầu vào; Fail-safe của watchdog (khi đang khóa/thi/xem bài giảng) cũng gọi tạm ngưng.
- **Handshake mới được chấp nhận** → cũng tạm ngưng (giáo viên có thể đã tắt chế độ tập trung trong lúc máy mất kết nối, khi đó Server không gửi gì).
- Chỉ một gói `APP_POLICY` **mới** mới gỡ tạm ngưng. Server (`StateRestorer`) gửi lại ngay sau handshake nếu phòng **đã từng cấu hình** chế độ tập trung – kể cả khi đang `OFF` (gói `{"mode":"OFF"}` giúp Agent bỏ hẳn chính sách cũ nếu giáo viên tắt trong lúc máy mất kết nối < 15 s); phòng chưa từng cấu hình → không gửi gì. Chuyển máy sang phòng chưa từng cấu hình → Server gửi `{"mode":"OFF"}`.
- Server kiểm `APP_BLOCKED` (regex tên, `action`), giới hạn **30 gói / máy / phút** (ngoài giới hạn 1 gói / tên / 10 s của Agent) để Agent lỗi hoặc giả mạo không làm ngập DB / Dashboard.
- Mất kết nối ngắn (< 15 s, chưa kết nối lại) → vẫn chặn theo chính sách cũ.
- Không bao giờ tắt tiến trình hệ thống / shell / chính Agent (danh sách bảo vệ `docs/04` Mục 13), không đụng tiến trình của phiên Windows khác; whitelist rỗng sau khi lọc = `OFF`.

---

## 2. BẮT TAY ĐĂNG KÝ AGENT (HANDSHAKE TOKEN)
- Gói đầu tiên bắt buộc là `HANDSHAKE_REQ` (`0x0004`) trong vòng 5 giây **tính tổng** (không phải 5s cho mỗi lần `read`; client gửi nhỏ giọt từng byte cũng bị đóng đúng hạn), nếu không Server đóng socket. Gói này đến khi chưa xác thực nên chỉ nhận tối đa 64 KB (không cho cấp phát 8 MB).
- Payload: xem `docs/01` Mục 3.
- Server so sánh `secretToken` với `AGENT_HANDSHAKE_SECRET` bằng `MessageDigest.isEqual` (thời gian hằng định). Sai → `HANDSHAKE_RESP {accepted:false, reason:"INVALID_TOKEN"}` → đóng socket, ghi log WARN kèm IP.
- Mọi opcode khác nhận được trước khi Handshake thành công → đóng socket.
- Token lưu ở `.env` (Server) và `appsettings.json` (Agent) – phải trùng nhau.
- *(NICE TO HAVE v1.1: HMAC challenge–response thay cho token tĩnh.)*

### 2.1 Tự tìm Server bằng UDP (v1.3) – chống Server giả mạo
- Agent cấu hình `"ServerHost": "auto"` gửi `LM_DISCOVER` (kèm `nonce` ngẫu nhiên 16 byte) qua UDP broadcast cổng 8889; Server trả `proof = HMAC-SHA256(secret, nonce + "|" + tcpPort)` (`docs/01` Mục 8).
- Agent **chỉ tin** phản hồi có `proof` đúng (so sánh hằng thời gian). Một máy lạ trong LAN trả lời giả không có secret nên không tạo được `proof` → bị bỏ qua → Agent **không bao giờ gửi `secretToken` (trong `HANDSHAKE_REQ`) cho Server mạo danh**. Nếu không có `proof`, kẻ tấn công chỉ cần trả lời discovery nhanh hơn Server thật là thu được token.
- Secret không đi trên mạng ở bước discovery; `nonce` mới mỗi vòng → không phát lại phản hồi cũ; `tcpPort` nằm trong thông điệp được ký.
- Server bỏ qua im lặng datagram sai (> 512 B, JSON sai, sai `type`/`v`/`nonce`) và giới hạn 20 phản hồi/giây/IP (bộ đếm chặn trần 4096 IP / giây) → không thành công cụ khuếch đại UDP, không bị làm phình bộ nhớ bằng IP nguồn giả.
- Discovery là tùy chọn: khác subnet/VLAN (broadcast không qua router) hoặc muốn cố định → đặt `ServerHost` cụ thể / `--server`.

---

## 3. ZERO-KNOWLEDGE EXAM PAYLOAD
- Gói `START_EXAM` (`0x0020`) chỉ chứa `id`, `question`, `options` của từng câu (dựng bằng whitelist – `docs/05` Mục 5).
- Chấm điểm 100% trên Server theo `examId` + `questionId`.
- `EXAM_RESULT` chỉ trả tổng điểm, không trả đáp án từng câu.
- Unit test bắt buộc: serialize payload START_EXAM → chuỗi không chứa `correctAnswer`.

---

## 4. BẢO MẬT REST / WEBSOCKET
- Mật khẩu: BCrypt cost 10. Độ dài 8–72 ký tự **và ≤ 72 byte UTF-8** (`PasswordPolicy`, dùng cho tạo/sửa tài khoản và đổi mật khẩu): BCrypt chỉ băm 72 byte đầu – mật khẩu tiếng Việt có dấu dài hơn sẽ bị cắt im lặng (mọi chuỗi chung 72 byte đầu đều đăng nhập được), nên Server từ chối thay vì cắt. JWT HS256, hết hạn theo `JWT_EXPIRATION_HOURS`. Mỗi request REST đọc lại **vai trò hiện tại** của tài khoản từ DB (không tin claim `role` trong token): tài khoản bị hạ quyền hoặc bị xóa mất quyền ngay, không phải đợi token hết hạn.
- **Chống dò mật khẩu (`LoginAttemptLimiter`, thuật toán *Sliding Window Log*):**
  - Mỗi cặp (username không phân biệt hoa/thường, IP) giữ hàng đợi các mốc thời gian **lần thử** đăng nhập.
  - Kiểm tra và ghi mốc của lần thử hiện tại trong **một bước nguyên tử** (`ConcurrentHashMap.compute`): loại các mốc cũ hơn 5 phút; còn ≥ 5 mốc → trả `429 TOO_MANY_ATTEMPTS` (kèm số giây phải chờ) cho tới khi mốc cũ nhất trượt ra khỏi cửa sổ. Nhờ vậy gửi 20 request sai song song cũng chỉ 5 lần được thử. Đăng nhập đúng → xóa lịch sử.
  - Tên đăng nhập luôn lưu chữ thường → đăng nhập không phân biệt hoa/thường.
  - Một job mỗi phút xóa các cặp không còn mốc nào (tên đăng nhập ngẫu nhiên không làm bộ nhớ tăng mãi).
  - Khác *Fixed Window*, cửa sổ trượt không cho dồn 2 × 5 lần thử quanh ranh giới hai cửa sổ.
  - Bộ nhớ: tối đa 5 mốc cho mỗi cặp.
- Phân quyền theo bảng `docs/03` Mục 0. REBOOT/SHUTDOWN/KILL chỉ `ROLE_ADMIN`. v1.5: thêm **phân quyền theo phòng** (Mục 6).
- WebSocket xác thực JWT tại frame STOMP `CONNECT` (và frame `STOMP` – dạng kết nối tương đương của STOMP 1.2).
- Mọi lệnh điều khiển ghi `audit_logs`.
- **Đổi mật khẩu (v1.3, `POST /auth/change-password`):** phải nhập đúng mật khẩu hiện tại; sai trả **400** (không phải 401 – tránh Admin App tự đăng xuất) và được tính vào cùng bộ đếm `username|IP` của đăng nhập → quá 5 lần / 5 phút trả 429. JWT đã cấp **vẫn hợp lệ tới khi hết hạn** (JWT stateless, không có danh sách thu hồi; muốn chặn ngay tài khoản bị lộ → ADMIN đặt lại mật khẩu và rút ngắn `JWT_EXPIRATION_HOURS`).

---

## 5. CẤU HÌNH MẠNG & TƯỜNG LỬA (NGUYÊN NHÂN LỖI DEMO PHỔ BIẾN NHẤT)
Chạy với quyền Administrator:

**Máy chủ (Central Server):**
```bat
netsh advfirewall firewall add rule name="LabMaster TCP 8888" dir=in action=allow protocol=TCP localport=8888
netsh advfirewall firewall add rule name="LabMaster HTTP 8080" dir=in action=allow protocol=TCP localport=8080
netsh advfirewall firewall add rule name="LabMaster Discovery UDP 8889" dir=in action=allow protocol=UDP localport=8889
```
(`scripts\setup_server_firewall.bat` tạo đủ 3 rule. UDP 8889 – v1.3 – để Agent `"ServerHost": "auto"` tìm được Server; thiếu rule này Agent chỉ kết nối được khi cấu hình IP tay.)

**Wake-on-LAN (v1.3):** Server **gửi ra** UDP broadcast cổng 9 và 7 (chiều ra – Windows mặc định cho phép, không cần rule). Máy trạm đang tắt nên tường lửa Windows không liên quan; cần bật Wake-on-LAN trong BIOS/UEFI + thuộc tính card mạng (*Wake on Magic Packet*), tắt *Fast Startup* nếu máy không thức dậy, và Server phải cùng LAN/VLAN với máy trạm (router thường chặn directed broadcast).
**Máy trạm (Agent):**
```bat
netsh advfirewall firewall add rule name="LabMaster Multicast 5005" dir=in action=allow protocol=UDP localport=5005
```
**Máy giáo viên (Admin App):** cho phép `AdminApp.exe` gửi UDP ra ngoài (Windows mặc định cho phép chiều ra).

Kiểm tra thêm:
- Mạng Windows đặt là **Private** (profile Public chặn nhiều traffic đến).
- Switch phòng lab có thể bật IGMP Snooping: vẫn hoạt động bình thường vì Agent gửi IGMP Join khi `JoinMulticastGroup`. Wi-Fi thường drop multicast → **demo bằng mạng dây**.
- Máy có nhiều card mạng (VirtualBox Host-Only, VPN) → phải chọn đúng IP card LAN ở Settings của Admin App.
- **Khác mạng / qua Internet (v1.4):** chỉ đi qua VPN mã hóa (ZeroTier/Tailscale), **không port forwarding** 8888/8080 ra Internet. Kiểm tra đường mạng bằng `scripts\check_connection.bat <IP Server>`. Chi tiết: `docs/09` §6, §8.

---

## 6. PHÂN QUYỀN THEO PHÒNG (v1.5)

### 6.1 Bài toán
Trước v1.5 mọi tài khoản `ROLE_TEACHER` thấy và điều khiển **mọi phòng**: REST chỉ kiểm role, STOMP SUBSCRIBE chỉ kiểm "đã đăng nhập", các topic toàn cục (`/topic/computers/status`, `/metrics`, `/alerts`, `/broadcast`) phát cho tất cả. Giáo viên phòng A xem được màn hình (thumbnails, Remote), khóa máy, xem bài thi của phòng B.

### 6.2 Quy tắc (fail-closed)
- `ROLE_ADMIN` → mọi phòng. `ROLE_TEACHER` → **chỉ** phòng có dòng trong `room_assignments` (`docs/02`). Mặc định **từ chối**: giáo viên mới / phòng mới chưa có phân công. Tài khoản không còn tồn tại → không gì cả.
- Gán phòng cho ADMIN được lưu nhưng không có tác dụng. Hạ ADMIN → TEACHER: chỉ còn các phòng đang được gán (có thể rỗng).
- **v1.14 (ADR-018) – ADMIN qua kiểm phòng nhưng không điều hành giảng dạy:** ADMIN đọc được mọi dữ liệu đào tạo (giám sát) và làm mọi việc quản trị / hỗ trợ kỹ thuật (Remote, tiến trình, nguồn, khóa máy, thông báo `SEND_MESSAGE`, dừng phát khẩn cấp), nhưng endpoint ký hiệu `TEACHING` (`docs/03` Mục 0: ca thi, buổi học, điểm danh, lớp, bài tập, chế độ tập trung, phát bài giảng, tin nhắn / giơ tay, lịch hẹn giờ giảng dạy) → 403 `FORBIDDEN` `"Quản trị viên chỉ giám sát – thao tác giảng dạy do giảng viên thực hiện"`. Kiểm này chạy **trước** kiểm phòng.
- Quyền với một **máy** = quyền với phòng **hiện tại** của máy (chuyển máy sang phòng khác → quyền đi theo). Quyền với **ca thi** = phòng của ca thi.
- Role và phân công luôn đọc mới từ DB (cache trong bộ nhớ được xóa **ngay** khi đổi phân công / role / xóa user / xóa phòng) → thu hồi có hiệu lực ngay, kể cả với phiên STOMP đang mở; không phải đợi JWT hết hạn.
- Nâng cấp từ DB cũ (`db/migrations/v1_5.sql`): để không ai mất quyền đột ngột, mọi giáo viên hiện có được gán mọi phòng hiện có (chỉ chạy khi bảng còn rỗng); admin thu hẹp sau.

### 6.3 Ba lớp chặn
| Lớp | Ở đâu | Chặn gì |
| :--- | :--- | :--- |
| REST | Mọi endpoint `ROOM` (`docs/03` Mục 0) | Không tồn tại → 404; không được phân công → `403 ROOM_FORBIDDEN`. Lệnh nhiều máy (`POST /computers/commands`, kể cả `WAKE_ON_LAN`): **một** máy không được phép → 403 cả yêu cầu, **không** gửi lệnh / không lưu ý định khóa cho máy nào (không thực hiện một phần). Danh sách (`/rooms`, `/exams`, `/alerts`) được lọc |
| STOMP SUBSCRIBE | `StompAuthInterceptor` | Danh sách trắng destination, so khớp chính xác (chặn wildcard `/topic/**` của SimpleBroker); topic theo phòng / máy / ca thi phải được phân công. SEND chỉ tới `/app/remote/{id}/input` (không giả mạo được sự kiện hay header phòng) |
| STOMP chiều ra | `RoomOutboundInterceptor` | Mọi frame `MESSAGE` mang header `lm-room-id` do Server gắn (một publisher duy nhất); giáo viên chỉ nhận frame của phòng được phân công; frame thiếu header chỉ ADMIN nhận. Đây là lớp bảo đảm **thu hồi ngay** với subscription đã tạo trước |

Input Remote (`/app/remote/{id}/input`) chỉ tới Agent khi user được phân công phòng của máy **và** chính phiên STOMP đó (cùng `clientId`, cùng user) đã mở Remote qua REST.

### 6.4 Thu hồi chủ động
Đổi phân công / role, xóa user, xóa phòng, chuyển máy → Server **chủ động dừng** (cùng đường dọn dẹp như khi Admin ngắt WebSocket):
- phiên Remote của user với máy không còn được phép (`STOP_REMOTE` nếu không còn ai xem);
- lượt xem lưới thumbnails ở phòng không còn được phép (`STOP_THUMBNAILS` nếu phòng hết người xem);
- buổi phát bài giảng do user đó sở hữu ở phòng không còn được phép (`BROADCAST_STOP`, `/topic/broadcast active=false`).

### 6.5 Minh bạch việc xem màn hình
- Audit: `REMOTE_START` / `REMOTE_STOP` (mỗi người xem, `target_computer_id` = máy), `THUMBNAILS_START` / `THUMBNAILS_STOP` (`roomId=…`, mỗi lần user bắt đầu/thôi xem lưới – không ghi theo frame), `ASSIGN_ROOMS`, `ROOM_ACCESS_DENIED` (tối đa 1 dòng / user / phút để không spam DB).
- Agent hiện chỉ báo "Giáo viên đang xem và điều khiển màn hình" khi có Remote (`docs/04`).
- v1.6 Server: máy nguồn của buổi chiếu màn hình sinh viên được ghi trong audit `BROADCAST_START` (`source=<tên máy>`); Server đảm bảo **mọi** `START_REMOTE` gửi tới máy nguồn trong lúc chiếu đều mang `{"showcase":true}` (kể cả khi giáo viên mở Remote sau khi bắt đầu chiếu, hoặc máy kết nối lại) để nhãn không bị trả về câu thường giữa chừng. Máy nguồn luôn bị loại khỏi danh sách nhận bài giảng nên không bị khóa thao tác.
- v1.6: mọi endpoint mới (sơ đồ phòng, buổi học/báo cáo, chế độ tập trung, hẹn giờ) và topic mới (`/topic/rooms/{id}/layout|session|app-policy`, `/topic/app-blocks`, `/topic/schedules`) theo đúng 3 lớp của Mục 6.3. Lịch hẹn giờ chạy nhân danh người tạo và **kiểm lại quyền tại lúc chạy** (người tạo bị xóa / mất phân công phòng / lịch `SHUTDOWN` mà không còn là ADMIN → không chạy) – lịch không trở thành "cửa sau" giữ quyền cũ.
- **Chiếu màn hình sinh viên cho cả lớp (v1.6):** máy nguồn nhận `START_REMOTE {"showcase":true}` → nhãn, tooltip và balloon đổi thành **"Màn hình của bạn đang được chiếu cho cả lớp"** (thêm 1 balloon khi phiên đang chạy chuyển sang showcase), để sinh viên luôn biết màn hình của mình đang được cả lớp nhìn thấy. Dừng chiếu mà giáo viên vẫn còn xem Remote → `{"showcase":false}` → về câu thường; payload rỗng/hỏng = câu thường. Nhãn vẫn bị loại khỏi ảnh chụp (`WDA_EXCLUDEFROMCAPTURE`) nên không lọt vào hình chiếu cho cả lớp.

**Mã client gắn với người dùng:** `X-Client-Id` (REST) và header `clientId` (STOMP CONNECT) do Admin App tự sinh nên không được tin. Server luôn đổi thành `u<userId>:<clientId>` (`StompAuthInterceptor.scopedClientId`) trước khi dùng làm khóa cho phiên Remote, lưới màn hình và chủ buổi phát. Vì vậy một tài khoản gửi trùng `X-Client-Id` của người khác (kể cả cùng phòng) cũng không dừng hay chiếm được các phiên đó.

### 6.6 Giới hạn đã biết
- STOMP SUBSCRIBE bị từ chối → Spring gửi `ERROR` rồi **đóng cả kết nối** WebSocket (hành vi của `StompSubProtocolHandler`); Admin App chỉ đăng ký topic của phòng trong `/auth/me` nên bình thường không gặp.
- `GET /alert-rules` (ngưỡng chung) và `GET /commands/history` (giáo viên chỉ thấy lệnh của chính mình) không lọc theo phòng.
- `409` của `broadcast/start` khi giáo viên khác đang phát vẫn nêu tên người phát và `roomId` (thông tin tối thiểu để biết vì sao không phát được).
