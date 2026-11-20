# SPECIFICATION: TESTING & VERIFICATION STRATEGY – v1.1

> **Tài liệu nghiệm thu dành cho Vũ (Tester) và hồ sơ Báo cáo Đồ án.**

---

## 0. MÔI TRƯỜNG KIỂM THỬ
- **Máy 1 (Tiến):** Server + PostgreSQL (Docker) + Admin App.
- **Máy 2 (Vũ):** Agent Windows thật + **màn hình thứ 2 / máy chiếu** (TC10). Máy ảo VMware/VirtualBox chạy Agent (TC07, TC09) đặt **trên Máy 2**, mạng **Bridged** (không đặt trên Máy 1 vì máy phát tắt multicast loopback).
- **Mock Agent:** `tools/mock-agent/mock_agent.py --count 50` cho kiểm thử tải.
- Hai máy **cùng mạng dây**, profile mạng Private, đã mở firewall theo `docs/07` Mục 5.
- Wireshark filter: `tcp.port == 8888` và `udp.port == 5005`.

---

## 1. KIỂM THỬ TỰ ĐỘNG (CHẠY TRƯỚC MỖI LẦN NGHIỆM THU)

| Phía | Lệnh | Nội dung bắt buộc |
| :--- | :--- | :--- |
| Java | `./mvnw test` | Test Vectors 1–7 (`docs/01` Mục 5); chấm điểm (đúng/sai/bỏ trống/`questionId` lạ/**`questionId` trùng → chỉ tính câu đầu, điểm ≤ 10**); `end()` gọi 2 lần chỉ xử lý 1 lần và bài nộp trong lúc `ENDING` vẫn được nhận; session cũ cùng MAC đóng sau không xóa session mới; payload START_EXAM không chứa `correctAnswer`; kiểm tra hợp lệ đề thi; (v1.5) phân quyền theo phòng: cache + xóa cache ngay, phân tích destination STOMP, bộ lọc chiều ra, chỉ 1 publisher STOMP, kịch bản 2 giáo viên / 2 phòng (TC22) |
| C# | `dotnet test` | Test Vectors 1–7 cho `TcpPacket`; ánh xạ `KeyboardEvent.code` → VK; ráp frame UDP (đủ mảnh, thiếu mảnh, frame mới đè frame cũ) |
| Admin | `npm run test` (Vitest) | Chia chunk UDP: frame 1 byte → 1 chunk, 1200 byte → 1 chunk, 1201 byte → 2 chunk, 100KB (102 400 byte) → 86 chunk; frame 0 byte → hàm `sendFrame` ném lỗi, vòng phát bắt lỗi và bỏ frame đó (không gửi frame rỗng). Kiểm tra hợp lệ file đề JSON |

---

## 2. TIÊU CHUẨN NGHIỆM THU (DEFINITION OF DONE)

> **Nghiệm thu theo giai đoạn:** một số TC cần tính năng của sprint sau, nên được chạy **2 lần**:
> | TC | Lần 1 – một phần (sprint) | Lần 2 – đầy đủ (sprint) |
> | :---: | :--- | :--- |
> | TC01 | Sprint 1: log Server + bảng `computers` = `ONLINE` (chưa có Dashboard) | Sprint 2: thẻ máy trên Dashboard |
> | TC03 | Sprint 1: (a) tắt/bật Server, kiểm tra bằng log + DB | Sprint 2: (a) + (b) quan sát trên Dashboard |
> | TC12 | Sprint 2: khóa/mở, reboot (đăng nhập lại rồi **chạy Agent thủ công** – tự khởi động có ở Task 6.1), audit | Sprint 5: thêm bước "máy `IN_EXAM` được bỏ qua" |
> | TC04 | Sprint 1: Agent chạy `--test-lock`, chỉ kiểm tra màn hình khóa tự đóng | Sprint 5: khóa từ Dashboard + bàn phím (hook) hoạt động lại + lặp lại với Kiosk |
> Chỉ đánh PASS chính thức trong bảng nghiệm thu `PROGRESS.md` sau **lần 2**.

| Mã | Tính năng | Các bước & tiêu chuẩn ĐẠT |
| :---: | :--- | :--- |
| **TC01** | Socket Handshake | Bật Server, mở Agent → log Server `Agent connected: LAB01-PC01 [00:1A:..] from 192.168.1.101`; Dashboard hiện thẻ máy `ONLINE` trong ≤ 3s. Đổi token sai trong `appsettings.json` → Server từ chối, thẻ máy không xuất hiện. |
| **TC02** | Heartbeat | Wireshark: `4C 4D 00 01 00 00 00 00` mỗi 3s (±0,5s) từ Agent và `4C 4D 00 02 00 00 00 00` từ Server ngay sau đó. |
| **TC03** | Tự kết nối lại | (a) Tắt Server 20s rồi bật lại → Agent ONLINE lại trong ≤ 6s kể từ khi Server sẵn sàng. (b) Rút dây mạng máy Agent 20s → Dashboard báo OFFLINE trong ≤ 13s (10s ngưỡng + chu kỳ quét 2s + độ trễ đẩy); cắm lại → ONLINE trong ≤ 15s, không phải khởi động lại Agent. |
| **TC04** | Fail-Safe 15s | Khóa máy Agent từ Dashboard → tắt đột ngột Server (kill tiến trình Java), Wireshark đang bắt `tcp.port == 8888` → màn hình Agent tự mở khóa **15–16s sau gói cuối cùng Server gửi** (thời điểm lấy từ Wireshark; tính từ lúc tắt Server sẽ là 12–17s, xem `docs/07` Mục 1); bàn phím (Alt+Tab, Win) hoạt động lại; log có `FAIL-SAFE ACTIVATED`. Bật lại Server → máy **tự khóa lại** (ý định khóa lưu trong DB). Lặp lại với Kiosk Mode đang thi. |
| **TC05** | Giám sát CPU/RAM | Chạy video 4K trên Agent → thanh CPU trên Dashboard tăng, chuyển đỏ khi > 85%; số liệu CPU/RAM/Disk lệch ≤ 10 điểm % và trễ ≤ 3s so với Task Manager. |
| **TC06** | Remote Desktop 1-1 | Thấy màn hình Agent trên canvas ≥ 10 fps. Mở đồng hồ bấm giờ (ms) trên Agent, quay video cả 2 màn hình → độ trễ hình **< 300ms** (trung bình 10 lần đo). Click vào ô tìm kiếm Notepad và gõ "Hello VKU 2026" → hiển thị đúng ký tự. Cuộn chuột xuống trên canvas → trang trên Agent cuộn **xuống** (đúng chiều). |
| **TC07** | UDP Broadcast | Bấm "Phát bài giảng" → cửa sổ bài giảng tự bật trên Agent; độ trễ **< 250ms** (đo như TC06). Wireshark tại máy giáo viên: băng thông phát **≤ 5 Mbps** và **không đổi** khi số Agent nhận là 1 và 2 (máy ảo nhận Multicast phải dùng mạng **Bridged**, không dùng NAT). **Thu nhỏ Admin App** khi đang phát → Agent vẫn nhận ~10 fps. Đang phát, khởi động lại Server → Agent vẫn hiện bài giảng sau khi kết nối lại. Bấm "Dừng" → cửa sổ đóng. **Khóa vào màn hình bài giảng:** cửa sổ bài giảng bật **ngay** khi bấm Phát (trước frame đầu: "Đang chờ hình bài giảng từ giáo viên…") và phủ **mọi** màn hình (màn hình phụ: "Đang phát bài giảng – màn hình chính"); đang phát, trên máy sinh viên bấm `Alt+Tab`, `Win`, `Ctrl+Esc`, `Alt+F4`, `Ctrl+Shift+Esc` → **không** thoát được màn hình bài giảng; `Ctrl+Alt+Del` → chọn Task Manager → báo **Task Manager đã bị vô hiệu** (bấm Cancel quay lại bài giảng); thu nhỏ/đóng Admin 5–30s → thẻ chờ đè lên frame cuối, máy vẫn khóa; bấm "Dừng" → về desktop, `Ctrl+Shift+Esc` mở được Task Manager; đang phát thì **tắt Server** → máy mở khóa sau **15–16s** tính từ gói cuối (log `FAIL-SAFE ACTIVATED`, Task Manager mở lại được), bật lại Server → máy lại bị giữ trong bài giảng. |
| **TC08** | Chặn phím Kiosk | Trong chế độ thi: bấm liên tục `Alt+Tab`, `Win`, `Ctrl+Esc`, `Alt+F4`, `Alt+Esc` → không thoát được form thi. (`Ctrl+Alt+Del` là giới hạn đã biết – bấm `Ctrl+Alt+Del` → chọn Task Manager → Dashboard nhận `FOCUS_LOST`.) |
| **TC09** | Phát hiện máy ảo | Mở Agent trong VMware/VirtualBox, bắt đầu ca thi → Agent hiện "Không được làm bài trên máy ảo", **không hiện đề**; Dashboard bật popup + âm thanh `VM_DETECTED` (1 lần, không lặp lại khi Agent kết nối lại). Máy thật không bị báo nhầm. |
| **TC10** | Phát hiện 2 màn hình | Đang thi, cắm thêm màn hình/máy chiếu → form thi bị che bởi cảnh báo đỏ, Dashboard bật popup đỏ + âm thanh `MULTI_MONITOR` trong ≤ 3s. Rút ra → form thi trở lại, đáp án còn nguyên. |
| **TC11** | Đăng nhập & phân quyền | Đăng nhập `teacher`/`Password@123` thành công. Sai mật khẩu → báo lỗi. Tài khoản `teacher` không thấy nút Kill/Reboot/Shutdown; gọi thẳng API Kill bằng Postman → **403**. |
| **TC12** | Khóa / Mở khóa máy | Chọn 2 máy → Khóa → cả 2 hiện màn hình khóa trong ≤ 2s, thẻ đổi `LOCKED`; Mở khóa → trở lại bình thường. Có bản ghi trong `audit_logs`. (ADMIN) Chọn 1 máy → Khởi động lại (có hộp xác nhận) → máy reboot, đăng nhập lại thì Agent tự `ONLINE`; máy đang `IN_EXAM` được bỏ qua. |
| **TC13** | Task Manager từ xa | Mở danh sách tiến trình máy Agent ≤ 5s; Kill `notepad.exe` (ADMIN) → Notepad đóng. Kill `explorer.exe` → báo `PROTECTED_PROCESS`. |
| **TC14** | Zero-Knowledge | Bắt gói `0x0020` bằng Wireshark → payload **không** chứa `correctAnswer` hoặc bất kỳ đáp án nào. |
| **TC15** | Làm bài & chấm điểm | Đề 5 câu, trả lời đúng 4 → nộp → Kiosk hiện điểm 8.00 rồi đóng; bảng điểm Admin cập nhật realtime; DB `exam_submissions.score = 8.00`. Hết giờ không bấm nộp → tự nộp (`autoSubmitted = true`). Ca thi khác: bấm **Kết thúc sớm** → mọi máy chưa nộp tự nộp trong 10s và đều được chấm (không bị `EXAM_NOT_ACTIVE`). Ca thi đã khóa máy trước khi thi → nộp xong máy **tự khóa lại**. Trang kết quả → Xuất CSV mở bằng Excel đúng tiếng Việt. |
| **TC16** | Phục hồi giữa ca thi | Đang thi, chọn 2 đáp án → tắt Server 20s (Fail-safe mở khóa) → bật lại Server → Kiosk tự mở lại với 2 đáp án cũ và đồng hồ đúng thời gian còn lại. Để hết giờ → ca thi **vẫn tự kết thúc** đúng hạn (hẹn giờ được đặt lại khi Server khởi động). Thêm: rút dây mạng 1 máy đang thi 15s (Server vẫn sống) → kết quả ca thi có vi phạm `AGENT_DISCONNECTED` của máy đó. |
| **TC17** | Chịu tải 50 máy | Chạy `mock_agent.py --count 50` trong 10 phút → Dashboard hiển thị đủ 50 máy, UI không giật; Server không lỗi; RAM Server ổn định. Tắt Agent thật/máy ảo, đặt tạm `TCP_MAX_CLIENTS=10` và chạy 12 mock → 2 mock nhận `SERVER_FULL` ngay (không treo). |

### 2.1 Nghiệm thu khác mạng (v1.4 – NICE TO HAVE, Task 7.3)
Chạy **sau** TC01–TC17, trên 2 máy ở **2 mạng Internet khác nhau** cùng tham gia một mạng ZeroTier. Môi trường, các bước và tiêu chuẩn chi tiết: `docs/09` §5 và §10.

| Mã | Tính năng | Tóm tắt tiêu chuẩn ĐẠT |
| :---: | :--- | :--- |
| **TC18** | Kết nối khác mạng | `check_connection.bat` OK 8888/8080. Agent tự tìm Server qua ZeroTier (hoặc `--server`), ONLINE ≤ 3 s, số liệu lệch ≤ 10 điểm % so với Task Manager |
| **TC19** | Lệnh khác mạng | Khóa/Mở, tin nhắn, lưới màn hình, Task Manager từ xa hoạt động; có trong Lịch sử lệnh |
| **TC20** | Hiệu năng qua Internet | Ghi fps / độ trễ Remote và phát bài giảng, băng thông, DIRECT/RELAY. Chỉ đo, không chấm theo ngưỡng LAN |
| **TC21** | Fail-safe khi Internet rớt | Ngắt mạng máy Agent đang bị khóa → mở khóa 15–16 s; có mạng lại → tự kết nối và tự khóa lại |

### 2.2 Phân quyền theo phòng (v1.5 – `docs/07` Mục 6)

| Mã | Tính năng | Các bước & tiêu chuẩn ĐẠT |
| :---: | :--- | :--- |
| **TC22** | Phân quyền theo phòng | Chuẩn bị: 2 phòng P1, P2 (mỗi phòng ≥ 1 máy, có thể dùng `mock_agent.py`), giáo viên GV-A phụ trách P1, GV-B phụ trách P2 (Quản trị → Tài khoản → "Phân công phòng"). **(a) REST:** GV-B gọi bằng Postman mọi endpoint của P1 (`/rooms/{P1}/computers`, `/thumbnails[/start|/stop]`, `/broadcast/start`, `/computers/{máy P1}` + `/metrics` + `/processes` + `/remote/start|stop`, `/exams/{ca P1}` + `/start` + `/end` + `/results`, `/alerts?computerId=`, `/alerts/{id}/ack`, `POST /exams` với `roomId` = P1) → **403** `error = "ROOM_FORBIDDEN"`, `message = "Bạn không được phân công phòng máy này"`; máy/phòng không tồn tại vẫn 404. `GET /rooms`, `/exams`, `/alerts` của GV-B không có dữ liệu P1; `/auth/me` trả `roomIds = [P2]`, `allRooms = false`. **(b) Lệnh trộn:** GV-B khóa `[máy P2, máy P1]` → 403, **không** máy nào bị khóa (cả máy P2), `audit_logs` không có dòng `LOCK_SCREEN` nào. **(c) STOMP:** GV-B SUBSCRIBE `/topic/rooms/{P1}/thumbnails`, `/topic/remote/{máy P1}`, `/topic/**` → frame `ERROR` `FORBIDDEN`. Trên `/topic/computers/status|metrics|alerts`, GV-B **không** nhận frame nào của máy P1 trong khi GV-A nhận đủ; ADMIN nhận tất cả. **(d) Thu hồi:** GV-A đang mở Remote + lưới P1 → admin gỡ P1 khỏi GV-A → Remote đóng (Agent nhận `STOP_REMOTE`, ẩn chỉ báo), lưới dừng, không còn frame P1 nào tới GV-A ngay lập tức (không cần đăng nhập lại); Admin App hiện thông báo và chuyển sang trạng thái "chưa được phân công". **(e) Audit:** có `ASSIGN_ROOMS`, `REMOTE_START/STOP`, `THUMBNAILS_START/STOP`, và đúng 1 dòng `ROOM_ACCESS_DENIED` / phút cho GV-B dù bị từ chối nhiều lần. Tự động hóa: `RoomScopedAuthorizationTest` (STOMP client thật) + `RoomAccessServiceTest`, `StompRoomGuardTest`, `SingleStompPublisherTest` |
| **TC23** *(v1.6)* | Chiếu màn hình sinh viên cho cả lớp | Mở Điều khiển PC05 → "Trình chiếu màn hình máy này". Mọi máy khác trong phòng hiện màn hình PC05 và bị khóa; PC05 **không** bị khóa, hiện nhãn "Màn hình của bạn đang được chiếu cho cả lớp". Trễ ≤ 1 s trong LAN, ≤ 5 Mbps. Dừng chiếu → các máy về màn hình của mình. Rút mạng PC05 → máy nhận giữ frame cuối + "Đang chờ hình…" |
| **TC24** *(v1.6)* | Bản đồ phòng máy | Sắp xếp các máy theo vị trí bàn thật, lưu, tải lại → giữ nguyên; giáo viên thứ hai thấy cập nhật ngay. Lưu 2 máy cùng ô → 400. Lớp phủ CPU: chạy tải CPU ≥ 90% trên 1 máy → ô đỏ trong ≤ 4 s. Lớp phủ Cảnh báo: máy vừa bị chặn ứng dụng → vàng |
| **TC25** *(v1.6)* | Hẹn giờ tự động | (a) Lịch "Khóa máy" một lần sau 2 phút → đúng giờ ±20 s, `last_result` "Đã gửi N máy". (b) Tắt Server qua giờ hẹn 10 phút, bật lại → "Bỏ lỡ", không lệnh nào được gửi. (c) Giáo viên tạo lịch Tắt máy → 403. (d) Lịch Bật máy (Wake-on-LAN) chỉ gửi cho máy offline. (e) Gỡ phân công phòng của người tạo → lịch không chạy, ghi lý do |
| **TC26** *(v1.6)* | Điểm danh & báo cáo | Bắt đầu buổi với 5 máy online; 20 phút sau bật thêm 1 máy; 1 máy không bật; 1 máy rút mạng 3 phút. Kết thúc buổi → báo cáo 5 Có mặt, 1 Trễ, 1 Vắng, đúng tài khoản Windows, thời gian online của máy rút mạng ít hơn ~3 phút. Xuất `.xlsx` (6 sheet, mở bằng Excel không lỗi font) và PDF A4. Bắt đầu buổi thứ hai trong cùng phòng → 409 |
| **TC27** *(v1.6)* | Kiểm soát ứng dụng | (a) BLACKLIST `notepad.exe` → mở Notepad bị tắt ≤ 3 s, sinh viên thấy thông báo, Dashboard hiện sự kiện. (b) WHITELIST `code.exe, chrome.exe` → Notepad bị tắt, Explorer/Taskbar/LabAgent còn nguyên. (c) BLACKLIST có `explorer.exe` → Explorer không bị tắt. (d) Rút mạng máy sinh viên > 15 s → Notepad mở được; cắm lại → bị tắt lại. (e) Khởi động lại Agent giữa buổi → nhận lại chính sách sau handshake |

---

## 3. BENCHMARK CHO BÁO CÁO

### Benchmark 1: Băng thông Screen Broadcast (Multicast vs Unicast)
- **Mục đích:** Chương 3 Báo cáo + Slide tiếng Anh.
- **Cách đo:** Wireshark tại máy giáo viên, *Statistics → I/O Graph*, đo trung bình 30 giây, cùng nội dung màn hình (ví dụ cuộn trang code).
- **Unicast:** không cài đặt – **tính** bằng *B* × số máy nhận (*B* = băng thông Multicast đo được).
- **Multicast:** đo thực với 1 và 2 máy nhận → băng thông ≈ *B*, **không đổi**. Các hàng 5/20/50 máy ghi rõ "ngoại suy" (Multicast gửi 1 bản bất kể số máy nhận).
- Ghi kết quả thực đo vào bảng:

| Số máy nhận | Unicast (Mbps) | Multicast (Mbps) |
| :---: | :---: | :---: |
| 1 | | |
| 5 | | |
| 20 | | |
| 50 | | |

- **Kết luận:** tải mạng tại máy phát với Multicast là O(1) theo số máy nhận, so với O(N) của Unicast.

### Benchmark 2: Tài nguyên Agent
Đo CPU/RAM Agent theo 3 trạng thái trong `docs/04` Mục 12 (PerfMon, trung bình 60 giây).
