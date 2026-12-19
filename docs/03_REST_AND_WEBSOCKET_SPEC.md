# SPECIFICATION: REST API & WEBSOCKET ENDPOINTS (v1.1)

> **Áp dụng cho:** Giao tiếp giữa `admin-app/` (Electron React) và `server/` (Spring Boot) trên Port `8080`.
> **Xác thực:** Header `Authorization: Bearer <JWT_TOKEN>` cho mọi API trừ `POST /api/v1/auth/login`.
> **Content-Type:** `application/json; charset=UTF-8`. Thời gian trả về dạng ISO-8601 (`2026-11-20T09:30:00`).

---

## 0. QUY ƯỚC CHUNG

### Phân quyền
| Ký hiệu | Ý nghĩa |
| :--- | :--- |
| `ANY` | `ROLE_ADMIN` hoặc `ROLE_TEACHER` |
| `ADMIN` | Chỉ `ROLE_ADMIN` |
| `ROOM` (v1.5) | `ANY` **và** được phân công phòng của tài nguyên (phòng / phòng **hiện tại** của máy / phòng của ca thi). `ROLE_ADMIN` luôn qua kiểm phòng (nhưng xem `TEACHING`). Quy tắc chi tiết: `docs/07` Mục 6 |
| `TEACHING` (v1.14) | Thao tác **điều hành giảng dạy**: chỉ `ROLE_TEACHER` (+ `ROOM` / chủ lớp như ghi ở từng mục). `ROLE_ADMIN` → **`403 FORBIDDEN`**, `message` = `"Quản trị viên chỉ giám sát – thao tác giảng dạy do giảng viên thực hiện"`. ADMIN **vẫn được đọc** (GET) mọi dữ liệu đào tạo để giám sát. ADR-018 |

**Phân quyền theo phòng (v1.5).** Giáo viên chỉ thấy và điều khiển phòng được admin phân công (bảng `room_assignments`); mặc định **từ chối**. Nguồn sự thật duy nhất ở Server là `RoomAccessService` (`docs/05` Mục 8). Thứ tự kiểm tra: tài nguyên không tồn tại → `404` như cũ; tồn tại nhưng không được phân công → **`403 ROOM_FORBIDDEN`**, `message` = `"Bạn không được phân công phòng máy này"`. Kiểm phòng chạy **trước** kiểm role hiện có (vd. kill tiến trình vẫn chỉ ADMIN).

**Tách nghiệp vụ Admin / Giảng viên (v1.14, ADR-018).** `ROLE_ADMIN` là quản trị hệ thống: tài khoản, phòng, máy, cảnh báo, lịch vận hành (bật / tắt / khóa / mở máy), nhật ký, hỗ trợ kỹ thuật (Remote, tiến trình, nguồn, khóa máy, `SEND_MESSAGE` làm thông báo toàn hệ thống), dừng phát khẩn cấp, sơ đồ phòng. `ROLE_TEACHER` điều hành giảng dạy ở phòng được phân công. Endpoint ghi có ký hiệu **`TEACHING`** gọi `RoomAccessService.requireTeaching(user)` **đầu tiên** (trước kiểm phòng và mọi tác dụng phụ) → ADMIN nhận 403 `FORBIDDEN` như trên. Mọi endpoint đọc giữ nguyên quyền cũ (ADMIN đọc được hết). Danh sách endpoint `TEACHING`:
- Mục 3.1 `broadcast/start` (`broadcast/stop`, kể cả `?force=true`, ADMIN **vẫn gọi được** – dừng khẩn cấp).
- Mục 4.1 / 4.4 / 4.5: tạo, bắt đầu, kết thúc ca thi.
- Mục 10.2 `PUT app-policy`, Mục 18.6 `PUT app-policy/exceptions`.
- Mục 11: `POST /rooms/{roomId}/sessions`, `POST /sessions/{id}/end`; Mục 11.2 `PUT /sessions/{id}/attendance`.
- Mục 12: tạo / sửa / bật-tắt / chạy ngay lịch có hành động giảng dạy (`START_EXAM`, `END_EXAM`, `START_SESSION`, `END_SESSION`, `FOCUS_ON`, `FOCUS_OFF`). ADMIN vẫn **xem** và **xóa** được (dọn dẹp).
- Mục 14: mọi `POST`/`PUT`/`DELETE` của lớp, danh sách lớp, mã kích hoạt, mã phòng, cho vào / từ chối người vào buổi.
- Mục 15.1 / 15.4: tạo, phát, gia hạn, thu, kết thúc, xóa bài tập (tải file Mục 15.5 ADMIN vẫn được).
- Mục 16.2 / 16.3 / 16.4: đánh dấu đã đọc, trả lời 1 máy, hạ tay, hạ hết.
- Mục 18.2 `PUT /sessions/{sessionId}/roster-attendance`.
- Mục 19.4 / 19.5 / 19.6 (v1.15): xem xét vi phạm, kết luận gian lận, yêu cầu chụp màn hình bằng chứng (ADMIN vẫn **xem** tổng hợp, chi tiết và ảnh – Mục 19.1–19.3).
- Mục 21 (v1.17 – ngân hàng câu hỏi, **không gắn phòng**): 21.3 / 21.4 / 21.5 / 21.6 / 21.7 / 21.9 (soạn, sửa, xóa, thao tác hàng loạt, nhập, kiểm ma trận); 21.8 `POST /exams/from-bank` (ROOM + TEACHING). ADMIN vẫn **đọc** mọi câu (21.1, 21.2) và xem mã đề / xem trước đề (21.10, 21.11).
- Mục 20.2 / 20.3 / 20.6 / 20.7 / 20.8 / 20.11 (v1.16): cấu hình chấm, chạy lời giải mẫu, chấm lại, sửa điểm tay, phân tích độ giống, xem xét cặp bài (ADMIN vẫn **xem** cấu hình, điểm, kết quả độ giống và màn so sánh – Mục 20.1, 20.4, 20.5, 20.9, 20.10).

Không thuộc `TEACHING` (ADMIN vẫn gọi): `POST /computers/commands` với mọi `command` (Mục 2.3 – không có lệnh nào chỉ dành cho giảng dạy), Remote / lưới màn hình / tiến trình, `PUT /rooms/{roomId}/layout` (hạ tầng), lịch `WAKE_ON_LAN` / `SHUTDOWN` / `LOCK_SCREEN` / `UNLOCK_SCREEN`, STOMP `/app/remote/**` (hỗ trợ kỹ thuật).

### Định dạng lỗi (mọi endpoint)
```json
{ "timestamp": "2026-11-20T09:30:00", "status": 409, "error": "COMPUTER_OFFLINE", "message": "Máy LAB01-PC05 đang offline", "path": "/api/v1/computers/5/processes" }
```

| HTTP | `error` | Khi nào |
| :---: | :--- | :--- |
| 400 | `VALIDATION_ERROR` | Body sai định dạng / đề thi không hợp lệ / thiếu header `X-Client-Id` ở `remote/*`, `broadcast/*` |
| 401 | `UNAUTHORIZED` | Thiếu / sai / hết hạn token, sai mật khẩu |
| 403 | `FORBIDDEN` | Không đủ quyền (role); v1.14: ADMIN gọi endpoint `TEACHING` |
| 403 | `ROOM_FORBIDDEN` | (v1.5) Không được phân công phòng của tài nguyên. Admin App: toast, tải lại `/rooms` + `/auth/me`, đóng Remote / dừng lưới của phòng đó |
| 404 | `NOT_FOUND` | Không tìm thấy tài nguyên |
| 409 | `COMPUTER_OFFLINE`, `EXAM_ALREADY_ACTIVE`, `INVALID_STATE` | Xung đột trạng thái |
| 429 | `TOO_MANY_ATTEMPTS` | Đăng nhập (hoặc nhập sai mật khẩu hiện tại khi đổi mật khẩu) sai ≥ 5 lần trong 5 phút (theo cặp username + IP – `docs/07` Mục 4) |
| 504 | `AGENT_TIMEOUT` | Agent không phản hồi trong 5 giây |

### CORS
`allowedOriginPatterns("*")`, `allowedHeaders("*")` (cần cho `Authorization`, `X-Client-Id` – mặc định Spring không cho header tùy chỉnh qua preflight), `allowedMethods(GET, POST, PUT, DELETE, OPTIONS)` cho cả REST và WebSocket (Electron production chạy từ `file://`, dev chạy `http://localhost:5173`). An toàn vì mọi API đều yêu cầu JWT.

---

## 1. XÁC THỰC

### 1.1 `POST /api/v1/auth/login` — Public
```json
{ "username": "teacher", "password": "Password@123" }
```
**200 OK:**
```json
{
  "accessToken": "eyJhbGciOiJIUzI1NiIsIn...",
  "tokenType": "Bearer",
  "expiresInSeconds": 86400,
  "user": { "id": 2, "username": "teacher", "fullName": "Giảng viên Thực hành", "role": "ROLE_TEACHER" }
}
```
JWT HS256, claims: `sub` = username, `uid`, `role`, `exp` (theo `JWT_EXPIRATION_HOURS`). Ghi `audit_logs` action `LOGIN`.

**FT-01 (v1.20):** thêm `"mustChangePassword": true|false` (cũng có trong 1.2). `true` khi tài khoản còn dùng mật khẩu mẫu công khai `Password@123` hoặc vừa được quản trị viên tạo / đặt lại mật khẩu (danh sách id lưu ở `system_settings` key `password_change_required`, không thêm cột vào `users`). Admin App mở hộp "Đặt mật khẩu mới" không đóng được (chỉ Đổi mật khẩu / Đăng xuất); `POST /auth/change-password` thành công → xóa cờ. Server không chặn API khác dựa trên cờ này (app điện thoại và công cụ thử nghiệm vẫn đăng nhập được).

### 1.2 `GET /api/v1/auth/me` — ANY
Trả về object `user` như trên (dùng để kiểm tra token còn hạn khi mở app), **v1.5** thêm:
```json
{ "id": 2, "username": "teacher", "fullName": "Giảng viên Thực hành", "role": "ROLE_TEACHER", "roomIds": [1], "allRooms": false }
```
- `roomIds`: phòng được phân công (sắp xếp tăng dần; có thể rỗng). ADMIN: **mọi** phòng hiện có, `allRooms: true`.
- Đọc mới từ DB mỗi lần (không lấy từ JWT) → Admin App gọi lại sau mỗi `403 ROOM_FORBIDDEN`.

### 1.3 `POST /api/v1/auth/change-password` — ANY (v1.3)
```json
{ "currentPassword": "Password@123", "newPassword": "MatKhauMoi@2026" }
```
**204 No Content.** Đổi mật khẩu của **chính tài khoản đang đăng nhập**.
- Thiếu trường → 400 `VALIDATION_ERROR`.
- Sai `currentPassword` → **400** `VALIDATION_ERROR`, `message` = `"Mật khẩu hiện tại không đúng"` (**không** dùng 401 để Admin App không hiểu nhầm là hết phiên và tự đăng xuất).
- `newPassword` 8–72 ký tự, **tối đa 72 byte UTF-8** (BCrypt chỉ dùng 72 byte đầu; chữ có dấu tốn 2–3 byte, vd. `ậ` = 3 byte) và **khác** mật khẩu hiện tại → sai thì 400.
- Dùng chung bộ chống dò mật khẩu với đăng nhập (khóa `username|IP`, `docs/07` Mục 4): sai mật khẩu hiện tại ≥ 5 lần / 5 phút → `429 TOO_MANY_ATTEMPTS`; đúng mật khẩu hiện tại → xóa lịch sử sai.
- Ghi `audit_logs` action `CHANGE_PASSWORD`.
- **JWT đã cấp vẫn dùng được tới khi hết hạn** (JWT stateless, không có danh sách thu hồi); Admin App giữ phiên hiện tại.

---

## 2. PHÒNG MÁY & MÁY TRẠM

### 2.1 `GET /api/v1/rooms` — ANY (lọc theo phòng, v1.5)
```json
[ { "id": 1, "roomName": "Phòng Lab 302 - VKU", "ipSubnet": "192.168.1.0/24", "computerCount": 40, "onlineCount": 37,
    "teacherUsernames": ["teacher"] } ]
```
v1.5: chỉ trả các phòng được phân công (giáo viên chưa có phòng → `[]`). `teacherUsernames` (tài khoản `ROLE_TEACHER` phụ trách phòng, `[]` nếu chưa có) **chỉ trả cho ADMIN**; giáo viên không có trường này. v1.6: mỗi phòng thêm `layoutRows`, `layoutCols` (kích thước sơ đồ chỗ ngồi, Mục 9).

### 2.2 `GET /api/v1/rooms/{roomId}/computers` — ROOM
```json
[
  {
    "id": 1,
    "computerName": "LAB01-PC01",
    "ipAddress": "192.168.1.101",
    "macAddress": "00:1A:2B:3C:4D:5E",
    "status": "ONLINE",
    "specs": { "os": "Windows 11 Pro", "cpu": "i5-12400", "ramGb": 16.0, "diskGb": 512.0 },
    "lastHeartbeat": "2026-11-20T09:30:00",
    "latestMetrics": { "cpuPercent": 35.5, "ramPercent": 60.0, "diskPercent": 45.1 }
  }
]
```
`latestMetrics` lấy từ bộ nhớ Server (mẫu 2s gần nhất), `null` nếu máy offline. Mỗi phần tử còn có `roomId` và `agentVersion` (DTO đầy đủ ở 2.2a).
v1.6: thêm `seatRow`, `seatCol` (chỗ ngồi 0-based trên sơ đồ phòng, `null` = chưa xếp chỗ – Mục 9) và `windowsUser` (tài khoản Windows của lần handshake gần nhất, `null` nếu Agent cũ không gửi).

### 2.2a `GET /api/v1/computers/{id}` — ROOM (v1.3)
Chi tiết **một** máy (trang chi tiết máy của Admin App). Cùng cấu trúc với phần tử của 2.2:
```json
{ "id": 1, "roomId": 1, "computerName": "LAB01-PC01", "ipAddress": "192.168.1.101", "macAddress": "00:1A:2B:3C:4D:5E",
  "status": "ONLINE", "specs": { "os": "Windows 11 Pro", "cpu": "i5-12400", "ramGb": 16.0, "diskGb": 512.0 },
  "agentVersion": "1.3.0", "lastHeartbeat": "2026-11-20T09:30:00",
  "latestMetrics": { "cpuPercent": 35.5, "ramPercent": 60.0, "diskPercent": 45.1 } }
```
`latestMetrics` = mẫu 2s gần nhất trong bộ nhớ, `null` nếu máy offline. Máy không tồn tại → 404 `NOT_FOUND`. `id` không phải số → 400.

### 2.3 `POST /api/v1/computers/commands`
```json
{ "targetComputerIds": [1, 2, 3, 4], "command": "LOCK_SCREEN", "message": "Tập trung nghe giảng" }
```
| `command` | Opcode | Quyền |
| :--- | :--- | :--- |
| `LOCK_SCREEN` | `0x0030` | ANY |
| `UNLOCK_SCREEN` | `0x0031` | ANY |
| `REBOOT` | `0x0032` | ADMIN |
| `SHUTDOWN` | `0x0033` | ADMIN |
| `SEND_MESSAGE` | `0x0034` | ANY (v1.2) |
| `WAKE_ON_LAN` | – (UDP magic packet, không qua TCP) | ANY (v1.3) |
| `CANCEL_POWER` | `0x0035` | ADMIN (v1.7) – v1.19: hủy cả `LOGOFF`. **v1.19+:** TEACHER (phòng được giao) hủy được khi **mọi** máy đích đang chờ `LOGOFF`; máy đang chờ `REBOOT`/`SHUTDOWN` hoặc không có lệnh chờ → 403 cả yêu cầu |
| `LOGOFF` | `0x003E` | ADMIN + TEACHER (phòng được giao, v1.19+; máy đích đang chờ `REBOOT`/`SHUTDOWN` do ADMIN đặt → 403 cả yêu cầu) – đăng xuất phiên Windows, máy vẫn bật; `delaySeconds` / `message` / `pendingPower` / `POWER_SCHEDULED` như `REBOOT`, `action = "LOGOFF"` |

`message` tùy chọn (≤ 200 ký tự) cho `LOCK_SCREEN`; **bắt buộc** (1–500 ký tự, sai → 400 `VALIDATION_ERROR`) cho `SEND_MESSAGE`. `durationSeconds` (5–120, mặc định 15) chỉ dùng cho `SEND_MESSAGE`. **200 OK:**
```json
{ "success": true, "dispatched": [1, 2], "skippedOffline": [3], "skippedInExam": [4], "message": "Dispatched to 2 computers, 1 offline, 1 in exam", "skippedOnline": [] }
```
`skippedOnline` (v1.3) **luôn có mặt**: chỉ `WAKE_ON_LAN` dùng, các lệnh khác trả `[]`.

**v1.7 – trường tùy chọn của yêu cầu:**
- `durationMinutes` (1–240, chỉ `LOCK_SCREEN`): **khóa có thời hạn**. Server hẹn giờ (bộ nhớ, `LockTimers`) và tự gửi `UNLOCK_SCREEN` thay mặt người khóa khi hết hạn (audit `UNLOCK_SCREEN` details `AUTO, sau N phút`). Khóa / mở tay một máy trước hạn → máy đó rời hẹn giờ. Kết quả có `autoUnlockAt`; `ComputerDto.autoUnlockAt` và sự kiện `/topic/computers/status` (LOCKED) cũng mang trường này. Server khởi động lại → hẹn giờ mất, máy vẫn khóa (an toàn) tới khi giáo viên mở. **v1.8.4: Admin App bỏ lựa chọn này – khóa luôn kéo dài tới khi bấm Mở khóa** (Server vẫn nhận trường cho tương thích, không ai gửi).
- `delaySeconds` (0–600, chỉ `REBOOT` / `SHUTDOWN`, mặc định & tối thiểu 5): **đếm ngược** cho sinh viên lưu bài; `message` (≤ 200) là ghi chú hiện trên máy. Kết quả có `executeAt`; `ComputerDto.pendingPower = {action, executeAt}` và sự kiện `POWER_SCHEDULED` trên `/topic/computers/events`. Lệnh được quên khi máy kết nối lại sau `executeAt` (đã khởi động lại) hoặc quá hạn 60 s.
- `level` (`INFO` / `WARNING` / `URGENT`, chỉ `SEND_MESSAGE`): mức tin nhắn; kết quả có `messageId` để theo dõi "Đã hiểu" (sự kiện `MESSAGE_READ`).
- `CANCEL_POWER` (ADMIN): gửi `0x0035` tới máy còn online trong `targetComputerIds` (máy đã offline – có thể đã tắt – nằm trong `skippedOffline`), xóa `pendingPower`, đẩy `POWER_CANCELLED`, audit `CANCEL_POWER`.
Quy tắc:
- `targetComputerIds` rỗng hoặc có ID không tồn tại → 400 `VALIDATION_ERROR` (không gửi lệnh nào).
- `LOCK_SCREEN` / `UNLOCK_SCREEN`: Server **luôn** ghi ý định vào DB (`lock_requested = true/false`, `lock_message`) cho mọi máy được chọn, kể cả máy offline → máy offline sẽ bị khóa/mở khi kết nối lại (nằm trong `skippedOffline` vì chưa gửi được ngay).
- Máy đang `IN_EXAM` → **không** gửi lệnh khóa/mở, không đổi `status` (Kiosk đã khóa máy); trả trong `skippedInExam`. Ý định khóa vẫn được lưu và áp dụng sau khi ca thi kết thúc.
- `REBOOT` / `SHUTDOWN`: chỉ gửi cho máy online, không lưu ý định; máy `IN_EXAM` cũng bị bỏ qua.
- `SEND_MESSAGE` (v1.2): gửi cho mọi máy online **kể cả `IN_EXAM`** (giáo viên nhắc giờ trong ca thi; `skippedInExam` luôn rỗng); máy offline nằm trong `skippedOffline`, không lưu lại để gửi sau; không đổi `status`. Payload TCP `{message, from: họ tên người gửi, durationSeconds}`. Ghi `audit_logs` action `SEND_MESSAGE` (details = nội dung, cắt 200 ký tự).
- Máy online nhận lệnh → cập nhật `status` (`LOCKED` / `ONLINE`), đẩy `/topic/computers/status`, ghi `audit_logs` cho từng máy.
- **v1.8.4 – máy ngoại tuyến:**
  - Khóa / mở khóa vẫn lưu ý định (`lock_requested`) như trước. Server đẩy thêm `/topic/computers/status` `{status: "OFFLINE", lockRequested: true|false}` để mọi Admin App cập nhật ngay.
  - `ComputerDto` có thêm `lockRequested` (boolean).
  - Admin App: máy `OFFLINE` + `lockRequested` → thẻ hiện "Sẽ khóa khi bật" và nút **Mở khóa** (hủy hẹn). Máy bật lên → `StateRestorer` khóa ngay → `LOCKED`.
- `WAKE_ON_LAN` (v1.3, ANY): máy **không có phiên TCP** (offline) → Server gửi magic packet (6 × `0xFF` + 16 × MAC = 102 byte) qua UDP broadcast tới `255.255.255.255`, địa chỉ broadcast của `ip_subnet` phòng nếu có (vd. `192.168.1.0/24` → `192.168.1.255`) và địa chỉ broadcast của **từng card mạng IPv4 đang bật của Server** (Windows chỉ gửi `255.255.255.255` ra một card – máy chủ có VirtualBox/VPN/Wi-Fi dễ gửi nhầm card), mỗi đích cả cổng **9** và **7** → nằm trong `dispatched`. MAC nhận dạng `AA:BB:CC:DD:EE:FF`, `AA-BB-…` hoặc `AABBCCDDEEFF`. Máy đang online → `skippedOnline`. Gửi UDP lỗi (hiếm) → `skippedOffline`. `skippedInExam` luôn rỗng. Không đổi `status` (máy bật lên sẽ tự handshake). Ghi `audit_logs` action `WAKE_ON_LAN` cho từng máy được gửi (details = MAC, subnet). `message` dạng `"Wake-on-LAN sent to N computers, M already online, K failed"`. **Yêu cầu:** BIOS/UEFI và card mạng máy trạm bật Wake-on-LAN, máy tắt bằng Shutdown (không rút điện), Server cùng LAN/VLAN (broadcast không qua router). UDP không có xác nhận: `dispatched` chỉ nghĩa là **đã gửi** gói. v1.7: mỗi máy được gửi **3 lượt cách nhau 400 ms** (lượt 1 đồng bộ, 2–3 chạy nền – card mạng đang ngủ đôi khi bỏ lỡ gói đầu); Admin App tự theo dõi máy nào trực tuyến lại trong 4 phút (`docs/06` Mục 6.9).

### 2.4 `GET /api/v1/computers/{id}/processes` — ROOM
Server gửi `GET_PROCESSES` (`0x0040`) kèm `requestId`, chờ `PROCESS_LIST` tối đa 5 giây.
```json
[ { "pid": 1042, "processName": "chrome.exe", "memoryMb": 420.5, "cpuPercent": 8.4, "windowTitle": "Tài liệu – Google Chrome", "isProtected": false } ]
```
Offline → 409 `COMPUTER_OFFLINE`; quá 5s → 504 `AGENT_TIMEOUT`. v1.7: `cpuPercent` (0–100 hoặc `null`), `windowTitle` (≤ 120 ký tự hoặc `null`), `isProtected` – Agent cũ không gửi → `null` / `false`.

### 2.5 `DELETE /api/v1/computers/{id}/processes/{pid}` — ADMIN (+ ROOM)
Server gửi `KILL_PROCESS` (`0x0042`), chờ `KILL_RESULT` tối đa 5 giây. Offline → 409 `COMPUTER_OFFLINE`; quá 5s → 504 `AGENT_TIMEOUT`. `PROCESS_LIST`/`KILL_RESULT` đến sau khi hết 5s (`requestId` không còn trong `PendingRequests`) → log DEBUG và bỏ qua.
```json
{ "success": false, "message": "PROTECTED_PROCESS" }
```
Ghi `audit_logs` action `KILL_PROCESS`.

### 2.6 `POST /api/v1/computers/{id}/remote/start` và `/remote/stop` — ROOM
- `start`: Server gửi `START_REMOTE` (`0x0010`), tăng bộ đếm người xem của máy đó. Trả `204`.
- `stop`: xóa người xem và **luôn** trả `204`, kể cả máy offline (về 0 mà máy đang online → gửi `STOP_REMOTE` (`0x0011`); offline thì không gửi gì). Nhờ vậy đóng modal khi máy offline không để lại người xem "ma" khiến `StateRestorer` bật lại stream.
- `start` khi máy offline → 409 `COMPUTER_OFFLINE`. Người xem được tính theo cặp (`clientId`, `computerId`) – `clientId` là UUID ngẫu nhiên mỗi lần mở Admin App, gửi trong header `X-Client-Id` của REST **và** header `clientId` của frame STOMP `CONNECT` (2 giáo viên dùng chung tài khoản `teacher` vẫn là 2 người xem khác nhau). Gọi `start` nhiều lần với cùng cặp chỉ tính 1.
- Khi WebSocket của Admin ngắt (`SessionDisconnectEvent`) → Server xóa mọi phiên remote của `clientId` gắn với STOMP session đó (tránh Agent stream mãi).
- Agent mất kết nối → **giữ** người xem; Agent kết nối lại → `StateRestorer` gửi lại `START_REMOTE` (`docs/01` Mục 4).
- Admin **kết nối lại STOMP** (mạng chập chờn hoặc Server khởi động lại – phiên remote nằm trong bộ nhớ nên đã mất) → modal remote đang mở phải gọi lại `start` (idempotent); nếu nhận 409 `COMPUTER_OFFLINE` (Agent chưa kết nối lại) thì gọi lại khi `/topic/computers/status` báo máy đó online. Quy tắc chung: modal đang mở mà status của máy chuyển từ `OFFLINE` sang khác `OFFLINE` → gọi lại `start` (idempotent).
- Ghi `audit_logs` action `REMOTE_START` / `REMOTE_STOP`.

### 2.7 Lưới giám sát màn hình (v1.2) — ROOM
- `POST /api/v1/rooms/{roomId}/thumbnails/start` (header `X-Client-Id`) → `204`. Ghi nhận `clientId` đang xem lưới của phòng. Mỗi `clientId` xem **một** phòng: gọi `start` cho phòng khác sẽ tự rời phòng cũ. Phòng chuyển từ 0 → 1 người xem → Server gửi `START_THUMBNAILS` (`docs/01`) tới mọi máy online của phòng. Idempotent. Phòng không tồn tại → 404.
- `POST /api/v1/rooms/{roomId}/thumbnails/stop` (header `X-Client-Id`) → **luôn** `204`. Phòng về 0 người xem → gửi `STOP_THUMBNAILS` tới các máy của phòng.
- `GET /api/v1/rooms/{roomId}/thumbnails` → `200` `[{"computerId":1,"jpegBase64":"/9j/...","timestamp":"..."}]`: ảnh mới nhất Server đang giữ trong bộ nhớ cho các máy **online** của phòng (Dashboard vừa mở hiện được hình ngay, không chờ keyframe).
- WebSocket Admin ngắt → xóa lượt xem của `clientId` (như remote – Mục 2.6). Admin kết nối lại STOMP → gọi lại `start` (idempotent).
- Máy kết nối lại → `StateRestorer` gửi lại `START_THUMBNAILS` nếu phòng còn người xem. Máy được chuyển phòng (Mục 7) → phòng cũ có người xem mà phòng mới không → gửi `STOP_THUMBNAILS`; phòng mới có người xem → gửi `START_THUMBNAILS`.
- Không ghi `audit_logs` (chỉ xem thụ động, không điều khiển máy).

### 2.8 `GET /api/v1/computers/{id}/metrics?range=1h` — ROOM (v1.3)
Lịch sử CPU/RAM/Disk để vẽ biểu đồ (dữ liệu từ `system_metrics`, mẫu 30s/máy, giữ 7 ngày).

| `range` | Khoảng | `bucketSeconds` |
| :---: | :--- | :---: |
| `1h` (mặc định) | 1 giờ gần nhất | 30 |
| `6h` | 6 giờ | 120 |
| `24h` | 24 giờ | 300 |
| `7d` | 7 ngày | 1800 |

Giá trị `range` khác → 400 `VALIDATION_ERROR`; máy không tồn tại → 404. **200 OK:**
```json
{ "computerId": 1, "range": "1h", "bucketSeconds": 30,
  "points": [ { "t": "2026-11-11T09:30:00", "cpu": 35.5, "ram": 60.0, "disk": 45.1, "cpuMax": 52.0, "ramMax": 61.2 } ] }
```
- Gộp bằng PostgreSQL `date_bin(bucket, recorded_at, '2000-01-01')`; `t` = **đầu bucket** (giờ Server, không múi giờ). `cpu`/`ram`/`disk` = trung bình, `cpuMax`/`ramMax` = lớn nhất trong bucket; làm tròn 1 chữ số thập phân.
- `points` tăng dần theo `t`; **bucket không có mẫu bị bỏ qua** (biểu đồ tự nối/ngắt đoạn). Một trường có thể `null` nếu mọi mẫu của bucket thiếu chỉ số đó.
- Điểm realtime (2s) lấy từ `/topic/computers/metrics` – Admin App tự nối vào khung 1h.

---

## 3. PHÁT SÓNG BÀI GIẢNG

### 3.1 `POST /api/v1/rooms/{roomId}/broadcast/start` — ROOM + TEACHING (v1.14)
Server gửi `BROADCAST_START` (`0x0050`) `{group, port}` (lấy từ `labmaster.multicast.*`) tới **mọi máy đang kết nối trong phòng, kể cả máy `LOCKED`/`IN_EXAM`** (Agent ghi nhớ `BroadcastRequested` và chỉ hiện bài giảng khi mở khóa/thi xong – `docs/04` Mục 0; không gửi thì máy đang thi sẽ không bao giờ thấy bài giảng sau khi nộp). Trả `{ "dispatched": 37, "group": "239.255.42.99", "port": 5005, "computerIds": null }` – Admin App phát tới đúng group/port này.
- **v1.6 – chiếu cho các máy đã chọn:** body tùy chọn `{"computerIds":[3,5,8]}`. Không gửi body hoặc mảng rỗng = cả phòng (như cũ). Mọi id phải tồn tại và đang thuộc `roomId`, nếu không → 400 `VALIDATION_ERROR` và không máy nào nhận lệnh. Khi đó `BROADCAST_START`/`BROADCAST_STOP` chỉ gửi tới các máy này; máy được chọn kết nối lại → `StateRestorer` gửi lại `BROADCAST_START`, máy không được chọn thì không. Cùng chủ gọi lại `start` với tập máy khác → máy bị bỏ ra nhận `BROADCAST_STOP`. `/topic/broadcast` có thêm `computerIds` (null = cả phòng). Audit `BROADCAST_START` ghi `computers=[…]`.
- **v1.6 – chiếu màn hình SINH VIÊN cho cả lớp (Student Showcase):** body thêm `"sourceComputerId": 12` (tùy chọn, kết hợp được với `computerIds`). Máy nguồn phải tồn tại, thuộc `roomId` (sai → 400 "Máy nguồn không thuộc phòng") và đang có phiên TCP (→ 400 "Máy nguồn đang ngoại tuyến"). Máy nguồn **luôn bị loại khỏi tập nhận** (không nhận `BROADCAST_START`, không bị khóa thao tác, kể cả khi kết nối lại); có `computerIds` thì Server bỏ máy nguồn khỏi tập – tập còn rỗng → 400 "Không còn máy nhận nào ngoài máy nguồn". Server gửi `START_REMOTE {"showcase":true}` tới máy nguồn (chỉ đổi nhãn minh bạch – Admin App vẫn tự gọi `remote/start` để lấy hình); mọi `START_REMOTE` gửi tới máy nguồn trong lúc chiếu (Admin App gọi `remote/start`, máy kết nối lại) đều mang `{"showcase":true}`. Dừng / tự dừng / thu hồi quyền / đổi máy nguồn → nếu máy nguồn còn người xem Remote thì gửi `START_REMOTE {"showcase":false}`, không thì không gửi gì. Máy nguồn mất kết nối giữa chừng → buổi chiếu **không** tự dừng. Response và `/topic/broadcast` có thêm `"source": "TEACHER"|"STUDENT"`, `"sourceComputerId"`, `"sourceComputerName"` (null khi `TEACHER`). Audit `BROADCAST_START` thêm `source=<tên máy>`. Cùng chủ gọi lại `start` với nguồn khác → nguồn mới nhận `BROADCAST_STOP` (nếu đang xem), nguồn cũ trở thành máy nhận.
- **v1.8.1 – máy khác mạng (Tailscale / khác subnet):** body thêm tùy chọn `"senderHosts": ["100.73.249.82", …]` (≤ 16 IPv4 của máy Admin) + `"senderPort": 5006` (1–65535). Sai định dạng → 400 `VALIDATION_ERROR`. Server lưu cho buổi phát hiện tại và gửi kèm trong mọi `BROADCAST_START` (cả khi máy kết nối lại); gọi `start` bị 409 không làm đổi địa chỉ của buổi phát đang chạy. Admin App phải gửi lại 2 trường này ở mọi lần gọi `start` (idempotent / đổi nguồn), không gửi = bỏ. Cơ chế: `docs/01` Mục 7.2.
- **Một người phát:** Server ghi `ownerClientId` (header `X-Client-Id`) + `username`. Cả Server chỉ có **1 buổi phát tại một thời điểm** (mọi phòng dùng chung 1 group Multicast). Đang phát mà `clientId` **khác** gọi `start` (cùng hay khác phòng) → 409 `INVALID_STATE`, body kèm `ownerUsername`, `roomId` ("Đang có giáo viên X phát ở phòng Y"); cùng `clientId` → idempotent. Chủ buổi phát mất STOMP > 30s (Admin crash) → Server tự dừng (`docs/05` Mục 3), nên không bao giờ bị khóa vĩnh viễn.
- Thiếu header `X-Client-Id` ở `remote/*` hoặc `broadcast/*` → 400 `VALIDATION_ERROR`.

### 3.2 `POST /api/v1/rooms/{roomId}/broadcast/stop` — ANY (v1.14: **không** phải `TEACHING` – ADMIN dừng khẩn cấp được; v1.5: phải được phân công phòng **của buổi phát hiện tại**, không phải `roomId` trên URL; không có buổi phát → 204 như cũ)
Server gửi `BROADCAST_STOP` (`0x0051`). Ghi `audit_logs` action `BROADCAST_START` / `BROADCAST_STOP`. `stop` dừng buổi phát **hiện tại** bất kể `roomId` trên URL. Người gọi không phải chủ buổi phát → 409 `INVALID_STATE`, trừ khi gửi `?force=true` (Admin App hiện hộp xác nhận "Dừng bài giảng của giáo viên khác?"). Mỗi lần start/stop → đẩy `/topic/broadcast` `{active, roomId, ownerUsername, computerIds, source, sourceComputerId, sourceComputerName, timestamp}`; Admin App đang phát nhận `active=false` → dừng track và đóng socket UDP (không tự gọi lại `start`).

Trạng thái "phòng đang phát" lưu trong bộ nhớ Server (không cần lưu DB): nếu Server khởi động lại giữa chừng, Agent vẫn tiếp tục xem vì hình ảnh đi thẳng qua UDP (5 giây không có frame → thẻ "Đang chờ hình bài giảng…" đè lên frame cuối, cửa sổ **không** ẩn – máy vẫn bị giữ trong bài giảng, `docs/04` Mục 11); chỉ `BROADCAST_STOP` mới rời nhóm Multicast, ngoại trừ Fail-safe: Server im lặng ≥ 15s → Agent mở khóa, rời nhóm (`docs/07` Mục 1) và chờ `BROADCAST_START` gửi lại sau khi kết nối. Để không mất trạng thái này khi Server khởi động lại: `start` là **idempotent** (gọi lại khi phòng đang phát → ghi nhớ lại + gửi lại `BROADCAST_START`, không lỗi) và Admin App đang phát mà **kết nối lại STOMP** thì tự gọi lại `start` (`docs/06` Mục 1). Từ đó máy kết nối lại nhận `BROADCAST_START` qua `StateRestorer` như bình thường.

> Server **không** chuyển tiếp hình ảnh bài giảng. Ảnh đi thẳng Admin → UDP Multicast → Agent (ADR-001). Server chỉ báo cho Agent mở/đóng cửa sổ xem.

---

## 4. CA THI

### 4.1 `POST /api/v1/exams` — ROOM + TEACHING (v1.14) (`body.roomId`; phòng không tồn tại → 400 như cũ)
```json
{
  "roomId": 1,
  "title": "Kiểm tra 15p Kiến trúc Máy tính",
  "durationMinutes": 15,
  "examData": {
    "questions": [
      { "id": 1, "question": "Cổng HTTP mặc định là?", "options": ["A. 21", "B. 80", "C. 443"], "correctAnswer": "B" }
    ]
  }
}
```
Kiểm tra theo quy tắc `docs/02` Mục 4, sai → 400. Ghi `audit_logs` action `CREATE_EXAM`. **201 Created:** `{ "id": 7, "status": "DRAFT" }`.

### 4.2 `GET /api/v1/exams?roomId=1&status=ACTIVE` — ANY (v1.5: chỉ ca thi của phòng được phân công; `roomId` không được phép → `[]`)
Danh sách ca thi (không kèm `examData`): `id, title, durationMinutes, status, startedAt, endedAt, submissionCount`. **v1.17:** thêm `mode` (`LEGACY` | `PER_MACHINE` | `VARIANTS` – `docs/02` Mục 4) và `variantCount` (số mã đề, `null` nếu không phải chế độ MÃ ĐỀ). **v1.18:** thêm `createdByUsername` (tên đăng nhập người tạo; `null` khi tài khoản đã xóa) – cả ở 4.3. `status` tùy chọn, nhận **nhiều giá trị cách nhau dấu phẩy** (`status=ACTIVE,ENDING`). Dashboard dùng `status=ACTIVE,ENDING` để biết ca thi đang diễn ra (lúc `ENDING` vẫn có thể có vi phạm) và subscribe `/topic/exams/{id}/alerts` + `/topic/exams/{id}/status`.

### 4.3 `GET /api/v1/exams/{id}` — ROOM
Chi tiết ca thi **kèm đáp án** (chỉ dành cho giáo viên trên Admin App).

### 4.4 `POST /api/v1/exams/{id}/start` — ROOM + TEACHING (v1.14)
- Chuyển trạng thái **nguyên tử**: `UPDATE exams SET status='ACTIVE', started_at=now() WHERE id=? AND status='DRAFT'` → 0 dòng → 409 `INVALID_STATE`; vi phạm index `uq_exams_one_active_per_room` (phòng đã có ca `ACTIVE`/`ENDING`) → 409 `EXAM_ALREADY_ACTIVE` (không được trả 500). Hai lần bấm Bắt đầu cùng lúc chỉ 1 lần thành công.
- Sau khi chuyển `ACTIVE` **và commit** (chạy trong lock của phòng, `docs/05` Mục 5 – không gửi TCP trong transaction): gửi `START_EXAM` (đã lọc đáp án) tới mọi máy online trong phòng (kể cả máy đang `LOCKED` – Kiosk ưu tiên hơn khóa); đặt `status = IN_EXAM`.
- Server tự hẹn giờ: hết `durationMinutes` + 30 giây ân hạn → tự gọi kết thúc (4.5). Hẹn giờ được **tính lại từ `started_at` khi Server khởi động** (xem `docs/05` Mục 5).
- Ghi `audit_logs` action `START_EXAM`.
- **200 OK:** `{ "dispatched": 37, "skippedOffline": [3, 9] }` (máy offline sẽ nhận đề khi kết nối lại).

### 4.5 `POST /api/v1/exams/{id}/end` — ROOM + TEACHING (v1.14)
Trả ngay **202 Accepted**. Hai pha:
1. `UPDATE exams SET status='ENDING' WHERE id=? AND status='ACTIVE'` – **cổng idempotent**: 0 dòng → bấm tay trả 409 `INVALID_STATE`, hẹn giờ tự kết thúc thì im lặng bỏ qua. Thành công → hủy hẹn giờ, gửi `END_EXAM` tới các máy online của ca thi, ghi audit `END_EXAM`.
2. Hẹn 10 giây (`TaskScheduler`, không chặn thread request) cho Agent tự nộp – **trong lúc `ENDING` Server vẫn nhận bài** – rồi `UPDATE ... SET status='FINISHED', ended_at=now() WHERE id=? AND status='ENDING'`, trả máy còn `IN_EXAM` **và đang có session** về `ONLINE` (máy có `lock_requested = true` → gửi `LOCK_MACHINE`, `LOCKED`); máy offline giữ `OFFLINE`.
Bài nộp đến sau khi `FINISHED` → `EXAM_RESULT.status = EXAM_NOT_ACTIVE`.

### 4.6 `GET /api/v1/exams/{id}/results` — ROOM
```json
{
  "examId": 7, "title": "Kiểm tra 15p", "status": "FINISHED",
  "submissions": [
    { "computerId": 1, "computerName": "LAB01-PC01", "studentCode": "22IT123", "studentName": "Nguyễn Văn A",
      "correctCount": 8, "totalQuestions": 10, "score": 8.00, "autoSubmitted": false, "submittedAt": "2026-11-20T09:44:10" }
  ],
  "violations": [
    { "computerId": 5, "computerName": "LAB01-PC05", "violationType": "MULTI_MONITOR", "details": "Screens=2", "detectedAt": "2026-11-20T09:35:02" }
  ],
  "notSubmitted": [ { "computerId": 9, "computerName": "LAB01-PC09" } ]
}
```
- **v1.15 (chống gian lận – Mục 19):** mỗi phần tử `submissions` thêm `riskScore` (0–100), `riskLevel` (`NONE`/`LOW`/`MEDIUM`/`HIGH`), `verdict` (`CLEAN`/`WARNING`/`CHEATING`, `null` = chưa kết luận), `voidScore` (bool), `finalScore` (= 0 khi `CHEATING` + `voidScore`, ngược lại = `score`). `score` **không đổi**. Cùng các trường này có trong `/topic/exams/{examId}/submissions`.
- **v1.17 (Mục 21):** mỗi phần tử `submissions` thêm `variantCode` (mã đề máy đó nhận, `null` nếu không phải chế độ MÃ ĐỀ). Cũng có trong `/topic/exams/{examId}/submissions`.

### 4.7 `GET /api/v1/exams/{id}/analytics` — ROOM (v1.9 – phân tích sau thi)
```json
{
  "examId": 7, "submissions": 28, "maxPoints": 12.0,
  "avgScore": 6.85, "medianScore": 7.0, "minScore": 2.5, "maxScore": 10.0, "avgDurationSeconds": 742,
  "histogram": [ { "from": 0, "to": 1, "count": 0 }, … , { "from": 9, "to": 10, "count": 3 } ],
  "questions": [
    { "id": 2, "type": "MULTIPLE", "question": "Chọn các giao thức…", "points": 2.0,
      "attempts": 28, "correct": 9, "blank": 2, "correctRate": 0.32,
      "correctAnswer": "AC", "distribution": { "A": 20, "B": 6, "C": 15 }, "topAnswers": [] },
    { "id": 4, "type": "SHORT", "question": "Cổng mặc định…", "points": 1.0, "attempts": 28, "correct": 21, "blank": 1,
      "correctRate": 0.75, "correctAnswer": ["443", "cổng 443"], "distribution": {}, "topAnswers": [ { "text": "80", "count": 4 } ] }
  ],
  "rows": [
    { "computerName": "LAB01-PC01", "studentCode": "22IT123", "studentName": "Nguyễn Văn A", "score": 8.0, "durationSeconds": 610,
      "answers": { "2": { "value": "AC", "correct": true }, "4": { "value": "443", "correct": true } } }
  ]
}
```
- Tính từ `answers_payload` đã lưu (không đổi bảng). `questions` sắp theo `correctRate` tăng dần (câu khó nhất trước); `attempts` = số bài nộp CÓ câu đó (ngân hàng câu hỏi: mỗi máy một tập). `distribution`: số lần mỗi chữ cái GỐC được chọn (câu chọn); `topAnswers`: tối đa 5 câu trả lời SAI phổ biến nhất (câu `SHORT`). `histogram`: 10 khoảng điểm [0,1) … [9,10]. `durationSeconds` = `submitted_at − started_at` của ca. `maxPoints` = tổng `points` của đề (ngân hàng câu hỏi: tổng điểm lớn nhất trong các tập máy đã nhận). `rows[].answers` chỉ gồm các câu máy đó nhận; `value` = chữ cái GỐC (câu chọn) hoặc văn bản (câu điền), bỏ trống = `null`.
- Có `correctAnswer` vì chỉ giảng viên / quản trị gọi (ROOM) – **không bao giờ** gửi xuống máy trạm. Ca chưa có bài nộp → các số liệu = 0, mảng rỗng.
- **v1.17 (Mục 21):** mỗi phần tử `questions[]` thêm `topic`, `difficulty`, `bankId` (`null` nếu câu không có). Thêm `byVariant: [{variantCode, submissions, avgScore, minScore, maxScore}]` (sắp theo mã; rỗng nếu không phải chế độ MÃ ĐỀ; điểm là `score` của bài) và `byTopic: [{topic, attempts, correctRate}]` (các câu có `topic`, sắp theo tên; `correctRate` 0..1 làm tròn 2 chữ số). Tập câu mỗi máy tính bằng `seedKey` (chế độ MÃ ĐỀ: theo mã đề); đề có `sections` → `maxPoints` = tổng điểm lớn nhất trong các tập đã nhận.

---

## 5. NHẬT KÝ KIỂM TOÁN

### 5.1 `GET /api/v1/audit-logs?limit=100&page=0` — ADMIN
**FT-12 (v1.20):** `page` (mặc định 0 = mới nhất) để Admin App "Tải thêm" theo trang cùng `limit`; số âm → 0.
```json
[ { "id": 51, "username": "teacher", "action": "LOCK_SCREEN", "targetComputerId": 5, "targetComputerName": "LAB01-PC05", "details": null, "createdAt": "2026-11-20T09:30:00" } ]
```
`user_id` NULL (thao tác tự động, vd. hẹn giờ kết thúc ca thi) → `username = "system"`.

### 5.2 `GET /api/v1/commands/history?computerId=&limit=100&page=0` — ANY (v1.3; `page` từ v1.20 – như 5.1)
Lịch sử lệnh điều khiển, đọc từ `audit_logs`, **chỉ** các action: `LOCK_SCREEN`, `UNLOCK_SCREEN`, `REBOOT`, `SHUTDOWN`, `SEND_MESSAGE`, `WAKE_ON_LAN`, `KILL_PROCESS`, `REMOTE_START`, `REMOTE_STOP`, `BROADCAST_START`, `BROADCAST_STOP`, `START_EXAM`, `END_EXAM`.
- `ROLE_TEACHER` chỉ thấy lệnh **của chính mình**; `ROLE_ADMIN` thấy tất cả (kể cả `END_EXAM` tự động – `username = "system"`).
- `computerId` (tùy chọn) lọc theo `target_computer_id` (lệnh theo phòng như `START_EXAM`, `BROADCAST_*` có `targetComputerId = null` nên không xuất hiện khi lọc theo máy).
- `limit` 1–500 (ngoài khoảng → kẹp về biên), mới nhất trước. Định dạng giống 5.1:
```json
[ { "id": 146, "username": "teacher", "action": "WAKE_ON_LAN", "targetComputerId": 20, "targetComputerName": "LAB01-PC20", "details": "MAC=00:1A:2B:3C:4D:5E, subnet=192.168.1.0/24", "createdAt": "2026-11-11T08:05:04.708188" } ]
```

---

## 7. QUẢN TRỊ TÀI KHOẢN / PHÒNG MÁY / MÁY TRẠM — ADMIN (NICE TO HAVE, v1.1+)

| Method | Đường dẫn | Body | Kết quả |
| :--- | :--- | :--- | :--- |
| GET | `/api/v1/users` | – | `[{id, username, fullName, role, createdAt, roomIds, lastLoginAt, mustChangePassword, presence}]` (v1.5: `roomIds` = phòng được phân công; với ROLE_ADMIN không có tác dụng. v1.21: `lastLoginAt` = lần `LOGIN` gần nhất trong `audit_logs`, `null` = chưa đăng nhập; `mustChangePassword` = còn dùng mật khẩu mặc định / do quản trị viên cấp → bị buộc đổi ở lần đăng nhập tới; `presence = {userId, online, desktopSessions, mobileSessions, onlineSince, lastSeenAt}` – tài khoản đang mở app: "trực tuyến" = còn ≥ 1 kết nối STOMP đã xác thực, loại thiết bị suy từ User-Agent lúc bắt tay WebSocket (Electron / trình duyệt máy tính → máy tính, còn lại → điện thoại); `lastSeenAt` = lúc kết nối cuối đóng, chỉ giữ trong bộ nhớ (null sau khi Server khởi động lại). Thay đổi đẩy tức thời lên `/topic/presence` (cùng payload, không gắn header phòng → chỉ ADMIN nhận); mất mạng được phát hiện qua heart-beat 10 s) |
| GET | `/api/v1/users/{id}/rooms` | – | (v1.5) `{userId, roomIds:[...]}`. User không tồn tại → 404 |
| PUT | `/api/v1/users/{id}/rooms` | `{roomIds:[...]}` | (v1.5) **Thay thế toàn bộ** phân công trong 1 transaction → `{userId, roomIds}`. Id phòng không tồn tại → 400; trùng lặp bỏ qua; `roomIds` thiếu → 400 (gỡ hết = `[]`). Ghi audit `ASSIGN_ROOMS` (`"user=teacher rooms=[1,2]"`), xóa cache quyền và **thu hồi ngay** Remote / lưới / buổi phát không còn được phép (`docs/07` Mục 6) |
| POST | `/api/v1/users` | `{username, fullName, password, role}` | 201 + user. `username` 3–50 ký tự `[a-zA-Z0-9._-]`, lưu chữ thường; mật khẩu 8–72 ký tự và ≤ 72 byte UTF-8 (BCrypt); trùng → 409 |
| PUT | `/api/v1/users/{id}` | `{fullName?, role?, password?}` | user. `password` trống = giữ nguyên. Tự hạ quyền chính mình → 409 |
| DELETE | `/api/v1/users/{id}` | – | 204. Xóa chính mình hoặc tài khoản đã có ca thi / nhật ký (khóa ngoại) → 409 (gợi ý đặt lại mật khẩu để vô hiệu hóa) |
| POST | `/api/v1/rooms` | `{roomName, ipSubnet?, description?}` | 201. Trùng tên → 409; `ipSubnet` dạng `192.168.1.0/24` |
| PUT | `/api/v1/rooms/{id}` | như trên | phòng đã sửa |
| DELETE | `/api/v1/rooms/{id}` | – | 204. Phòng mặc định (`DEFAULT_ROOM_ID`), phòng còn máy hoặc đã có ca thi → 409 |
| PUT | `/api/v1/computers/{id}/room` | `{roomId}` | 204. Chuyển máy sang phòng khác. Máy đang `IN_EXAM` → 409. Máy online được đổi phòng ngay trong phiên TCP (lần handshake sau giữ phòng mới – `docs/01` Mục 3). Phòng cũ đang phát bài giảng → gửi `BROADCAST_STOP` cho máy đó; sau đó áp trạng thái của phòng mới như khi máy kết nối lại (`StateRestorer`: ca thi đang chạy, bài giảng, khóa). Đẩy `/topic/computers/status` với `roomId` mới để Dashboard di chuyển thẻ máy |
| DELETE | `/api/v1/computers/{id}` | – | 204. Chỉ máy **offline** và chưa có bài nộp / vi phạm (dọn máy đã thanh lý, máy mock) → ngược lại 409 |

Mọi thao tác ghi `audit_logs` (`CREATE_USER`, `UPDATE_USER`, `DELETE_USER`, `CREATE_ROOM`, `UPDATE_ROOM`, `DELETE_ROOM`, `MOVE_COMPUTER`, `DELETE_COMPUTER`, `ASSIGN_ROOMS`). v1.5: tài khoản TEACHER mới và phòng mới **chưa** có phân công; đổi role, xóa user, xóa phòng, chuyển máy → xóa cache quyền + thu hồi ngay. Chuyển máy phát `/topic/computers/status` **2 lần** (nhãn phòng cũ và phòng mới) để giáo viên của cả hai phòng cập nhật. Admin App: trang **Quản trị** (chỉ hiện với `ROLE_ADMIN`).

---

### 7.9 Màn hình máy giảng viên (v1.22) — không cần LabAgent
App giảng viên (Electron, đăng nhập TEACHER) chụp màn hình chính 1280×720 JPEG (chất lượng 60) **mỗi 5 s** và gửi lên; thanh trên của app giảng viên ghi "QTV xem được màn hình". Server chỉ giữ **ảnh mới nhất / tài khoản trong bộ nhớ** (mất khi khởi động lại, xóa khi xóa tài khoản).
- `POST /api/v1/me/screen` — ANY. Body = JPEG thô (`Content-Type: image/jpeg`, ≤ 1 MB, phải bắt đầu `FF D8`), header tùy chọn `X-Client-Host` (tên máy). → 204. Người gọi là ADMIN → bỏ qua (204). Sai → 400.
- `GET /api/v1/users/{id}/screen` — ADMIN. → 200 `image/jpeg`, header `X-Captured-At` (ISO, giờ Server) và `X-Client-Host`. Chưa có ảnh → 404 `NO_SCREEN`. Admin App (Quản trị → Tài khoản → nút **Màn hình** của giảng viên) tải lại mỗi 3 s; kèm trạng thái trực tuyến (Mục 7, `presence`).

## 8. CẢNH BÁO TÀI NGUYÊN (v1.3)

Server tự mở cảnh báo khi CPU/RAM/Disk của máy vượt ngưỡng đủ lâu (logic: `docs/05` Mục 7; bảng: `docs/02`).

### 8.1 `GET /api/v1/alerts?status=OPEN&computerId=1&limit=100` — ANY (v1.5: chỉ cảnh báo của máy đang ở phòng được phân công – lọc bằng SQL trước `limit`; có `computerId` → ROOM)
- `status`: `OPEN` (chỉ cảnh báo đang mở) hoặc `ALL` (**mặc định**); giá trị khác → 400. `computerId` tùy chọn. `limit` 1–500 (kẹp về biên, mặc định 100). Mới nhất trước (`startedAt` giảm dần).
```json
[ { "id": 5, "computerId": 1, "computerName": "LAB01-PC01", "roomId": 1, "metric": "CPU",
    "thresholdPercent": 90.0, "peakPercent": 97.3, "status": "OPEN",
    "startedAt": "2026-11-11T09:30:02.123456", "resolvedAt": null,
    "acknowledgedBy": "teacher", "acknowledgedAt": "2026-11-11T09:31:00.5" } ]
```
`metric` ∈ `CPU`, `RAM`, `DISK`; `status` ∈ `OPEN`, `RESOLVED`; `acknowledgedBy` = **username** người xác nhận (`null` nếu chưa). `thresholdPercent` = ngưỡng lúc mở cảnh báo. `peakPercent` = đỉnh cao nhất tới thời điểm hỏi: khi còn `OPEN` Server lấy đỉnh đang theo dõi trong bộ nhớ (DB chỉ được ghi đỉnh khi đóng), khi `RESOLVED` lấy từ DB.
- `status=OPEN` rẻ, gọi được mỗi lần đăng nhập: truy vấn dùng hằng `'OPEN'` + partial index `idx_alerts_open` (chỉ chứa dòng OPEN, sẵn thứ tự mới nhất trước); lọc `computerId` dùng `idx_alerts_computer` (`docs/02`).

### 8.2 `POST /api/v1/alerts/{id}/ack` — ROOM (phòng hiện tại của máy trong cảnh báo)
Đánh dấu đã xem → trả alert DTO. Đã xác nhận rồi → trả nguyên trạng (không đổi người xác nhận, không đẩy sự kiện). Không tồn tại → 404. Xác nhận **không** đóng cảnh báo (vẫn `OPEN` tới khi tài nguyên hạ). Đẩy `/topic/alerts` `ACKED` và ghi `audit_logs` action `ACK_ALERT` (`target_computer_id` = máy, details `CPU #5`). Hai người bấm cùng lúc: `UPDATE … WHERE acknowledged_at IS NULL` chỉ cho 1 người thắng → chỉ 1 sự kiện `ACKED` / 1 dòng audit; người kia nhận DTO đã có `acknowledgedBy` của người thắng.

### 8.3 `GET /api/v1/alert-rules` — ANY
```json
[ { "metric": "CPU", "thresholdPercent": 90.0, "durationSeconds": 60, "enabled": true },
  { "metric": "RAM", "thresholdPercent": 90.0, "durationSeconds": 60, "enabled": true },
  { "metric": "DISK", "thresholdPercent": 95.0, "durationSeconds": 0, "enabled": true } ]
```
Luôn theo thứ tự CPU, RAM, DISK.

### 8.4 `PUT /api/v1/alert-rules/{metric}` — ADMIN
```json
{ "thresholdPercent": 85, "durationSeconds": 60, "enabled": true }
```
→ 200 + rule đã lưu. `thresholdPercent` 50–100, `durationSeconds` 0–3600 → sai 400; trường bỏ trống (`null`/thiếu) = giữ giá trị cũ. `metric` không phải CPU/RAM/DISK (không phân biệt hoa/thường) → 404. Có hiệu lực ngay (Server nạp lại cache). `enabled: false` → đóng (`RESOLVED`) mọi cảnh báo `OPEN` của chỉ số đó. Ghi `audit_logs` action `UPDATE_ALERT_RULE` (details: `CPU: threshold=85%, duration=60s, enabled=true`).

---

## 9. SƠ ĐỒ PHÒNG MÁY (v1.6) — ROOM

### 9.1 `GET /api/v1/rooms/{roomId}/layout`
```json
{ "roomId": 1, "rows": 5, "cols": 8, "seats": [ { "computerId": 3, "row": 0, "col": 2 } ] }
```
`row`/`col` 0-based (hàng hiển thị A, B, C…; cột 1..N → ô `row=1,col=2` là "B3"). `seats` chỉ gồm máy đã xếp chỗ, sắp theo (row, col).

### 9.2 `PUT /api/v1/rooms/{roomId}/layout`
(v1.14: hạ tầng, **không** phải `TEACHING` – ADMIN vẫn sửa được.)
Body cùng dạng (không cần `roomId`) → **thay toàn bộ** sơ đồ: máy không có trong `seats` = chưa xếp chỗ. 400 `VALIDATION_ERROR` khi: `rows`/`cols` ngoài 1..20, ô ngoài lưới, 2 máy cùng ô, 1 máy 2 ô, máy không thuộc phòng. Lưu trong 1 transaction (xóa hết chỗ ngồi của phòng rồi đặt lại; unique index `uq_computers_seat`). Trả về sơ đồ mới; audit `UPDATE_LAYOUT` (`roomId=…, 5x8, seats=N`); đẩy `/topic/rooms/{roomId}/layout` (payload = sơ đồ mới). Chuyển máy sang phòng khác (`PUT /computers/{id}/room`) → chỗ ngồi của máy bị xóa.

---

## 10. CHẾ ĐỘ TẬP TRUNG – CHẶN ỨNG DỤNG (v1.6) — ROOM

### 10.1 `GET /api/v1/rooms/{roomId}/app-policy`
```json
{ "roomId": 1, "mode": "BLACKLIST", "processes": ["zalo.exe", "discord.exe"], "message": "Giờ thực hành: không chat",
  "updatedAt": "2026-11-20T08:00:00", "updatedByUsername": "teacher" }
```
Chưa từng cấu hình → `{"roomId":1,"mode":"OFF","processes":[],"message":null,"updatedAt":null,"updatedByUsername":null}`. Khi `mode = OFF` Server **giữ** danh sách cũ (để bật lại nhanh) nhưng gửi xuống Agent danh sách rỗng.

### 10.2 `PUT /api/v1/rooms/{roomId}/app-policy` — ROOM + TEACHING (v1.14)
Body `{ "mode": "OFF"|"BLACKLIST"|"WHITELIST", "processes": ["Zalo", "C:\\Games\\steam.exe", "notepad++"], "message": "..." }`.
Chuẩn hóa: trim → bỏ đường dẫn → chữ thường → thêm `.exe` nếu thiếu → khớp `^[a-z0-9._+ -]{1,60}\.exe$` (`docs/01` 0x0060; mục sai → 400 liệt kê tối đa 5 mục sai) → bỏ trùng (giữ thứ tự) → tối đa 200 (→ 400). `WHITELIST` với danh sách rỗng → 400. `message` ≤ 200 ký tự, rỗng → `null`. Lưu `app_policies` rồi gửi `APP_POLICY` (0x0060) tới mọi máy online của phòng (trong lock phòng). Trả DTO như 10.1; audit `APP_POLICY` (`roomId=…, mode=…, n=…`); đẩy `/topic/rooms/{roomId}/app-policy` (payload = DTO).
- Máy kết nối lại: `StateRestorer` gửi lại `APP_POLICY` nếu phòng **đã từng cấu hình** (kể cả `OFF` – để Agent bỏ chính sách cũ nếu giáo viên tắt trong lúc máy mất kết nối). Chuyển máy sang phòng chưa từng cấu hình → gửi `{"mode":"OFF"}`.

### 10.3 `GET /api/v1/rooms/{roomId}/app-blocks?limit=100`
Mới nhất trước, `limit` 1–500:
```json
[ { "id": 15, "computerId": 3, "computerName": "LAB01-PC03", "roomId": 1, "processName": "zalo.exe", "windowTitle": "Zalo",
    "action": "KILLED", "error": null, "createdAt": "2026-11-20T08:15:30.123" } ]
```
Nguồn: gói `APP_BLOCKED` (0x0061) – Server kiểm `processName` (regex như trên, đổi về chữ thường) và `action` ∈ `KILLED`/`FAILED` (sai → bỏ), cắt `windowTitle`/`error` còn 200 ký tự (rỗng → `null`), giới hạn **30 gói / máy / phút**, dùng giờ Server (`timestamp` của Agent chỉ để tham khảo), lưu `app_block_events` (giữ 30 ngày) và đẩy `/topic/app-blocks` (cùng DTO, header `lm-room-id`).

---

## 11. BUỔI HỌC, ĐIỂM DANH & BÁO CÁO (v1.6) — ROOM

**SessionDto** (dùng chung cho mọi endpoint dưới đây):
```json
{ "id": 5, "roomId": 1, "roomName": "Phòng Lab 302 - VKU", "title": "Thực hành Mạng – 20/11",
  "startedAt": "2026-11-20T07:30:00", "endedAt": null, "startedByUsername": "teacher", "endedByUsername": null,
  "durationMinutes": 45, "presentCount": 23, "onlineCount": 22, "totalComputers": 30 }
```
`durationMinutes` tính tới `endedAt` (hoặc hiện tại); `presentCount` = số máy có ít nhất 1 bản ghi điểm danh (gồm cả trễ); `onlineCount` = số máy đang online trong buổi (0 khi đã kết thúc); `totalComputers` = số máy hiện thuộc phòng.

- `POST /api/v1/rooms/{roomId}/sessions` — **TEACHING** (v1.14) — body `{"title":"..."}` (≤ 150 ký tự; rỗng → "Thực hành <tên phòng> – dd/MM") → **201** SessionDto. Phòng đang có buổi mở → 409 `INVALID_STATE`. Ghi điểm danh ngay cho mọi máy đang online của phòng. Audit `SESSION_START`.
- `POST /api/v1/sessions/{id}/end` — **TEACHING** (v1.14) → 200 SessionDto (đã kết thúc → 409 `INVALID_STATE`; buổi không tồn tại → 404; phòng của buổi không được phân công → 403). Đóng mọi interval đang mở. Audit `SESSION_END`.
- `GET /api/v1/rooms/{roomId}/sessions?limit=20` → mảng SessionDto, mới nhất trước (`limit` 1–200).
- `GET /api/v1/rooms/{roomId}/sessions/active` → 200 SessionDto, hoặc **204** (không body) nếu phòng không có buổi mở.
- Buổi mở quá 12 giờ → Server tự kết thúc ở `startedAt + 12h` (`SESSION_END … AUTO`).

**Điểm danh (tự động):** máy handshake thành công (hoặc được chuyển vào phòng) khi phòng có buổi mở → bản ghi (buổi, máy, `windowsUser`) mở interval; máy ngắt kết nối / đổi phòng / buổi kết thúc → cộng dồn thời gian online. Đổi tài khoản Windows = bản ghi mới. Server khởi động lại: buổi vẫn mở, interval cũ đóng ở `last_seen` (heartbeat cập nhật ≤ 60 s/lần).

### 11.1 `GET /api/v1/sessions/{id}/report`
```json
{ "session": { ...SessionDto... },
  "summary": { "totalComputers": 30, "present": 23, "absent": 7, "late": 2, "alerts": 1, "violations": 0, "appBlocks": 4, "commands": 12 },
  "attendance": [ { "computerId": 3, "computerName": "LAB01-PC03", "ipAddress": "192.168.1.103", "seat": "B3", "windowsUser": "sv102220001",
                    "status": "PRESENT", "firstSeen": "2026-11-20T07:31:02", "lastSeen": "2026-11-20T09:00:00", "onlineMinutes": 88, "online": false } ],
  "alerts": [ { "time": "...", "computerName": "LAB01-PC03", "metric": "CPU", "value": 97.50, "status": "RESOLVED" } ],
  "violations": [ { "time": "...", "computerName": "LAB01-PC03", "examTitle": "Kiểm tra 15p", "type": "FOCUS_LOST", "detail": "..." } ],
  "appBlocks": [ { "time": "...", "computerName": "LAB01-PC03", "processName": "zalo.exe", "windowTitle": "Zalo", "action": "KILLED" } ],
  "commands": [ { "time": "...", "username": "teacher", "action": "LOCK_SCREEN", "target": "LAB01-PC03", "details": "..." } ] }
```
- `attendance`: 1 dòng / bản ghi (máy đổi tài khoản Windows → nhiều dòng) + 1 dòng `ABSENT` cho mỗi máy của phòng không có bản ghi (`windowsUser`, `firstSeen`, `lastSeen` = `null`, `onlineMinutes` = 0). `status` = `LATE` nếu `firstSeen` > `startedAt` + 15 phút, ngược lại `PRESENT`. `seat` dạng "B3" (null nếu chưa xếp chỗ). `online` = đang online trong buổi đang mở. Sắp theo tên máy.
- `summary.present` = số máy có bản ghi (gồm cả trễ); `late` = số máy có lần vào **sớm nhất** trễ; `absent` = số dòng `ABSENT`.
- `alerts` (`resource_alerts` bắt đầu trong buổi, máy của phòng), `violations` (`exam_violations` của ca thi thuộc phòng), `appBlocks` (`app_block_events` của phòng), `commands` (`audit_logs` nhắm vào máy của phòng, hoặc thao tác cấp phòng có `roomId=<id>` trong details – `target` = "Cả phòng"; bỏ `LOGIN`, `ROOM_ACCESS_DENIED`, `CHANGE_PASSWORD`; `username` = "Hệ thống" nếu tự động). Khoảng thời gian [`startedAt`, `endedAt` hoặc hiện tại], cũ trước; mỗi danh sách ≤ 2000 dòng.

---

### 11.2 `PUT /api/v1/sessions/{id}/attendance` — ROOM + TEACHING (v1.7 – sửa tay điểm danh; TEACHING từ v1.14)
Body `{ "computerId": 3, "windowsUser": "sv01" | null, "status": "PRESENT"|"LATE"|"ABSENT"|"EXCUSED"|"AUTO", "note": "Xin nghỉ qua mail" }` → 200 **Report mới** (như 11.1).
- Dòng phải có trong báo cáo: bản ghi (máy, tài khoản Windows) của buổi, hoặc dòng "Vắng" tự động (`windowsUser` null/"" – máy thuộc phòng, không có bản ghi). Sai → 400; `status` lạ → 400; `note` > 200 ký tự → 400. Buổi không tồn tại → 404; phòng không được phân công → 403. Áp dụng cả buổi đang mở lẫn đã kết thúc.
- `AUTO` (hoặc thiếu) = bỏ sửa tay. Lưu bảng `attendance_overrides` (mọi tài khoản / mọi máy Admin thấy giống nhau). Audit `EDIT_ATTENDANCE` (`target_computer_id` = máy, details `session=#9, user=sv01, ABSENT -> EXCUSED, note=…` – trạng thái trước là trạng thái thật, kể cả tự động).
- Báo cáo áp trạng thái cuối: `AttendanceRow.status` = trạng thái cuối, thêm `autoStatus` (tự tính), `overridden`, `note`, `overriddenBy` (username), `overriddenAt`. `summary` đếm **theo máy** từ trạng thái cuối: `present` = máy có ≥ 1 dòng PRESENT/LATE; `late` = máy có mặt mà không dòng nào PRESENT; `excused` (mới) = máy không có mặt nhưng có dòng EXCUSED; `absent` = phần còn lại. `SessionDto.presentCount` (danh sách buổi, `/topic/rooms/{id}/session`) cũng tính theo sửa tay. Buổi đang mở → đẩy lại `/topic/rooms/{id}/session`.

## 12. HẸN GIỜ TỰ ĐỘNG (v1.6)

Quyền: ROOM theo `roomId` của lịch; **tạo / sửa / xóa / chạy ngay lịch `SHUTDOWN` chỉ ADMIN** (403 `FORBIDDEN`). **v1.14 (`TEACHING`):** lịch có hành động giảng dạy (`START_EXAM`, `END_EXAM`, `START_SESSION`, `END_SESSION`, `FOCUS_ON`, `FOCUS_OFF`) – ADMIN **không** được tạo, sửa (kể cả bật/tắt nhanh, kể cả đổi lịch khác thành hành động giảng dạy) hay chạy ngay → 403 `FORBIDDEN` với message của `TEACHING`; ADMIN vẫn xem và **xóa** được (dọn dẹp lịch không còn chạy được). Giờ là giờ địa phương theo `labmaster.timezone` (mặc định `Asia/Ho_Chi_Minh`).

**ScheduleDto:**
```json
{ "id": 3, "roomId": 1, "name": "Bật máy đầu giờ", "action": "WAKE_ON_LAN", "daysOfWeek": [1,2,3,4,5], "runDate": null,
  "runTime": "06:45", "examId": null, "examTitle": null, "params": null, "enabled": true,
  "nextRunAt": "2026-11-23T06:45:00", "lastRunAt": "2026-11-20T06:45:12", "lastResult": "Đã gửi Wake-on-LAN 28 máy, 2 máy đã bật",
  "createdByUsername": "admin", "createdAt": "2026-11-19T10:00:00" }
```
- `action` ∈ `WAKE_ON_LAN`, `SHUTDOWN`, `LOCK_SCREEN`, `UNLOCK_SCREEN`, `START_EXAM`, `END_EXAM`, `START_SESSION`, `END_SESSION`, `FOCUS_ON`, `FOCUS_OFF`.
- `daysOfWeek`: 1 = T2 … 7 = CN (lặp hằng tuần; Server lưu bitmask) **hoặc** `runDate` `"yyyy-MM-dd"` (một lần) – đúng một trong hai. `runTime` `"HH:mm"`.
- `params`: `LOCK_SCREEN` `{"message"}` (≤ 200, tùy chọn); `START_SESSION` `{"title"}` (≤ 150, tùy chọn); `FOCUS_ON` `{"mode":"BLACKLIST"|"WHITELIST","processes":[…],"message"}` (chuẩn hóa như 10.2, `mode` khác 2 giá trị này → 400). Hành động khác → `null` (Server bỏ qua `params` gửi lên).
- `examId`: bắt buộc với `START_EXAM`/`END_EXAM`, ca thi phải thuộc cùng phòng; hành động khác → `null`.
- `nextRunAt`: lần chạy kế tiếp (null nếu lịch tắt / lịch một lần đã chạy hoặc bỏ lỡ).

Endpoint:
- `GET /api/v1/schedules?roomId=1` → mảng ScheduleDto (có `roomId` → kiểm phân công; không có → mọi lịch của các phòng được phân công).
- `POST /api/v1/schedules` body `{roomId, name, action, daysOfWeek | runDate, runTime, examId, params, enabled}` → **201**. Validate: `name` 1–100; đúng một kiểu lặp; `daysOfWeek` ⊂ 1..7; lịch một lần phải ở tương lai; ca thi thuộc phòng; `params` hợp lệ → sai = 400.
- `PUT /api/v1/schedules/{id}` → thay toàn bộ (cùng body; `enabled` thiếu = giữ nguyên). Bật/tắt nhanh = gửi lại DTO với `enabled` mới.
- `DELETE /api/v1/schedules/{id}` → 204.
- `POST /api/v1/schedules/{id}/run-now` → 200 ScheduleDto: chạy ngay **nhân danh người bấm**, ghi `lastRunAt`/`lastResult`, không đổi lịch.

**Cách chạy (`ScheduleService.tick`, mỗi 20 s):** mốc đến hạn gần nhất ≤ hiện tại mà chưa chạy → trễ ≤ 5 phút thì chạy; trễ hơn (Server tắt / vừa bật lại) → **không chạy bù**, `lastResult = "Bỏ lỡ lúc HH:mm (máy chủ không chạy)"`. Lịch một lần đã chạy / bỏ lỡ → `enabled=false`. Mốc trước lúc tạo / sửa lịch không chạy bù. Chạy nhân danh người tạo, **kiểm lại quyền lúc chạy** (người tạo đã bị xóa / không còn được phân công phòng / `SHUTDOWN` mà không còn là ADMIN / v1.14: hành động giảng dạy mà người tạo **nay là ADMIN** → không chạy, `lastResult` nêu lý do, vd. `"Không chạy: Quản trị viên chỉ giám sát – thao tác giảng dạy do giảng viên thực hiện (admin là quản trị viên)"`). Mục tiêu = mọi máy của phòng: `WAKE_ON_LAN` → máy offline; `SHUTDOWN` → máy online (bỏ qua máy đang thi); `LOCK_SCREEN`/`UNLOCK_SCREEN` → mọi máy (máy offline được lưu ý định khóa/mở như lệnh tay, áp dụng khi kết nối lại). Lỗi trạng thái (vd. ca thi không còn `DRAFT`, phòng đã có buổi học) → `lastResult = "Không chạy: <lý do>"`. Audit: dòng của lệnh như bình thường (người tạo, details thêm `schedule=#id`) + `SCHEDULE_RUN`; tạo/sửa/xóa: `CREATE_SCHEDULE` / `UPDATE_SCHEDULE` / `DELETE_SCHEDULE`. Sau mỗi lần chạy / tạo / sửa / xóa đẩy `/topic/schedules`.

---

## 13. MÔI TRƯỜNG SỬ DỤNG – BỘ TỪ HIỂN THỊ (v1.7)
Hệ thống không cố định "giảng viên / sinh viên": cơ chế vận hành giống nhau, chỉ cách gọi thay đổi theo nơi dùng. Bộ từ gồm `manager` (người điều khiển các máy), `user` (người dùng máy trạm), `session` (phiên có điểm danh), `exam` (bài trắc nghiệm có Kiosk), `userCode` (mã người làm bài). Mã nguồn / API / CSDL **giữ tên cũ** (`ROLE_TEACHER`, `/sessions`, `/exams`…). Lưu ở bảng `system_settings` key `terminology`.

| preset | manager | user | session | exam | userCode |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `GENERAL` (mặc định) | người quản lý | người dùng | phiên làm việc | bài kiểm tra | mã người dùng |
| `EDUCATION` | giảng viên | sinh viên | buổi học | ca thi | mã sinh viên |
| `ENTERPRISE` | quản lý | nhân viên | ca làm việc | bài kiểm tra | mã nhân viên |
| `CUSTOM` | 5 tên do quản trị viên đặt (1–40 ký tự, chữ cái đầu lưu thường) |

### 13.1 `GET /api/v1/system/terminology` — ANY
→ `{ "preset": "EDUCATION", "manager": "giảng viên", "user": "sinh viên", "session": "buổi học", "exam": "ca thi", "userCode": "mã sinh viên" }`. Admin App gọi khi đăng nhập và mỗi lần kết nối lại realtime.

### 13.3 `GET /api/v1/system/health` — ANY (FT-13, v1.20)
→ `{ "db": "UP" | "DOWN" | "UNKNOWN", "dbLatencyMs": 42 }` – chạy `SELECT 1` (hết giờ 5 s) và đo thời gian. Admin App hỏi 30 s/lần khi realtime đang nối; `DOWN` hoặc ≥ 1500 ms → dòng báo dưới thanh đầu trang. Server cũ (404) → app bỏ qua.

### 13.2 `PUT /api/v1/system/terminology` — ADMIN
Body `{ "preset": "ENTERPRISE" }` (bộ có sẵn – các trường khác bị bỏ qua) hoặc `{ "preset": "CUSTOM", "manager": "…", "user": "…", "session": "…", "exam": "…", "userCode": "…" }`. Sai → 400; không phải ADMIN → 403. Thành công: lưu DB, audit `UPDATE_TERMINOLOGY`, gửi `0x0070 SET_TERMS` tới mọi máy đang kết nối (`docs/01`), trả bộ đã lưu. Thông báo lỗi / kết quả của Server (vd. "Phòng đang có buổi học khác", "Đã bắt đầu ca thi: gửi đề…") cũng dùng bộ từ hiện hành.

## 14. DANH SÁCH LỚP, MÃ PHÒNG & PHÒNG CHỜ (v1.8)

Luồng: giáo viên tạo **lớp** + nhập danh sách (mã, họ tên) → đưa **mã kích hoạt lớp** cho người dùng → người dùng mở cửa sổ "Vào buổi" trên máy trạm, kích hoạt lần đầu (mã + mã kích hoạt + tự đặt PIN 4–6 số) → các buổi sau chỉ cần **mã + PIN**. Giáo viên bắt đầu buổi (chọn lớp, tùy chọn) → hệ thống sinh **mã phòng** 6 ký tự (hiển thị `K7M-2QX`, hết hạn khi buổi kết thúc). Người có trong danh sách lớp vào thẳng; người ngoài danh sách / vào bằng mã phòng chờ ở **phòng chờ** để giáo viên Cho vào / Từ chối. Giao thức máy trạm: `docs/01` `0x0080`–`0x0082`.

Quyền với lớp: ADMIN mọi lớp; TEACHER chỉ lớp mình tạo (`owner_id`) – lớp của người khác → 404. Quyền với buổi / người vào buổi: ROOM (phòng của buổi). **v1.14:** mọi `POST`/`PUT`/`DELETE` ở Mục 14 là **`TEACHING`** – ADMIN chỉ đọc (`GET`) lớp, danh sách lớp, người vào buổi.

### 14.1 Lớp
- `GET /api/v1/classes` — ANY → `[ClassDto]`, sắp theo tên.
  `ClassDto = { id, name, activationCode: "ABCD-EFGH", ownerUsername, studentCount, activatedCount, createdAt }`
- `POST /api/v1/classes` `{ "name": "DACS4 – Nhóm 1" }` → 201 `ClassDto` (mã kích hoạt tự sinh). Tên 1–100 ký tự.
- `PUT /api/v1/classes/{id}` `{ "name": "…" }` → `ClassDto`.
- `DELETE /api/v1/classes/{id}` → 204. Xóa cả danh sách; buổi cũ giữ nguyên (`class_id` → NULL), người vào buổi giữ mã + họ tên.
- `POST /api/v1/classes/{id}/activation-code` → `ClassDto` với mã mới (mã cũ hết dùng; PIN đã đặt vẫn giữ).
- Audit: `CLASS_CREATE`, `CLASS_UPDATE`, `CLASS_DELETE`, `CLASS_CODE_ROTATE` (details `class=#3 "DACS4 – Nhóm 1"`).

### 14.2 Danh sách lớp
- `GET /api/v1/classes/{id}/students` → `[StudentDto]` sắp theo mã. `StudentDto = { id, studentCode, fullName, activated, activatedAt }` (**không** bao giờ trả PIN / hash).
- `POST /api/v1/classes/{id}/students` `{ "studentCode": "2251220001", "fullName": "Nguyễn Văn An" }` → 201 `StudentDto`. Mã trùng trong lớp → 409 `DUPLICATE`.
- `POST /api/v1/classes/{id}/students/import` `{ "rows": [{ "studentCode": "…", "fullName": "…" }], "replace": false }` → `{ "added": 30, "updated": 2, "removed": 0, "skipped": [{ "row": 5, "studentCode": "x y", "reason": "Mã chỉ gồm chữ, số, . _ -" }] }`.
  - Tối đa 1000 dòng / lần. Mã: 1–20 ký tự `[A-Za-z0-9._-]`, lưu chữ hoa; họ tên 1–100 ký tự. Dòng sai → `skipped` (không làm hỏng cả lô). Mã đã có → cập nhật họ tên (`updated`, giữ PIN). Mã lặp trong cùng file → dòng sau bị bỏ qua.
  - `replace: true` → xóa người không có trong file (`removed`).
  - Audit `CLASS_IMPORT` (`class=#3, added=30, updated=2, removed=0, skipped=1`).
- `DELETE /api/v1/classes/{id}/students/{studentId}` → 204.
- `POST /api/v1/classes/{id}/students/{studentId}/reset-pin` → `StudentDto` (`activated: false`; người dùng kích hoạt lại bằng mã kích hoạt lớp). Audit `STUDENT_RESET_PIN`.

### 14.3 Buổi học gắn lớp + mã phòng
- `POST /api/v1/rooms/{roomId}/sessions` (Mục 11) nhận thêm `classId` (tùy chọn): `{ "title": "…", "classId": 3 }`. Lớp không tồn tại / không được phép → 404.
- `SessionDto` thêm `classId`, `className`, `roomCode` (`"K7M-2QX"` khi buổi đang mở; `null` khi đã kết thúc – mã hết hạn), `participantCount` (đã vào), `pendingCount` (đang chờ), `rosterCount` (số người trong danh sách lớp; 0 nếu không gắn lớp).
- Mã phòng: 6 ký tự từ bảng `23456789ABCDEFGHJKMNPQRSTUVWXYZ` (bỏ 0/O/1/I/L dễ nhầm), duy nhất trong các buổi đang mở, lưu không có dấu `-`.
- `POST /api/v1/sessions/{id}/room-code` — ROOM → `SessionDto` với mã mới (buổi đã kết thúc → 409). Audit `ROOM_CODE_ROTATE`.

### 14.4 Người vào buổi / Phòng chờ
- `GET /api/v1/sessions/{id}/participants` — ROOM → `[ParticipantDto]` (PENDING trước, rồi theo giờ vào).
  `ParticipantDto = { id, studentCode, fullName, status: "PENDING"|"ADMITTED"|"REJECTED", inRoster, verified, computerId, computerName, joinedAt, admittedAt, decidedBy, leftAt }`
- `POST /api/v1/sessions/{id}/participants/{pid}/admit` → `[ParticipantDto]`. Áp dụng cho PENDING hoặc REJECTED (buổi đang mở; khác → 409). Máy của người đó nhận `STUDENT_STATUS` `ADMITTED`. Audit `PARTICIPANT_ADMIT` (`target_computer_id` = máy, details `session=#12, 2251220001 Nguyễn Văn An`).
- `POST /api/v1/sessions/{id}/participants/{pid}/reject` → `[ParticipantDto]`. Áp dụng cho PENDING hoặc ADMITTED. Máy nhận `REJECTED`. Audit `PARTICIPANT_REJECT`.
- Buổi kết thúc → mọi người còn ở máy được đặt `left_at = ended_at`; máy trong phòng nhận `STUDENT_STATUS` với `session: null`.
- Kích hoạt từ máy trạm: audit `STUDENT_ACTIVATE` (user null, `target_computer_id` = máy, details `class=#3, 2251220001`).

### 14.5 Báo cáo cuối buổi (bổ sung Mục 11.1)
`Report` thêm `roster` (`null` khi buổi không gắn lớp và không có ai vào buổi):
```json
{ "summary": { "total": 32, "present": 28, "late": 3, "absent": 4, "guests": 1, "pending": 0, "rejected": 0 },
  "rows": [ { "studentCode": "2251220001", "fullName": "Nguyễn Văn An", "inRoster": true, "verified": true,
              "status": "PRESENT", "computerName": "LAB01-PC07", "joinedAt": "…", "admittedAt": "…", "leftAt": null } ] }
```
- Một dòng cho mỗi người trong danh sách lớp + mỗi người vào buổi không có trong danh sách (khách).
- `status`: `PRESENT` / `LATE` (đã vào, `admitted_at` sau giờ bắt đầu + 15 phút) / `ABSENT` (trong danh sách, không vào) / `PENDING` / `REJECTED`.
- `summary.total` = số người trong danh sách lớp; `present` (gồm trễ), `late`, `absent` chỉ tính người trong danh sách; `guests` = khách đã được cho vào; `pending`, `rejected` = mọi người ở trạng thái đó.

## 15. BÀI TẬP THỰC HÀNH – PHÁT & THU BÀI (v1.10) — ROOM

Giảng viên chọn **thư mục** (hoặc 1 file `.zip`) trên máy mình → Server lưu thành 1 file đề `.zip` → bấm **Phát đề** kèm thời gian làm bài → mọi máy của phòng tự tải về `Desktop\BaiTap\<Tên bài>` và hiện đồng hồ đếm ngược. **Hết giờ không tự thu**: máy chỉ báo "Đã hết giờ – chờ giảng viên thu bài" (vẫn sửa được); giảng viên bấm **Thu bài** → mọi máy nén thư mục và nộp về Server; bài nộp đặt tên `[MaSV]_[HoTen]_[TenBai].zip`, ghi số phút trễ so với hạn. Giao thức: `docs/01` `0x0090`–`0x0093`. Bảng: `docs/02` Mục 4.

### 15.1 Tạo bài tập — `POST /api/v1/workspaces` (multipart/form-data) — TEACHING (v1.14)
Trường: `roomId`, `title` (1–100 ký tự), `durationMinutes` (1–600), và **một trong hai**:
- `archive` = 1 file `.zip` (≤ 50 MB); hoặc
- nhiều phần `files` (tên phần = đường dẫn tương đối dùng `/`, ví dụ `src/main.cpp`; ≤ 2 000 file, tổng ≤ 50 MB) → Server tự nén thành `.zip`.

Server kiểm: zip đọc được, mọi mục có đường dẫn tương đối hợp lệ (không `..`, không tuyệt đối), giải nén ≤ 200 MB / 5 000 mục; không có file nào → 400. → `201 {"id":5,"status":"DRAFT"}`. Phòng không tồn tại → 400; không được phân công → 403. Ghi audit `WORKSPACE_CREATE`.

### 15.2 Danh sách — `GET /api/v1/workspaces?roomId=1`
`[{id, roomId, title, folderName, durationMinutes, status, fileName, fileSize, fileCount, createdAt, startedAt, deadlineAt, collectRequestedAt, closedAt, createdBy, counts:{total, ready, submitted, failed}, gradingEnabled, createdByUsername}]` – v1.18: `createdByUsername` = tên đăng nhập của `createdBy` (`null` khi tài khoản đã xóa; cả ở 15.3) – mới nhất trước, chỉ phòng được phân công (thiếu `roomId` = mọi phòng được phép). v1.16: `gradingEnabled` = bài tập có cấu hình chấm tự động (Mục 20).

### 15.3 Chi tiết — `GET /api/v1/workspaces/{id}`
Như 15.2 + `serverNow` + `rows`: mỗi máy **hiện thuộc phòng** và mỗi máy đã có dòng `workspace_submissions`:
```json
{ "computerId": 12, "computerName": "LAB01-PC12", "online": true, "state": "SUBMITTED", "detail": null,
  "studentCode": "2251220001", "studentName": "Nguyễn Văn An", "downloadedAt": "...", "submittedAt": "...",
  "lateSeconds": 125, "fileSize": 40211, "fileCount": 7, "fileName": "2251220001_Nguyen Van An_Lab 3 - Danh sach lien ket.zip" }
```
`state` = `null` khi chưa phát tới máy (máy offline lúc phát). `fileName` chỉ có khi đã nộp.

v1.16: chi tiết thêm `gradingEnabled` (như 15.2); mỗi dòng thêm `grade: {status, score, finalScore, maxScore, passed, total}` hoặc `null` (chưa có kết quả chấm – Mục 20.4). Dòng trong sự kiện `/topic/workspaces/{id}/progress` cùng cấu trúc.

### 15.4 Điều hành — TEACHING (v1.14, mọi dòng trong bảng)
| Method | Đường dẫn | Kết quả |
| :--- | :--- | :--- |
| POST | `/api/v1/workspaces/{id}/start` | DRAFT → RUNNING: `started_at = now`, `deadline_at = now + durationMinutes`; gửi `WORKSPACE_START` tới mọi máy **online** của phòng (máy offline nhận khi kết nối lại). Phòng đã có bài RUNNING/COLLECTING → 409. → `{dispatched, skippedOffline:[ids]}` |
| POST | `/api/v1/workspaces/{id}/extend` body `{"minutes":10}` | Chỉ RUNNING/COLLECTING; 1–240 phút; `deadline_at += minutes`, `duration_minutes += minutes` (≤ 600); gửi lại `WORKSPACE_START` (Agent chỉ cập nhật đồng hồ). → chi tiết |
| POST | `/api/v1/workspaces/{id}/collect` | RUNNING/COLLECTING → COLLECTING; `collect_requested_at = now`; gửi `WORKSPACE_COLLECT` tới mọi máy online **chưa nộp** (bấm lại = **Thu lại** các máy còn thiếu / lỗi). Body tùy chọn `{"computerIds":[12]}` = chỉ thu lại các máy đó (kể cả đã nộp). → `{dispatched, skippedOffline}` |
| POST | `/api/v1/workspaces/{id}/close` | RUNNING/COLLECTING → CLOSED; gửi `WORKSPACE_END` tới mọi máy online của phòng. Bài nộp đến sau đó → 409 |
| DELETE | `/api/v1/workspaces/{id}` | Chỉ DRAFT / CLOSED → xóa dòng + thư mục file; ngược lại 409. → 204 |

Mọi thao tác ghi audit (`WORKSPACE_START`, `WORKSPACE_EXTEND`, `WORKSPACE_COLLECT`, `WORKSPACE_CLOSE`, `WORKSPACE_DELETE`; `details` = `workspaceId=5, roomId=1, …`) và đẩy `/topic/workspaces/{id}/progress`.

### 15.5 Tải file (giảng viên)
- `GET /api/v1/workspaces/{id}/starter` → file đề `.zip`.
- `GET /api/v1/workspaces/{id}/submissions/{computerId}` → bài nộp của máy (`Content-Disposition` = tên `[MaSV]_[HoTen]_[TenBai].zip`).
- `GET /api/v1/workspaces/{id}/submissions.zip` → 1 file zip chứa mọi bài đã nộp (đặt tên như trên, trùng tên thêm `_<TênMáy>`) + `DanhSach.csv` (UTF-8 BOM: Máy, Mã, Họ tên, Trạng thái, Nộp lúc, Trễ (phút), Số file, Dung lượng; v1.16 thêm: Điểm máy chấm, Điểm cuối, Số test đạt – dạng `3/5`; trống khi chưa chấm).

Tên file: `MaSV`, `HoTen`, `TenBai` bỏ dấu tiếng Việt, ký tự ngoài `[A-Za-z0-9 ._-]` → `_`, mỗi phần ≤ 40 ký tự; mã trống → `UNKNOWN`, họ tên trống → tên máy.

### 15.6 Endpoint cho Agent (không JWT – xác thực bằng `token`, `docs/01` `0x0090`)
- `GET /api/v1/agent/workspaces/{id}/starter?computerId=&token=` → file đề. Chỉ khi bài RUNNING/COLLECTING và máy **đang thuộc phòng** của bài; token sai → 403. Lần tải đầu ghi `downloaded_at`.
- `POST /api/v1/agent/workspaces/{id}/submission?computerId=&token=` body `application/zip` (≤ 50 MB; quá → 413), header `X-Student-Code`, `X-Student-Name` (mã hóa URL). Chỉ khi COLLECTING **hoặc** RUNNING (nộp sớm không có – Agent chỉ nộp khi được thu) → `{"status":"ACCEPTED","lateSeconds":125}`; CLOSED/DRAFT → 409. Zip phải đọc được (≤ 5 000 mục). Mã / họ tên: header không trống → dùng; trống → lấy người đang ở máy trong buổi học (`session_participants` ADMITTED, `left_at` NULL); vẫn không có → `UNKNOWN` / tên máy. Lưu ghi đè `<id>/submissions/<computerId>.zip`.
- Hai endpoint này nằm ngoài JWT (`permitAll`) nhưng **chỉ** nhận đúng `token`; giới hạn kích thước đọc theo luồng (không đọc cả body vào bộ nhớ).
- v1.16: mỗi lần bài nộp được lưu và bài tập có `grading_config` → Server xếp hàng chấm tự động (Mục 20); lỗi xếp hàng **không** làm hỏng việc nộp bài.

---

## 16. TIN NHẮN 2 CHIỀU & GIƠ TAY (v1.11) — ROOM

Giảng viên nhắn máy (đã có: `POST /api/v1/computers/commands` `SEND_MESSAGE`, Mục 2.3); **v1.11 lưu lại mọi tin** vào bảng `messages` (1 dòng / máy nhận, cùng `message_id`) và người dùng trên máy trạm **trả lời / nhắn giảng viên** (`docs/01` `0x0037`) và **giơ tay** khi cần hỗ trợ (`0x0038`/`0x0039`). Tin và giơ tay gắn với buổi học đang mở của phòng (`session_id`).

**v1.22 – hai hội thoại tách biệt theo người nhận** (cột `messages.audience`): **TEACHER** = người dùng ↔ giảng viên (mọi tin trước v1.22), **ADMIN** = người dùng ↔ quản trị viên. Tin của người gửi là ADMIN (16.3 hoặc `SEND_MESSAGE`) → `audience = ADMIN`, gói `SHOW_MESSAGE` có `"audience":"ADMIN"`; người dùng chọn **"Nhắn quản trị viên…"** trên khay → `STUDENT_MESSAGE` có `"to":"ADMIN"` (`docs/01`). Giảng viên chỉ đọc / trả lời / đánh dấu đã đọc hội thoại TEACHER; quản trị viên chỉ hội thoại ADMIN. Báo cáo buổi (16.5) chỉ đếm hội thoại TEACHER. Server tự thêm cột khi khởi động (`server/src/main/resources/db/upgrade.sql`, chạy tay: `db/migrations/v1_22_message_audience.sql`).

### 16.1 `GET /api/v1/rooms/{roomId}/messages?computerId=&sessionId=&before=&limit=100`
Tin nhắn của phòng, **cũ → mới** (lấy `limit` 1–500 tin mới nhất trước mốc `before` – id). Lọc `computerId` (hội thoại 1 máy) / `sessionId` (trong buổi). v1.22: chỉ hội thoại của người gọi (ADMIN → `audience = ADMIN`, TEACHER → `TEACHER`); mỗi dòng có thêm `"audience"`.
```json
[ { "id": 912, "roomId": 1, "computerId": 12, "computerName": "LAB01-PC12", "sessionId": 40, "direction": "STUDENT",
    "messageId": null, "replyTo": "m-0a1b2c3d4e5f", "senderName": null, "studentCode": "2251220001", "studentName": "Nguyễn Văn An",
    "level": null, "body": "Thầy ơi em không chạy được file main.cpp", "readAt": null, "createdAt": "2026-11-29T09:12:03" } ]
```
`readAt`: tin TEACHER = lúc máy bấm "Đã hiểu"; tin STUDENT = lúc giảng viên đánh dấu đã đọc (16.2).

### 16.2 `POST /api/v1/rooms/{roomId}/messages/read` body `{"computerId":12}` (hoặc `{}` = cả phòng) — ROOM (v1.22; v1.14–v1.21: TEACHING)
Đánh dấu mọi tin STUDENT chưa đọc (của máy / phòng) **trong hội thoại của người gọi** là đã đọc → `{"updated": 3}`. Đẩy sự kiện `READ`.

### 16.3 `POST /api/v1/computers/{id}/messages` body `{"body":"…","level":"INFO","replyTo":"…"}` — trả lời 1 máy — ROOM (v1.22: ADMIN trả lời trong hội thoại ADMIN; v1.14–v1.21: TEACHING)
Như `SEND_MESSAGE` cho đúng 1 máy (1–500 ký tự; máy offline → 409 `COMPUTER_OFFLINE`; được gửi cả khi máy `IN_EXAM`). → `{"messageId":"m-…"}`. Ghi audit `SEND_MESSAGE`.

### 16.4 Giơ tay
- `GET /api/v1/rooms/{roomId}/hands` → hàng chờ đang mở, cũ → mới: `[{computerId, computerName, studentCode, studentName, note, raisedAt, position}]`.
- `POST /api/v1/computers/{id}/hand/lower` — **TEACHING** (v1.14) → giảng viên hạ tay (đã hỗ trợ): `lowered_reason = TEACHER`, `lowered_by`; gửi `HAND_STATE` cho máy đó và cập nhật `position` cho các máy còn lại. Máy không giơ tay → 204 (idempotent).
- `POST /api/v1/rooms/{roomId}/hands/lower-all` — **TEACHING** (v1.14) → hạ hết.
- Tự hạ: máy offline quá 10 s (`OFFLINE`), buổi học kết thúc (`SESSION_END`), máy vào thi (`SELF`).

### 16.5 Thống kê trong báo cáo buổi (bổ sung Mục 11.1)
`report.communication = {"teacherMessages": 12, "studentMessages": 7, "handRaises": 4, "avgHandWaitSeconds": 95}` (tin TEACHER đếm theo `message_id`, không theo số máy). Admin App có tab **Hội thoại** đọc 16.1 với `sessionId`.

---

## 17. GIÁM SÁT CHUYÊN SÂU & ĐIỀU KHIỂN NÂNG CAO (v1.12) — ROOM

### 17.1 Ứng dụng đang dùng & thời gian rảnh (realtime)
- `ComputerDto` (Mục 2) thêm `activeApp: {process, title} | null` và `idleSeconds: number | null` (giá trị mới nhất trong bộ nhớ Server, `null` khi máy offline hoặc Agent cũ).
- Sự kiện `/topic/computers/metrics` thêm 2 trường trên (2 s/lần).
- **v1.22:** `ComputerDto` + sự kiện metrics thêm `openApps: [{process, title}]` (≤ 20, mọi cửa sổ ứng dụng đang mở trên màn hình, phía trước đầu tiên – `docs/01` 0x0003). Thiếu trường (Agent / Server cũ) = không biết → Admin dùng `activeApp`. Chỉ giữ trong bộ nhớ, không ghi DB.

### 17.2 Dòng thời gian 1 máy — `GET /api/v1/computers/{id}/timeline?from=&to=&sessionId=`
Mặc định hôm nay (00:00 → bây giờ); có `sessionId` → khoảng thời gian của buổi đó. Khoảng tối đa 7 ngày.
```json
{ "computerId": 12, "computerName": "LAB01-PC12", "from": "2026-11-29T07:00:00", "to": "2026-11-29T09:30:00",
  "events": [ { "type": "USB_IN", "severity": "WARN", "detail": "STORAGE · SanDisk Cruzer Blade", "at": "2026-11-29T08:12:40" } ],
  "apps": [ { "process": "Code.exe", "title": "main.cpp - Visual Studio Code", "startedAt": "…", "endedAt": "…", "seconds": 1260 } ],
  "summary": { "onlineSeconds": 8400, "idleSeconds": 900, "topApps": [ { "process": "Code.exe", "seconds": 5200 } ], "usbCount": 1, "violations": 0 } }
```
`events` cũ → mới (≤ 2 000); `apps` = các đoạn giao khoảng thời gian (đoạn đang mở tính tới bây giờ); `topApps` tối đa 10.

### 17.3 Thiết bị USB của phòng — `GET /api/v1/rooms/{roomId}/usb-events?limit=100`
`[{computerId, computerName, action, deviceClass, name, severity, at}]` mới nhất trước (đọc `activity_events` USB_IN/USB_OUT).
- Sự kiện `/topic/computers/events` thêm `type: "USB"` → `{computerId, roomId, computerName, action, deviceClass, name, severity, at}`. Admin bật thông báo cho `severity` ≠ `INFO`.
- Đang thi: Server nhận `EXAM_VIOLATION` `USB_DEVICE` như các vi phạm khác (còi đỏ).

### 17.4 Điều khiển: chọn màn hình & clipboard (STOMP, chỉ phiên đang mở Remote của chính `clientId` + user – như `/input`)
| SEND tới | Body | Tác dụng |
| :--- | :--- | :--- |
| `/app/remote/{id}/monitor` | `{"index":1}` | Server gửi `REMOTE_MONITOR` |
| `/app/remote/{id}/clipboard` | `{"text":"…"}` (≤ 65 536 ký tự; Admin còn giữ thân JSON ≤ 60 000 byte UTF-8 để chạy được cả với Server cũ có giới hạn khung vào 64 KB – v1.12 nâng giới hạn lên 512 KB) | Server gửi `CLIPBOARD_SET` (máy `IN_EXAM` → bỏ qua) |
| `/app/remote/{id}/clipboard-get` | `{}` | Server gửi `CLIPBOARD_GET` (requestId do Server sinh) |
| `/app/remote/{id}/quality` (v1.18) | `{"mode":"AUTO"}` – `AUTO` \| `HIGH` \| `BALANCED` \| `LOW` (phân biệt hoa thường) | Đặt chế độ chất lượng cho máy; mức = 0 nếu `AUTO` (bắt đầu lại từ nét nhất rồi tự giảm) hoặc mức cố định của chế độ (0 / 2 / 4); gửi `REMOTE_QUALITY` (`docs/01`) và phát sự kiện `QUALITY` ngay. Mode sai → bỏ + log WARN. Không ghi audit / activity |

Agent trả `REMOTE_INFO` / `CLIPBOARD_DATA` → Server đẩy `/topic/remote/{id}/info`: `{"type":"MONITORS","monitors":[…],"current":0}` / `{"type":"CLIPBOARD","text":"…","truncated":false}` (phân quyền như `/topic/remote/{id}`). v1.18: `MONITORS` có thêm `quality` đã kiểm (`docs/01` `REMOTE_QUALITY`) khi Agent gửi – `{"mode","level","serverLevel","localLevel","width","height","maxFps"}`, trường tùy chọn thiếu → `null`; Agent cũ → không có trường.

**v1.18 – Điều khiển từ xa thích ứng mạng (ADR-021).** Cùng topic, thêm `type: "QUALITY"` – phát sau mỗi lần đánh giá cửa sổ (≈ 2 s khi có hình), ngay khi đổi chế độ (`/quality`) và khi phiên xem bắt đầu (`START_REMOTE`):
```json
{ "type": "QUALITY", "computerId": 12, "mode": "AUTO", "level": 2,
  "agentLevel": 3, "width": 1024, "height": 576,
  "rttMs": 86, "queueMs": 31, "deliveredFps": 11.5, "droppedPct": 8, "kbps": 640, "window": 2 }
```
- `mode` = chế độ của máy (nhớ theo máy tới khi Server khởi động lại); `level` = mức Server yêu cầu (0–4, bảng mức ở `docs/01`).
- `agentLevel` / `width` / `height` = từ `quality` trong `REMOTE_INFO` gần nhất của máy (mức Agent đang áp dụng, khung đang gửi); Agent cũ / chưa gửi → `null`.
- `rttMs` = RTT trung bình cửa sổ (Server → Admin → ack, làm tròn ms; `null` khi không có mẫu – Admin cũ không ack); `queueMs` = RTT trung bình − RTT nhỏ nhất 20 s (độ trễ xếp hàng; `null` khi không có mẫu); `deliveredFps` = số khung đã forward / giây cửa sổ (1 chữ số thập phân); `droppedPct` = % khung bị bỏ (làm tròn); `kbps` = KB/s JPEG đã forward (làm tròn); `window` = cửa sổ in-flight hiện tại (2–4).
- Sự kiện phát lúc bắt đầu phiên / đổi chế độ mang số đo của cửa sổ gần nhất (chưa có → `rttMs`…`kbps` = `null`).
- Server tự đổi mức chỉ khi `mode = AUTO` và có mẫu RTT (luật ở `docs/05` – `RemoteQualityController`); đổi → gửi `REMOTE_QUALITY` cho máy.

---

## 18. HỒ SƠ CHUYÊN CẦN, THỐNG KÊ LỚP, THỜI GIAN DÙNG ỨNG DỤNG & NGOẠI LỆ ỨNG DỤNG (v1.13)

**Quy tắc trạng thái 1 người ở 1 buổi có lớp** (giống Mục 14.5): `PRESENT` / `LATE` (vào sau giờ bắt đầu + 15 phút) / `ABSENT` (trong danh sách, không vào buổi); bảng `student_attendance_overrides` ghi đè (thêm `EXCUSED` = vắng có phép). Người chỉ ở trạng thái chờ duyệt / bị từ chối = `ABSENT`. **Tỉ lệ chuyên cần** = (PRESENT + LATE) / (số buổi − EXCUSED); không có buổi → `null`. **Cần chú ý** (`atRisk`) khi đã có ≥ 3 buổi và (ABSENT ≥ 3 **hoặc** tỉ lệ < 80 %).

**Bài kiểm tra / bài tập của lớp:** ca thi / bài tập của **phòng** của buổi, có `started_at` nằm trong thời gian của **một buổi của lớp**; ghép với người theo **mã** (`exam_submissions.student_code`, `workspace_submissions.student_code`, so sánh không phân biệt hoa thường).

### 18.1 `GET /api/v1/classes/{id}/attendance?limit=50` — chủ lớp hoặc ADMIN
`limit` buổi gần nhất của lớp (1–200), trả **cũ → mới**:
```json
{ "classId": 3, "className": "DACS4 – Nhóm 1",
  "sessions": [ { "id": 40, "title": "Thực hành tuần 1", "startedAt": "…", "endedAt": "…" } ],
  "students": [ { "studentCode": "2251220001", "fullName": "Nguyễn Văn An",
                  "cells": { "40": { "status": "LATE", "overridden": false, "note": null } },
                  "present": 5, "late": 1, "absent": 1, "excused": 1, "rate": 0.86, "atRisk": false } ],
  "summary": { "sessions": 8, "students": 32, "avgRate": 0.91, "atRisk": 2 } }
```
Quyền: như danh sách lớp (Mục 14 – chủ lớp; ADMIN mọi lớp). Không có buổi → `sessions: []`, mọi `rate: null`.

### 18.2 `PUT /api/v1/sessions/{sessionId}/roster-attendance` — chủ lớp của buổi + TEACHING (v1.14: ADMIN → 403 `FORBIDDEN`)
Body `{ "studentCode": "2251220001", "status": "EXCUSED", "note": "Ốm, có giấy" }`; `status: null` = xóa ghi đè (trở lại tự động). Buổi không gắn lớp → 400; mã không có trong danh sách lớp → 400. → ô mới `{studentCode, sessionId, status, overridden, note}`. Audit `EDIT_ROSTER_ATTENDANCE` (`session=#40, 2251220001: ABSENT → EXCUSED, note=…`).

### 18.3 `GET /api/v1/classes/{id}/students/{studentCode}/profile`
```json
{ "studentCode": "2251220001", "fullName": "Nguyễn Văn An", "activated": true,
  "stats": { "sessions": 8, "present": 5, "late": 1, "absent": 1, "excused": 1, "rate": 0.86, "atRisk": false, "avgScore": 7.85, "workspacesSubmitted": 3, "workspacesTotal": 4 },
  "attendance": [ { "sessionId": 40, "title": "…", "startedAt": "…", "status": "LATE", "overridden": false, "note": null, "computerName": "LAB01-PC07", "joinedAt": "…", "leftAt": null } ],
  "exams": [ { "examId": 12, "title": "Kiểm tra 15 phút", "startedAt": "…", "score": 8.5, "correctCount": 17, "totalQuestions": 20, "submitted": true } ],
  "workspaces": [ { "workspaceId": 5, "title": "Lab 3", "startedAt": "…", "submitted": true, "submittedAt": "…", "lateSeconds": -120 } ] }
```
Ca thi / bài tập của lớp mà người đó không nộp → `submitted: false`, điểm `null`. `avgScore` chỉ trên bài đã nộp.

### 18.4 `GET /api/v1/classes/{id}/stats?limit=50` — số liệu biểu đồ theo buổi (cũ → mới)
```json
{ "sessions": [ { "id": 40, "title": "…", "startedAt": "…", "rosterTotal": 32, "present": 28, "late": 3, "absent": 3, "excused": 1, "rate": 0.90,
                  "exams": [ { "examId": 12, "title": "…", "submissions": 30, "avgScore": 7.4 } ],
                  "violations": 2, "appBlocks": 5, "handRaises": 7, "studentMessages": 12, "usbWarnings": 1 } ] }
```

### 18.5 `GET /api/v1/sessions/{id}/app-usage` — ROOM (thời gian dùng ứng dụng trong buổi, đọc `app_usage`)
```json
{ "sessionId": 40, "totalSeconds": 182000,
  "apps": [ { "process": "Code.exe", "seconds": 98000, "computers": 28, "policy": "ALLOWED" } ],
  "computers": [ { "computerId": 12, "computerName": "LAB01-PC12", "totalSeconds": 6400, "apps": [ { "process": "Code.exe", "seconds": 5200 } ] } ] }
```
`apps` sắp giảm dần theo `seconds` (tối đa 50); `policy` theo chính sách **hiện tại** của phòng: `BLOCKED` (BLACKLIST có / WHITELIST không có), `ALLOWED`, `NONE` (OFF). `computers` sắp theo tên máy, mỗi máy tối đa 10 ứng dụng. Gộp theo tên tiến trình không phân biệt hoa thường. Báo cáo buổi (Mục 11.1) thêm `topApps` (5 ứng dụng nhiều nhất của buổi).

### 18.6 Ngoại lệ kiểm soát ứng dụng theo máy — ROOM
- `GET /api/v1/rooms/{roomId}/app-policy` (Mục 10.1) thêm `exceptions: [{ computerId, computerName, extraProcesses: [], note, exempt }]` (`exempt` = `extraProcesses` rỗng).
- `PUT /api/v1/rooms/{roomId}/app-policy/exceptions` — **TEACHING** (v1.14) — body `{ "exceptions": [ { "computerId": 12, "extraProcesses": [], "note": "Máy giảng viên" }, { "computerId": 15, "extraProcesses": ["photoshop.exe"], "note": "Đồ án đồ họa" } ] }` → **thay thế toàn bộ** ngoại lệ của phòng (máy phải thuộc phòng, không lặp; tối đa 100 máy; chuẩn hóa tên như Mục 10.2, ≤ 50 / máy; `note` ≤ 100 ký tự) → DTO 10.1. Audit `APP_POLICY_EXCEPTIONS`.
- **Chính sách hiệu lực của 1 máy:** phòng `OFF` → OFF; máy miễn → OFF; `BLACKLIST` → danh sách phòng **trừ** `extraProcesses`; `WHITELIST` → danh sách phòng **cộng** `extraProcesses`. Đổi chính sách hoặc ngoại lệ → gửi `APP_POLICY` (hiệu lực) tới mọi máy online của phòng (trong lock phòng); `StateRestorer` gửi chính sách hiệu lực khi máy kết nối lại. Máy chuyển phòng → ngoại lệ ở phòng cũ bị xóa.

## 19. CHỐNG GIAN LẬN: ĐIỂM RỦI RO + BẰNG CHỨNG + XEM XÉT (v1.15) — ROOM

Ảnh bằng chứng do Agent gửi qua `VIOLATION_EVIDENCE 0x0025` (sau mỗi vi phạm `WARN`) hoặc khi giảng viên yêu cầu (`CAPTURE_EVIDENCE 0x0026`) – `docs/01`. Ảnh là toàn màn hình; vùng cửa sổ bài thi **đen** (`WDA_MONITOR`) – bằng chứng chỉ cho thấy cửa sổ khác chen lên, không lộ đề. Điểm rủi ro **không lưu** – tính lại mỗi lần đọc (`docs/05` Mục 14):
- Trọng số: `VM_DETECTED 40`, `MULTI_MONITOR 25`, `USB_DEVICE 25`, `TOOL_BLOCKED 20`, `AGENT_DISCONNECTED 10`, `FOCUS_LOST 10`.
- Chỉ đếm vi phạm `severity = WARN` và `reviewStatus ≠ DISMISSED`. Loại có n lần: điểm = w × (1 + 0.5 × (min(n,3) − 1)) → n=1: w; n=2: 1.5w; n≥3: 2w. Tổng làm tròn, tối đa 100. `AGENT_DISCONNECTED`: 1 lần mất kết nối ghi 2 dòng ("Mất kết nối…" + "Kết nối lại sau N giây…") nhưng chỉ dòng "Mất kết nối" được đếm (1 sự cố = 1 lần).
- Mức: 0 → `NONE` ("Không có dấu hiệu"), 1–29 `LOW` ("Thấp"), 30–59 `MEDIUM` ("Trung bình"), ≥ 60 `HIGH` ("Cao").
- Kết luận `CHEATING` + `voidScore` → `finalScore = 0`; ngược lại `finalScore = score` (điểm bài; `null` nếu chưa nộp). **Không** sửa `exam_submissions.score`.

Đọc (19.1–19.3) = `ROOM` (ADMIN xem được hết, kể cả ảnh). Ghi (19.4–19.6) = **`TEACHING`** + `ROOM` (`requireTeaching` trước kiểm phòng → ADMIN 403 `FORBIDDEN`). Ca thi không tồn tại → 404; không được phân công phòng của ca → 403 `ROOM_FORBIDDEN`.

### 19.1 `GET /api/v1/exams/{id}/integrity` — ROOM
```json
{ "examId": 7, "examStatus": "ACTIVE", "startedAt": "2026-12-05T09:00:00",
  "weights": { "VM_DETECTED": 40, "MULTI_MONITOR": 25, "USB_DEVICE": 25, "TOOL_BLOCKED": 20, "AGENT_DISCONNECTED": 10, "FOCUS_LOST": 10 },
  "summary": { "high": 1, "medium": 2, "low": 3, "none": 20, "pendingReviews": 5, "evidenceCount": 9, "cheating": 0 },
  "students": [ { "computerId": 5, "computerName": "LAB01-PC05", "studentCode": "22IT123", "studentName": "Nguyễn Văn A",
      "submitted": true, "score": 8.0, "finalScore": 8.0, "riskScore": 45, "riskLevel": "MEDIUM",
      "counts": { "USB_DEVICE": 1, "FOCUS_LOST": 3 }, "pendingCount": 4, "evidenceCount": 3, "lastViolationAt": "…",
      "verdict": null, "voidScore": false, "verdictNote": null, "reviewedBy": null, "reviewedAt": null } ] }
```
- `students` = mọi máy có bài nộp **hoặc** có vi phạm / ảnh bằng chứng / kết luận trong ca. Sắp `riskScore` giảm dần rồi tên máy.
- `studentCode` / `studentName` lấy từ bài nộp (chưa nộp → `null`). `counts` chỉ đếm `WARN` chưa `DISMISSED` (thứ tự theo `weights`). `pendingCount` = số vi phạm `WARN` đang `PENDING`; `evidenceCount` = mọi ảnh (gồm `MANUAL`); `lastViolationAt` = vi phạm mới nhất (mọi mức). `reviewedBy` = username người kết luận.
- `summary`: số người theo mức; `pendingReviews` = tổng `pendingCount`; `evidenceCount` = tổng ảnh; `cheating` = số kết luận `CHEATING`.

### 19.2 `GET /api/v1/exams/{id}/integrity/{computerId}` — ROOM
Các trường của 1 phần tử `students` (19.1, **trải phẳng**) cộng thêm:
```json
{ "computerId": 5, "...": "…",
  "breakdown": [ { "type": "USB_DEVICE", "count": 1, "points": 25.0 }, { "type": "FOCUS_LOST", "count": 3, "points": 20.0 } ],
  "events": [ { "id": 101, "type": "FOCUS_LOST", "severity": "WARN", "details": "…", "detectedAt": "…", "offsetSeconds": 750,
      "reviewStatus": "PENDING", "reviewedBy": null, "reviewedAt": null,
      "evidence": [ { "id": 33, "kind": "VIOLATION", "violationType": "FOCUS_LOST", "capturedAt": "…", "receivedAt": "…",
                      "foregroundProcess": "chrome.exe", "foregroundTitle": "…", "screens": 1, "sizeBytes": 183422, "requestedBy": null } ] } ],
  "manualEvidence": [ { "id": 40, "kind": "MANUAL", "violationType": null, "capturedAt": "…", "receivedAt": "…",
                        "foregroundProcess": "explorer.exe", "foregroundTitle": null, "screens": 1, "sizeBytes": 150211, "requestedBy": "teacher" } ] }
```
- `breakdown.points` chưa làm tròn (vd. 2 × USB = `37.5`); tổng làm tròn = `riskScore`.
- `events` cũ → mới, **gồm cả** `INFO` và `DISMISSED`; `offsetSeconds` tính từ `startedAt` của ca (`null` nếu ca chưa bắt đầu). `evidence` của 1 vi phạm = ảnh có `violation_id` trùng, hoặc ảnh chưa nối được nhưng cùng `eventId`.
- Máy không thuộc ca (không có bài nộp / vi phạm / ảnh / kết luận **và** không ở phòng của ca) → 404.

### 19.3 `GET /api/v1/exams/{id}/evidence/{evidenceId}/image` — ROOM
Trả `image/jpeg` (`Cache-Control: private, max-age=3600`). Ảnh không thuộc ca / không có / file đã mất → 404. Admin App tải bằng HTTP có token → blob URL.

### 19.4 `PUT /api/v1/exams/{id}/violations/{violationId}/review` — ROOM + TEACHING
Body `{ "status": "CONFIRMED" | "DISMISSED" | "PENDING" }` (khác → 400). Vi phạm không thuộc ca → 404. `PENDING` = đặt lại (xóa `reviewedBy`/`reviewedAt`). Trả phần tử student (như 19.1) đã tính lại. Audit `REVIEW_VIOLATION` (`exam=#7, violation=#101 FOCUS_LOST: PENDING -> DISMISSED`). Đẩy `/topic/exams/{id}/integrity` `{examId, computerId}`.

### 19.5 `PUT /api/v1/exams/{id}/integrity/{computerId}/verdict` — ROOM + TEACHING
Body `{ "verdict": "CLEAN" | "WARNING" | "CHEATING" | null, "voidScore": false, "note": "…" }`:
- `verdict: null` = **xóa** kết luận. `voidScore: true` chỉ hợp lệ với `CHEATING` (khác, kể cả `null` → **400**). `note` ≤ 500 ký tự (rỗng → `null`). `verdict` lạ → 400.
- Máy không thuộc ca (như 19.2) → 404. Trả phần tử student (như 19.1). Audit `EXAM_VERDICT` (`exam=#7, computer=LAB01-PC05, CHEATING, voidScore=true`; xóa → `…, CLEARED`). Đẩy `/topic/exams/{id}/integrity`.

### 19.6 `POST /api/v1/exams/{id}/evidence/capture` — ROOM + TEACHING
Body `{ "computerIds": [5, 6] }` hoặc `{}` (= mọi máy của phòng đang `IN_EXAM`). Máy không thuộc phòng của ca → 400; tối đa 200 máy / lần. Ca phải `ACTIVE`/`ENDING` (khác → **409 `INVALID_STATE`**).
Server gửi `CAPTURE_EVIDENCE` `{examId, requestId}` tới máy online; mỗi máy tối đa **1 yêu cầu / 10 giây** (sớm hơn → `skippedRateLimited`).
```json
{ "dispatched": [5], "skippedOffline": [6], "skippedRateLimited": [] }
```
Audit `CAPTURE_EVIDENCE` (`exam=#7, roomId=1, dispatched=[5], offline=1, rateLimited=0`). Server nhớ `requestId → userId` trong bộ nhớ (hết hạn 2 phút) để ghi `requested_by` khi ảnh `MANUAL` về.

---

## 20. BÀI TẬP LẬP TRÌNH JAVA: CHẤM TỰ ĐỘNG + PHÂN TÍCH ĐỘ GIỐNG (v1.16) — ROOM

Bổ sung cho Mục 15: bài nộp (zip) được Server biên dịch và chạy với các test của giảng viên (chỉ **Java**; Server cần JDK – `javac`, `java`), và so độ giống giữa các bài. Agent **không đổi**, không opcode mới. Bảng: `docs/02` (`workspaces.grading_config`, `workspace_grades`, `workspace_similarity`). Máy chấm / bộ phân tích: `docs/05` Mục 15.

> **Nguyên tắc về code giống nhau (ADR-019):** code giống nhau **có thể hoàn toàn hợp lệ** (bài đơn giản thường có lời giải giống nhau, cùng code mẫu của đề, cùng học 1 cách). Hệ thống **không bao giờ tự kết luận chép bài, không tự trừ điểm** – chỉ xếp mức "cần xem" kèm lý do cụ thể, so với **mức giống chung của cả lớp**, bỏ code mẫu của đề, bỏ qua bài quá ngắn; giảng viên xem 2 bài cạnh nhau rồi **tự quyết định**. Admin App hiện đúng câu: *"Giống nhau không có nghĩa là chép bài – bài đơn giản thường có lời giải giống nhau. Hãy xem đoạn giống rồi tự quyết định."*

Đọc (20.1, 20.4, 20.5, 20.9, 20.10) = `ROOM` (ADMIN xem được hết). Ghi (20.2, 20.3, 20.6, 20.7, 20.8, 20.11) = **`TEACHING`** + `ROOM`. Bài tập không tồn tại → 404; không được phân công phòng của bài → 403 `ROOM_FORBIDDEN`. Server cũ không có Mục này → `/grading` trả 404 → Admin App ẩn 2 tab.

### 20.0 Cấu hình chấm (`grading_config`)
```json
{ "language": "JAVA", "mainClass": null, "maxScore": 10, "timeLimitMs": 2000, "compareMode": "LINES",
  "tests": [ { "name": "Ví dụ 1", "input": "3 4\n", "expected": "7\n", "points": 1, "hidden": false } ] }
```
- `language` chỉ `JAVA` (thiếu = `JAVA`); `mainClass` `null` / trống = tự tìm (tên ngắn `Main` khớp lớp `vn.bai1.Main`); `maxScore` 1–100 (tối đa 2 số lẻ, mặc định 10); `timeLimitMs` 500–10000 (mặc định 2000) – thời gian của chính chương trình; v1.19: mỗi lần chạy test Server cộng thêm 1 s khởi động JVM (trước đây 500 ms gồm cả khởi động JVM → bài đúng vẫn TIME_LIMIT trên máy chậm).
- `compareMode` (mọi kiểu đều coi `\r\n` = `\n`): `LINES` (mặc định – bỏ khoảng trắng cuối mỗi dòng + các dòng trống ở cuối), `TOKENS` (so dãy từ cách nhau bởi khoảng trắng), `EXACT` (giống từng ký tự).
- `tests` 1–50; `name` 1–60 ký tự; `input`, `expected` ≤ 64 KB (thiếu = `""`); `points` 1–100 (mặc định 1); `hidden` chỉ là nhãn hiển thị (giảng viên vẫn thấy hết; sinh viên không thấy gì vì Agent không nhận kết quả).
- Sai → 400 `VALIDATION_ERROR`, `message` cụ thể, vd. `"timeLimitMs phải là số nguyên trong khoảng 500–10000"`, `"Test 3: tên phải có 1–60 ký tự"`, `"Test 2 (Biên): điểm phải là số nguyên 1–100"`, `"Test 1: expected vượt 64 KB"`, `"Cần ít nhất 1 test"`, `"Tối đa 50 test"`, `"compareMode phải là LINES, TOKENS hoặc EXACT"`.
- **Trạng thái test:** `PASSED`, `WRONG_ANSWER`, `TIME_LIMIT` (quá `timeLimitMs` – hủy cả cây tiến trình), `RUNTIME_ERROR` (mã thoát ≠ 0), `OUTPUT_LIMIT` (stdout > 1 MB); chạy lời giải mẫu thêm `OK` (test chưa có `expected`).
- **Trạng thái bài:** `QUEUED` (Đang chờ chấm), `RUNNING` (Đang chấm), `DONE` (Đã chấm), `COMPILE_ERROR` (Lỗi biên dịch / không có hàm main / vượt 300 file – 2 MB mã; điểm 0), `NO_SOURCE` (Không có file `.java`; điểm 0), `ERROR` (Lỗi hệ thống, vd. không có `javac`; `score = null`).
- **Điểm** = `maxScore × Σpoints(PASSED) / Σpoints`, làm tròn 2 số lẻ. `finalScore = overrideScore ?? score`.
- **Tự chấm khi thu bài:** mỗi lần bài nộp được lưu (Mục 15.6) và bài tập có cấu hình → xếp hàng chấm. Đổi cấu hình **không** tự chấm lại (giảng viên bấm "Chấm lại" hoặc `regrade: true`).

### 20.1 `GET /api/v1/workspaces/{id}/grading` — ROOM
```json
{ "config": { "...": "như 20.0, đã chuẩn hóa" } , "javaAvailable": true, "javaVersion": "21.0.12" }
```
`config = null` = không chấm tự động. `javaAvailable` = Server chạy được `javac -version` và `java -version` (`false` → Admin App cảnh báo); `javaVersion` lấy từ `java -version` (`null` nếu không đọc được).

### 20.2 `PUT /api/v1/workspaces/{id}/grading` — ROOM + TEACHING
Body `{ "config": {...như 20.0...} | null, "regrade": false }`. `config: null` (hoặc body rỗng) = **tắt** chấm (kết quả cũ giữ nguyên). `regrade: true` (chỉ khi `config ≠ null`) → xếp hàng chấm lại mọi bài đã nộp. → như 20.1. Audit `WORKSPACE_GRADING` (`workspaceId=5, roomId=1, tests=4, maxScore=10, timeLimitMs=2000, compareMode=LINES, regrade=true, queued=20` / `…, disabled`).

### 20.3 `POST /api/v1/workspaces/{id}/grading/run-solution` — ROOM + TEACHING
Chạy **lời giải mẫu** của giảng viên để điền kết quả mong đợi (Admin App chép `actual` vào `expected`). **Không lưu gì**, chạy đồng bộ (tổng ≤ 60 s; test còn lại khi hết giờ → `TIME_LIMIT` với `stderr` "Bỏ qua – vượt tổng thời gian 60 giây"); tối đa 2 lượt chạy đồng thời trên Server (thêm → 409 `INVALID_STATE` "Máy chủ đang chạy lời giải mẫu khác – thử lại sau giây lát").
- Body `{ "files": [{"path":"Main.java","content":"…"}] }` (1–20 file `.java`, đường dẫn tương đối, tổng ≤ 200 KB) **hoặc** `{ "code": "…" }` (1 file, tên lấy từ `public class X` → `X.java`, không có → lớp đầu tiên → `Main.java`). `config` tùy chọn (như 20.0 – dùng `tests[].input`, `expected`, `mainClass`, `timeLimitMs`, `compareMode`); thiếu → cấu hình đang lưu; không có cả hai → 400.
```json
{ "compileOk": true, "compileOutput": null, "mainClass": "Main",
  "outputs": [ { "name": "Ví dụ 1", "status": "OK", "actual": "7\n", "timeMs": 120, "stderr": null } ] }
```
- `status`: `OK` khi test chưa có `expected` (rỗng), ngược lại so như khi chấm (`PASSED` / `WRONG_ANSWER`); `TIME_LIMIT` / `RUNTIME_ERROR` / `OUTPUT_LIMIT` như 20.0. `actual` ≤ 64 KB.
- Lỗi biên dịch / không có hàm main / lỗi hệ thống → `compileOk: false`, `compileOutput` = thông báo, `outputs: []`.

### 20.4 `GET /api/v1/workspaces/{id}/grades` — ROOM
```json
{ "maxScore": 10,
  "summary": { "graded": 20, "queued": 1, "compileErrors": 2, "avgScore": 7.35, "fullScore": 5 },
  "rows": [ { "computerId": 12, "computerName": "LAB01-PC12", "studentCode": "2251220001", "studentName": "Nguyễn Văn An",
      "status": "DONE", "score": 7.5, "finalScore": 8.5, "maxScore": 10, "passed": 3, "total": 4,
      "gradedAt": "…", "overrideScore": 8.5, "overrideNote": "Cộng điểm trình bày", "overrideBy": "teacher", "submittedAt": "…" } ] }
```
- `rows` = **mọi máy đã nộp** (`submitted_at` ≠ null), sắp theo tên máy; chưa có kết quả chấm → `status` và các trường điểm `null`. `maxScore` của dòng = thang lúc chấm (chưa chấm → của cấu hình); `maxScore` gốc = của cấu hình hiện tại (`null` nếu tắt chấm). `overrideBy` = username.
- `summary`: `graded` = `DONE` + `COMPILE_ERROR` + `NO_SOURCE`; `queued` = `QUEUED` + `RUNNING`; `compileErrors` = `COMPILE_ERROR`; `avgScore` = trung bình `finalScore` (dòng có điểm; `null` nếu không có; v1.19: mỗi dòng quy về thang `maxScore` HIỆN TẠI trước khi lấy trung bình – đổi thang 10 → 100 giữa chừng không còn trộn 2 thang); `fullScore` = số dòng `finalScore ≥ maxScore`.

### 20.5 `GET /api/v1/workspaces/{id}/grades/{computerId}` — ROOM
Các trường của 1 phần tử `rows` (20.4, **trải phẳng**) cộng thêm:
```json
{ "computerId": 12, "...": "…", "compileOutput": null, "mainClass": "Main",
  "results": [ { "name": "Ví dụ 1", "status": "WRONG_ANSWER", "points": 1, "earned": 0, "timeMs": 132,
      "input": "3 4\n", "expected": "7\n", "actual": "12\n", "stderr": null, "hidden": false } ] }
```
- `compileOutput` ≤ 8 KB, chỉ đường dẫn tương đối của bài (với `ERROR` = thông báo lỗi hệ thống). `actual` ≤ 2 KB, `stderr` ≤ 1 KB (rút gọn).
- `input` / `expected` / `hidden` lấy từ cấu hình **hiện tại** khi test cùng vị trí có cùng tên; cấu hình đã đổi → `null` / `false` (nên "Chấm lại").
- Máy chưa nộp → 404.

### 20.6 `POST /api/v1/workspaces/{id}/grades/regrade` — ROOM + TEACHING
Body `{ "computerIds": [12, 15] }` hoặc `{}` (= mọi bài đã nộp; máy chưa nộp trong danh sách bị bỏ qua). Chưa có cấu hình → **409 `INVALID_STATE`** "Bài tập chưa cấu hình chấm tự động". → `{ "queued": 2 }`. Audit `WORKSPACE_REGRADE` (`workspaceId=5, roomId=1, queued=2, computerIds=[12, 15]`).

### 20.7 `PUT /api/v1/workspaces/{id}/grades/{computerId}/override` — ROOM + TEACHING
Body `{ "score": 8.5 | null, "note": "…" }`: `0 ≤ score ≤ maxScore` của dòng (tối đa 2 số lẻ); `score: null` = **bỏ sửa tay** (xóa cả ghi chú); `note` ≤ 500 ký tự (trống → `null`). Máy chưa nộp → 404; bài chưa có kết quả chấm → 409 `INVALID_STATE` ("Bài nộp chưa được chấm" / "Bài tập chưa cấu hình chấm tự động"). Chấm lại **không** xóa điểm sửa tay. → 1 phần tử `rows` (20.4). Audit `WORKSPACE_GRADE_OVERRIDE` (`workspaceId=5, roomId=1, computer=LAB01-PC12, score=8.50` / `…, CLEARED`). Đẩy `/topic/workspaces/{id}/grading`.

### 20.8 `POST /api/v1/workspaces/{id}/similarity/analyze` — ROOM + TEACHING
Chạy **không đồng bộ** (cùng hàng đợi của máy chấm) → **`202 {"status":"RUNNING"}`** (đang chạy rồi → cũng 202, không chạy chồng). < 2 bài nộp có file → **409 `INVALID_STATE`** "Cần ít nhất 2 bài nộp". Xong (hoặc lỗi) đẩy `/topic/workspaces/{id}/grading` `{workspaceId, type:"SIMILARITY_DONE"}`.

**Cách tính** (`docs/05` Mục 15.3): chỉ file `*.java`; bỏ code mẫu của đề; bài < 40 token cấu trúc → `skipped` "Bài quá ngắn để so sánh"; `structural` / `verbatim` 0..1 (winnowing); mức nền lớp = trung vị `median` và phân vị 90 `p90` của `structural` mọi cặp; cặp **bất thường** khi `structural ≥ max(0.6, median + 0.25)`; **đặc điểm hiếm chung** = chú thích (≥ 12 ký tự), tên biến / hàm / lớp (≥ 4 ký tự, không thuộc danh sách tên phổ biến), chuỗi (≥ 6 ký tự) chỉ **đúng 2 bài này** có trong cả lớp (chỉ xét khi lớp có ≥ 4 bài được so).

| `level` | Nhãn | Điều kiện |
| :--- | :--- | :--- |
| `HIGH` | Nghi vấn cao – cần xem | bất thường **và** (`verbatim ≥ 0.8` **hoặc** ≥ 3 đặc điểm hiếm chung) |
| `REVIEW` | Cần xem | bất thường, **hoặc** ≥ 2 đặc điểm hiếm chung |
| `LOW` | Giống ở mức thường gặp | `structural ≥ 0.5`, không bất thường, < 2 đặc điểm hiếm |
| `NONE` | – | còn lại (không lưu) |

`reasons` (`code`, `text`): `STRUCTURE` "Cấu trúc giống 92% (mức chung của lớp 41%)", `VERBATIM` "Giống nguyên văn 95% (kể cả tên biến)", `COMMENT` "Cùng chú thích hiếm: \"// tinh tong cac so le\"", `IDENT` "Cùng tên hiếm: demPhanTu, tongSoLeCuaMang", `LITERAL` "Cùng chuỗi hiếm: \"Ket qua la: \"", `COMMON` "Giống ở mức thường gặp với đề này" (chỉ ở `LOW`).

Phân tích lại: cặp đã có **giữ nguyên** quyết định xem xét (`reviewStatus`, `reviewNote`, `reviewedBy`, `reviewedAt`), chỉ cập nhật số liệu / mức / lý do; cặp đã xem xét mà nay `NONE` vẫn được giữ (mức `NONE`); cặp có bài không còn trong kết quả → xóa.

### 20.9 `GET /api/v1/workspaces/{id}/similarity` — ROOM
```json
{ "status": "DONE", "computedAt": "…", "compared": 28, "baseline": { "median": 0.41, "p90": 0.63 },
  "pairs": [ { "a": { "computerId": 3, "computerName": "LAB01-PC03", "studentCode": "…", "studentName": "…" },
      "b": { "computerId": 7, "...": "…" }, "structural": 0.92, "verbatim": 0.88, "level": "HIGH",
      "reasons": [ { "code": "STRUCTURE", "text": "Cấu trúc giống 92% (mức chung của lớp 41%)" } ],
      "reviewStatus": "PENDING", "reviewNote": null, "reviewedBy": null, "reviewedAt": null } ],
  "skipped": [ { "computerId": 9, "computerName": "LAB01-PC09", "reason": "Bài quá ngắn để so sánh" } ],
  "error": null }
```
- `status`: `NONE` (chưa phân tích), `RUNNING`, `DONE`, `ERROR` (`error` = thông báo; số liệu là của lần thành công trước nếu có).
- `compared` = **số bài** được so (không tính `skipped`); `a.computerId < b.computerId`. `pairs` sắp `level` (`HIGH`, `REVIEW`, `LOW`, `NONE`) rồi `structural` giảm dần. `reviewedBy` = username.
- `skipped.reason`: "Bài quá ngắn để so sánh", "Không có file .java", "Không đọc được bài nộp", hoặc thông báo vượt 300 file / 2 MB.

### 20.10 `GET /api/v1/workspaces/{id}/similarity/{a}/{b}` — ROOM
Thứ tự `a`/`b` trên URL bất kỳ; kết quả luôn `a` = máy id nhỏ hơn. Các trường của 1 phần tử `pairs` (**trải phẳng**) cộng thêm:
```json
{ "a": {…}, "b": {…}, "...": "…",
  "filesA": [ { "path": "BaiTap/Main.java", "content": "…" } ], "filesB": [ … ],
  "matches": [ { "fileA": "BaiTap/Main.java", "linesA": [12, 30], "fileB": "src/Main.java", "linesB": [10, 28] } ] }
```
- `filesA` / `filesB` = mọi file `.java` của bài (sắp theo đường dẫn; mỗi file ≤ 200 KB, dài hơn bị cắt). `matches` = các đoạn trùng dấu vân tay cấu trúc (≥ 10 token, không chỉ gồm dấu ngoặc), gộp đoạn liền nhau, dòng 1-based (bao gồm 2 đầu), **đã bỏ code mẫu**; sắp theo file A rồi dòng.
- Cặp chưa được lưu (mức `NONE` / chưa phân tích) vẫn so được: `level: "NONE"`, `reasons: []`, `reviewStatus: "PENDING"`, `structural` / `verbatim` tính riêng cho 2 bài. Một trong 2 máy chưa nộp → 404; `a = b` → 400.

### 20.11 `PUT /api/v1/workspaces/{id}/similarity/{a}/{b}/review` — ROOM + TEACHING
Body `{ "status": "PENDING" | "NOT_COPIED" | "SUSPECTED", "note": "…" }` (`NOT_COPIED` = "Không chép – giống do đề", `SUSPECTED` = "Nghi chép"; khác → 400; `note` ≤ 500, trống → `null`). `PENDING` = đặt lại (xóa `reviewedBy` / `reviewedAt`). Cặp không có trong kết quả đã lưu → 404. → 1 phần tử `pairs` (20.9). Audit `SIMILARITY_REVIEW` (`workspaceId=5, roomId=1, pair=LAB01-PC03/LAB01-PC07: PENDING -> NOT_COPIED`). Quyết định xem xét **không** ảnh hưởng điểm.

---

## 21. NGÂN HÀNG CÂU HỎI + MA TRẬN ĐỀ + MÃ ĐỀ THEO CHỖ NGỒI (v1.17, ADR-020)
Mỗi giảng viên có **kho riêng**; từng câu bật "Dùng chung" (`shared`) để giảng viên khác xem & dùng khi tạo đề – **chỉ người tạo** sửa / xóa. ADMIN đọc mọi câu, không ghi. Ngân hàng **không gắn phòng**. Tạo ca thi từ ngân hàng = sao chép câu vào `exam_data` (`docs/02` Mục 4) rồi đi đúng đường tạo ca thi 4.1. **Agent không đổi, không opcode mới.** Mọi số thứ tự `index` trong mục này là 0-based theo mảng gửi lên; thông báo lỗi đánh "Dòng" 1-based.

**Quyền:**
- Đọc (21.1, 21.2): `ANY` – TEACHER thấy câu của mình + câu `shared` của người khác; ADMIN thấy mọi câu.
- Ghi (21.3–21.7, 21.9): **`TEACHING`** – `requireTeaching` chạy đầu tiên → ADMIN nhận 403 `FORBIDDEN` "Quản trị viên chỉ giám sát – thao tác giảng dạy do giảng viên thực hiện". Sửa / xóa câu không phải của mình (kể cả câu dùng chung) → **403 `FORBIDDEN` "Chỉ người tạo được sửa câu hỏi này"**; câu không tồn tại → 404.

**DTO câu hỏi** (`QuestionDto`):
```json
{ "id": 812, "ownerId": 2, "ownerUsername": "gv.nam", "mine": false, "topic": "Mạng máy tính", "difficulty": "EASY",
  "type": "SINGLE", "shared": true,
  "content": { "question": "Cổng HTTP mặc định?", "options": ["A. 21","B. 80"], "correctAnswer": "B" },
  "timesUsed": 3, "attempts": 45, "correctRate": 0.32, "actualDifficulty": "HARD", "mismatch": true,
  "createdAt": "2026-12-05T08:00:00", "updatedAt": "2026-12-05T08:00:00" }
```
- `content` **có đáp án** (chỉ Admin App của giảng viên / quản trị thấy), định dạng câu v1.9 **không** có `id`.
- `correctRate` = `correct_count / attempts` (0..1, 2 chữ số; `null` khi `attempts = 0`). `actualDifficulty`: `attempts < 10` → `null`; tỉ lệ đúng ≥ 0.7 → `EASY`; ≥ 0.4 → `MEDIUM`; còn lại `HARD`. `mismatch = actualDifficulty != null && actualDifficulty != difficulty`. `ownerUsername` `null` khi tài khoản người tạo đã xóa.

### 21.1 `GET /api/v1/question-bank?scope=mine|shared|all&topic=&difficulty=&type=&q=&mismatch=true&page=0&size=50` — ANY
→ `{ "items": [QuestionDto…], "total": 120, "page": 0, "size": 50 }`. `scope` mặc định `all` (TEACHER = của mình + dùng chung; ADMIN = mọi câu); `mine` = câu của mình; `shared` = câu dùng chung của người khác (ADMIN: mọi câu dùng chung); giá trị khác → 400. `topic` so khớp chính xác sau trim, không phân biệt hoa thường; `difficulty` / `type` sai → 400; `q` tìm trong câu hỏi + phương án (không phân biệt hoa thường, **có dấu**); `mismatch=true` chỉ câu lệch độ khó. Sắp theo `topic` (thứ tự tiếng Việt), rồi độ khó EASY → MEDIUM → HARD, rồi `id`. `size` 1–200 (mặc định 50, lớn hơn → 200).

### 21.2 `GET /api/v1/question-bank/topics?scope=` — ANY
→ `[{ "topic": "Mạng máy tính", "total": 40, "mine": 25, "easy": 15, "medium": 15, "hard": 10 }]` – các câu nhìn thấy theo `scope` (như 21.1), gộp chủ đề không phân biệt hoa thường (hiện cách viết của câu có `id` nhỏ nhất), sắp theo tên. `mine` = số câu của người gọi.

### 21.3 `POST /api/v1/question-bank` — TEACHING
Body `{ "topic": "Mạng máy tính", "difficulty": "EASY", "shared": false, "content": { … 1 câu v1.9 … } }` → **201** `QuestionDto`. `topic` trim + gộp khoảng trắng, 1–100; `difficulty` ∈ `EASY`/`MEDIUM`/`HARD` (không phân biệt hoa thường); `content` kiểm bằng quy tắc câu v1.9 (`docs/02` Mục 4; bỏ `id`, `bankId`, `topic`, `difficulty` nếu có) → sai → 400. Trùng `content_hash` trong kho của mình → **409 `DUPLICATE`** "Câu hỏi này đã có trong kho của bạn (#812)". Audit `QBANK_CREATE` (`question=#812, topic=Mạng máy tính`).

### 21.4 `PUT /api/v1/question-bank/{id}` — TEACHING (chủ câu hỏi)
Như 21.3 (`shared` thiếu / `null` = giữ nguyên), cập nhật `updated_at`. **Không** đổi thống kê. Trùng câu khác của mình → 409 `DUPLICATE`. → `QuestionDto`. Audit `QBANK_UPDATE`.

### 21.5 `DELETE /api/v1/question-bank/{id}` — TEACHING (chủ câu hỏi)
→ **204**. Ca thi đã tạo giữ bản sao trong `exam_data` nên không ảnh hưởng (thống kê của câu đã xóa bị bỏ qua). Audit `QBANK_DELETE`.

### 21.6 `POST /api/v1/question-bank/bulk` — TEACHING
Body `{ "ids": [1,2,3], "action": "SHARE" | "UNSHARE" | "DELETE" | "SET_TOPIC" | "SET_DIFFICULTY", "value": "…" }` (`value` chỉ cho `SET_TOPIC` – chủ đề, `SET_DIFFICULTY` – độ khó; `ids` 1–500) → `{ "updated": 12, "skipped": 1 }` – câu không phải của mình / không tồn tại → `skipped`. 1 transaction. Audit `QBANK_BULK` (`action=SHARE, n=12`).

### 21.7 `POST /api/v1/question-bank/import` — TEACHING
Body `{ "defaultTopic": "Mạng máy tính", "defaultDifficulty": "MEDIUM", "shared": false, "items": [ { "topic": null, "difficulty": "EASY", "content": { … } } ] }` (`items` 1–500; `defaultTopic` / `defaultDifficulty` tùy chọn, sai → 400 cả yêu cầu) →
```json
{ "created": 40, "duplicates": [ { "index": 3, "existingId": 812 } ], "errors": [ { "index": 7, "message": "Thiếu độ khó (và không có độ khó mặc định)" } ] }
```
Câu lỗi / trùng bị bỏ, câu hợp lệ vẫn lưu (**1 transaction** cho các câu hợp lệ). Trùng = đã có trong kho của mình **hoặc** trùng một dòng trước trong cùng lần nhập (`existingId` = id câu vừa lưu của dòng đó). Thiếu chủ đề / độ khó và không có mặc định → lỗi dòng đó. Audit `QBANK_IMPORT` (`created=40, duplicates=3, errors=2`).

### 21.8 `POST /api/v1/exams/from-bank` — ROOM(`body.roomId`) + TEACHING
```json
{ "roomId": 1, "title": "Giữa kỳ Mạng máy tính", "durationMinutes": 45,
  "matrix": [ { "topic": "Mạng máy tính", "difficulty": "EASY", "count": 5, "points": 1 },
              { "topic": "Mạng máy tính", "difficulty": "HARD", "count": 2, "points": 2.5 } ],
  "mode": "VARIANTS", "variantCount": 4 }
```
→ **201** `{ "id": 7, "status": "DRAFT" }` như 4.1.
- `matrix` 1–20 dòng; `difficulty` `EASY`|`MEDIUM`|`HARD`|`null` (= mọi độ khó); `count` 1–100; Σ`count` ≤ 100; `points` 0.25–100 (thiếu = giữ `points` của từng câu). `title`, `durationMinutes`, `roomId` như 4.1. `mode` = `PER_MACHINE` (mỗi máy 1 đề ngẫu nhiên cùng ma trận) | `VARIANTS` (`variantCount` 2–8, xếp theo chỗ ngồi); khác → 400.
- Câu ứng viên = câu **nhìn thấy** với người tạo (của mình + dùng chung) khớp `topic` (trim, không phân biệt hoa thường) và `difficulty`. Hai dòng **chồng phạm vi** (cùng chủ đề và trùng độ khó, hoặc một dòng "mọi độ khó") → 400 "Dòng 2 trùng phạm vi với dòng 1". Thiếu câu → 400 "Dòng 1 (Mạng máy tính · Dễ): cần 5 câu, kho chỉ có 3".
- Snapshot: mỗi dòng → 1 `section` (`name` = "<chủ đề> · Dễ|Trung bình|Khó|Mọi độ khó", `pick = count`, `points` của dòng) gồm **mọi** câu ứng viên (tối đa 500 câu cả đề, vượt → 400); câu được đánh `id` 1..n theo thứ tự dòng rồi `id` ngân hàng, kèm `bankId`, `topic`, `difficulty`; `points` của dòng ghi đè điểm câu. `source = {type:"BANK", matrix}`; `VARIANTS` → `variants = {count, assignment:"SEAT"}`. Rồi kiểm bằng validator chung và tạo ca `DRAFT` cùng code với 4.1. Audit `CREATE_EXAM` details thêm `source=BANK, mode=VARIANTS, variants=4, questions=7` (`questions` = số câu mỗi máy).

### 21.9 `POST /api/v1/question-bank/matrix-check` — TEACHING
Body `{ "matrix": [ … như 21.8 … ] }` → `{ "rows": [ { "index": 0, "available": 12, "ok": true, "message": null } ], "totalQuestions": 7, "totalPoints": 10.0, "ok": true }`. `available` = số câu ứng viên của dòng (như 21.8); `message` = lỗi đầu tiên của dòng (chủ đề / độ khó / số câu / điểm / trùng phạm vi / thiếu câu). `totalQuestions` = Σ`count`; `totalPoints` = Σ `count × points` (dòng không có `points` → `count ×` điểm trung bình các câu ứng viên), 2 chữ số. `ok = false` khi có dòng lỗi hoặc Σ`count` > 100. `matrix` rỗng / > 20 dòng → 400.

### 21.10 `GET /api/v1/exams/{id}/variants` — ROOM
```json
{ "mode": "VARIANTS", "count": 4, "planned": false,
  "sections": [ { "name": "Mạng máy tính · Dễ", "pick": 5, "poolSize": 18 } ],
  "assignments": [ { "computerId": 5, "computerName": "LAB01-PC05", "variantCode": 102, "seatRow": 0, "seatCol": 1 } ],
  "layout": { "rows": 5, "cols": 8 } }
```
`mode` như 4.2; `count` = số mã đề (0 nếu không phải chế độ MÃ ĐỀ – khi đó `assignments` rỗng). Ca **DRAFT** chưa có dòng gán → `planned: true` và `assignments` là **dự kiến** theo sơ đồ hiện tại của phòng (cùng công thức `docs/05` Mục 16, không ghi CSDL). `assignments` sắp theo mã đề rồi tên máy; `seatRow`/`seatCol` = chỗ lúc gán (`null` = chưa xếp chỗ). `layout` = kích thước sơ đồ phòng của ca thi.

### 21.11 `GET /api/v1/exams/{id}/preview?variant=102` hoặc `?computerId=5` — ROOM
Đề **có đáp án** đúng như mã đề / máy đó nhận, theo thứ tự hiển thị:
```json
{ "variantCode": 102, "computerId": null,
  "questions": [ { "displayIndex": 1, "id": 4, "type": "SINGLE", "question": "…", "options": ["A. 80","B. 21"],
                   "correctAnswer": "A", "points": 1.0, "topic": "Mạng máy tính", "difficulty": "EASY", "image": null } ] }
```
- `options` đã xáo, gắn lại chữ cái hiển thị; `correctAnswer` = chữ cái **hiển thị** (câu chọn nhiều: các chữ đã sắp xếp; câu điền: mảng đáp án chấp nhận). Tôn trọng cấu hình `EXAM_SHUFFLE`.
- Chế độ MÃ ĐỀ: `variant` phải trong 101..100+K (sai → 400); hoặc `computerId` → mã đề đã gán của máy (chưa gán → mã dự kiến). Chế độ `PER_MACHINE` / `LEGACY`: cần `computerId` (thiếu → 400) – máy thuộc phòng của ca (hoặc đã nộp / đã được gán ở ca này), khác → 400; máy không tồn tại → 404.

---

## 22. CHẠY CHƯƠNG TRÌNH / MỞ TRANG WEB, GỬI FILE (v1.19) — ROOM

Quyền: `ROOM` (ADMIN và giảng viên được phân công phòng của **mọi** máy đích; 1 máy sai phòng → 403 cả yêu cầu, chưa gửi gì). Máy offline → `skippedOffline`, máy `IN_EXAM` → `skippedInExam` (không gửi bù khi kết nối lại). Giao thức: `docs/01` `0x003A`–`0x003D`. Không bảng mới (trong bộ nhớ Server).

### 22.1 `POST /api/v1/computers/launch`
```json
{ "targetComputerIds": [1, 2], "kind": "URL", "target": "https://lms.vku.udn.vn/de-thi" }
{ "targetComputerIds": [1, 2], "kind": "PROGRAM", "target": "notepad", "arguments": "C:\\BaiTap\\de.txt" }
```
→ `200 {"id":"l-0a1b2c3d4e5f","dispatched":[1,2],"skippedOffline":[],"skippedInExam":[]}`. Sai `kind` / URL không phải http(s) / quá dài / có ký tự điều khiển / `"` trong đường dẫn → 400. Audit `LAUNCH` mỗi máy (details = `URL https://…`). Kết quả từng máy: sự kiện `LAUNCH_RESULT` (Mục 6).

### 22.2 `POST /api/v1/computers/files` (multipart/form-data)
Trường `file` (1 file, 1 byte – 50 MB) + `targetComputerIds` (`"1,2,3"` hoặc lặp lại). → `200 {"transferId":"f-…","fileName":"Tài liệu buổi 3.pdf","sizeBytes":200025,"dispatched":[…],"skippedOffline":[],"skippedInExam":[]}`. Rỗng → 400; > 50 MB → 413. Tên file làm sạch (bỏ thư mục, ký tự cấm Windows → `_`, giữ tiếng Việt, ≤ 120 ký tự). Không máy nào nhận → file bị xóa ngay. Audit `SEND_FILE` mỗi máy (`file=…, size=…`). Kết quả: sự kiện `FILE_STATUS`.

### 22.3 `GET /api/v1/agent/files/{transferId}?computerId=&token=` (Agent, không JWT)
`permitAll`, chỉ đúng máy trong lượt gửi + đúng token HMAC, trong 24 giờ. Token sai / máy không trong lượt → 403; không còn file → 404; thiếu tham số → 400. Trả `application/octet-stream` + `Content-Disposition` (RFC 6266).

## 6. WEBSOCKET STOMP

- **Endpoint:** `ws://<server>:8080/ws-lab` — **WebSocket thuần, KHÔNG dùng SockJS**.
- **Xác thực:** frame `CONNECT` mang header `Authorization: Bearer <token>` và header `clientId: <UUID>` (Mục 2.6). Server kiểm tra trong `ChannelInterceptor`; sai → từ chối CONNECT.
- **Phân quyền theo phòng (v1.5) – 2 lớp, cả hai bắt buộc:**
  1. **SUBSCRIBE (inbound):** chỉ các destination trong bảng dưới (so khớp **chính xác** bằng regex, id chỉ gồm chữ số; mọi ký tự đại diện `*`, `**`, `{}` hay đường dẫn lạ → từ chối). `/topic/rooms/{roomId}/thumbnails` (v1.6: cả `/layout`, `/session`, `/app-policy`) → phải được phân công `roomId`; `/topic/remote/{computerId}` → phòng **hiện tại** của máy; `/topic/exams/{examId}/*` (`submissions`, `alerts`, `status`; v1.15: `evidence`, `integrity`) → phòng của ca thi; `/topic/workspaces/{id}/progress` (v1.10; v1.16: và `/grading`) → phòng của bài tập; các topic toàn cục (`/topic/computers/status`, `/topic/computers/metrics`, `/topic/alerts`, `/topic/broadcast`; v1.6: `/topic/app-blocks`, `/topic/schedules`; v1.7: `/topic/computers/events`; v1.21: `/topic/presence`) → cho đăng ký, lọc ở lớp 2. Bị từ chối → frame `ERROR` với `message` bắt đầu bằng `FORBIDDEN` (không chứa "token"/"unauthorized" → Admin App không hiểu nhầm là hết phiên) và **Spring đóng kết nối STOMP** → Admin App chỉ đăng ký topic của phòng có trong `/auth/me`.
  2. **Chiều ra (`clientOutboundChannel`):** **mọi** frame `MESSAGE` tới `/topic/**` do Server gắn native header **`lm-room-id: <roomId>`** (phòng của sự kiện; client nhìn thấy header này nhưng không cần dùng). Trước khi gửi xuống từng session, Server tra user của session: user không còn tồn tại → bỏ frame; ADMIN → giữ; TEACHER → chỉ giữ khi được phân công `lm-room-id`; frame **thiếu** header → chỉ ADMIN nhận (fail-closed). Thu hồi phân công có hiệu lực **ngay** với cả subscription đã mở. CONNECTED / RECEIPT / ERROR / heartbeat không bị lọc.
- **SEND (v1.5):** client chỉ được SEND tới `/app/remote/{computerId}/input` (v1.8.7: và `/ack`; v1.12: `/monitor`, `/clipboard`, `/clipboard-get`; v1.18: `/quality`); SEND tới `/topic/**` (giả mạo sự kiện, tự đặt `lm-room-id`) → `ERROR FORBIDDEN`. Input chỉ được chuyển cho Agent khi user được phân công phòng hiện tại của máy **và** chính `clientId` của session đó đang mở phiên Remote (`POST /remote/start`) dưới cùng user; ngược lại bỏ qua + log WARN.
- **Broker:** Simple broker, prefix `/topic`; app prefix `/app`; heartbeat 10000/10000 ms.
- **Giới hạn (bắt buộc cấu hình):**
  - Chiều **Server → Admin** (frame remote Base64 ~100KB, 15 fps): `sendBufferSizeLimit = 4 MB`, `sendTimeLimit = 10 s`. Đây là giới hạn quyết định; để mặc định (512KB) thì Admin mạng chậm sẽ bị Server đóng WebSocket.
  - Chiều **Admin → Server** (input chuột/phím, rất nhỏ): trước v1.12 `messageSizeLimit = 64 KB` (mặc định). **v1.12:** nâng `messageSizeLimit` và bộ đệm văn bản của container (`maxTextMessageBufferSize`) lên **512 KB** cho clipboard (Mục 17.4) – mặc định Tomcat 8 KB sẽ đóng kết nối (mã 1009).

| Destination | Hướng | Payload | Ghi chú |
| :--- | :---: | :--- | :--- |
| *(mọi `/topic/**`)* | S→Admin | – | v1.5: header `lm-room-id` = phòng của sự kiện; giáo viên chỉ nhận frame của phòng được phân công |
| `/topic/computers/status` | S→Admin | `{"computerId":1,"roomId":1,"computerName":"LAB01-PC01","status":"ONLINE","ipAddress":"192.168.1.101","timestamp":"..."}` | Khi máy online/offline/khóa/vào thi. Có `roomId` để Dashboard thêm được thẻ cho máy **mới đăng ký** vào đúng phòng |
| `/topic/computers/metrics` | S→Admin | `{"computerId":1,"cpuPercent":35.5,"ramPercent":60.0,"diskPercent":45.1,"timestamp":"..."}` | Mỗi 2s / máy |
| `/topic/exams/{examId}/alerts` | S→Admin | `{"examId":7,"computerId":1,"computerName":"LAB01-PC01","violationType":"MULTI_MONITOR","details":"Screens=2","detectedAt":"...","violationId":101,"eventId":"e-3f9a1c2b","severity":"WARN","riskScore":45,"riskLevel":"MEDIUM"}` | Còi báo động đỏ (cùng tên trường với `violations` ở 4.6). v1.15: thêm `violationId`, `eventId` (có thể `null`), `severity`, `riskScore`/`riskLevel` = điểm **mới** của máy đó. Vi phạm `INFO` vẫn đẩy nhưng Admin App **không hú còi** |
| `/topic/exams/{examId}/evidence` | S→Admin | `{"examId":7,"computerId":5,"evidenceId":33,"violationId":101,"kind":"VIOLATION","capturedAt":"..."}` | (v1.15) Mỗi ảnh bằng chứng được lưu (`violationId` `null` nếu chưa nối / `MANUAL`). Phân quyền như `/alerts` |
| `/topic/exams/{examId}/integrity` | S→Admin | `{"examId":7,"computerId":5}` | (v1.15) Sau mỗi lần xem xét vi phạm / kết luận (Mục 19.4, 19.5) → Admin tải lại. Phân quyền như `/alerts` |
| `/topic/exams/{examId}/submissions` | S→Admin | `{"examId":7,"computerId":1,"computerName":"LAB01-PC01","studentCode":"22IT123","studentName":"Nguyễn Văn A","correctCount":8,"totalQuestions":10,"score":8.0,"autoSubmitted":false,"submittedAt":"..."}` (+ v1.15 `riskScore`…`finalScore`, v1.17 `variantCode`) | Bảng điểm realtime (cùng cấu trúc với `submissions` ở 4.6) |
| `/topic/broadcast` | S→Admin | `{"active":false,"roomId":1,"ownerUsername":"teacher","computerIds":null,"source":"STUDENT","sourceComputerId":12,"sourceComputerName":"LAB01-PC12","timestamp":"..."}` | Mỗi lần bắt đầu/dừng phát bài giảng (v1.6: `source` = `TEACHER`/`STUDENT`, Mục 3.1) |
| `/topic/exams/{examId}/status` | S→Admin | `{"examId":7,"roomId":1,"status":"ENDING","timestamp":"..."}` | Mỗi lần ca đổi `ACTIVE`/`ENDING`/`FINISHED` (kể cả do hẹn giờ) |
| `/topic/workspaces/{workspaceId}/progress` | S→Admin | `{"workspaceId":5,"status":"RUNNING","deadlineAt":"...","row":{...như Mục 15.3...}}` | (v1.10) Mỗi lần một máy đổi trạng thái (đã nhận đề / lỗi / đã nộp) hoặc bài tập đổi trạng thái / gia hạn (`row` = `null`). Phân quyền như ca thi: chỉ người được phân công phòng của bài tập |
| `/topic/workspaces/{workspaceId}/grading` | S→Admin | `{"type":"GRADE","workspaceId":5,"computerId":12,"status":"DONE","score":7.5,"finalScore":8.5,"passed":3,"total":4}` / `{"workspaceId":5,"type":"SIMILARITY_DONE"}` | (v1.16) `GRADE`: mỗi lần trạng thái chấm 1 bài đổi (xếp hàng / đang chấm / xong) hoặc sửa điểm tay. `SIMILARITY_DONE`: phân tích độ giống xong **hoặc lỗi** → Admin tải lại Mục 20.9. Phân quyền như `/progress` |
| `/topic/rooms/{roomId}/messages` | S→Admin | `{"event":"NEW","message":{...như Mục 16.1...}}` / `{"event":"READ","computerId":12,"ids":[912]}` | (v1.11) Mỗi tin mới (cả 2 chiều) và mỗi lần đọc / "Đã hiểu". v1.22: sự kiện hội thoại TEACHER gắn header phòng → giảng viên của phòng (quản trị viên bị lọc); hội thoại ADMIN không gắn header → chỉ quản trị viên |
| `/topic/rooms/{roomId}/hands` | S→Admin | `{"event":"RAISED","hand":{...Mục 16.4...}}` / `{"event":"LOWERED","computerId":12,"reason":"TEACHER"}` | (v1.11) Hàng chờ giơ tay đổi |
| `/topic/remote/{computerId}/info` | S→Admin | `{"type":"MONITORS",…}` / `{"type":"CLIPBOARD",…}` / v1.18 `{"type":"QUALITY",…}` | (v1.12) Mục 17.4 |
| `/topic/remote/{computerId}` | S→Admin | `{"computerId":1,"seq":1024,"jpegBase64":"/9j/4AAQ..."}` | Frame remote. **JPEG mã hóa Base64** trong JSON |
| `/topic/alerts` | S→Admin | `{"event":"OPENED","alert":{...DTO như Mục 8.1...}}` | (v1.3) `event` ∈ `OPENED` (mở cảnh báo), `RESOLVED` (đóng: hạ dưới ngưỡng − 5, máy mất kết nối, hoặc tắt quy tắc), `ACKED` (có người xác nhận) |
| `/topic/rooms/{roomId}/thumbnails` | S→Admin | `{"computerId":1,"jpegBase64":"/9j/...","timestamp":"..."}` | Ảnh màn hình thu nhỏ (v1.2, Mục 2.7). Chỉ gửi khi phòng có người xem |
| `/topic/rooms/{roomId}/layout` | S→Admin | Sơ đồ phòng như Mục 9.1 | (v1.6) Sau mỗi `PUT /layout` |
| `/topic/rooms/{roomId}/session` | S→Admin | `{"active":true,"roomId":1,"session":{...SessionDto...},"presentCount":23,"onlineCount":22,"totalComputers":30}` | (v1.6) Bắt đầu / kết thúc buổi (`active=false`, `session` = buổi vừa kết thúc) và mỗi khi máy vào / ra trong buổi đang mở |
| `/topic/rooms/{roomId}/participants` | S→Admin | `{"sessionId":12,"participants":[...ParticipantDto...]}` | (v1.8) Danh sách người vào buổi đang mở (đủ cả danh sách) mỗi khi có người xin vào / được cho vào / bị từ chối / rời máy. Kết thúc buổi → `participants: []` |
| `/topic/rooms/{roomId}/app-policy` | S→Admin | PolicyDto như Mục 10.1 | (v1.6) Sau mỗi lần đổi chế độ tập trung (REST hoặc lịch hẹn giờ) |
| `/topic/app-blocks` | S→Admin | AppBlockDto như Mục 10.3 | (v1.6) Mỗi gói `APP_BLOCKED` được lưu (đã qua rate limit) |
| `/topic/computers/events` | S→Admin | `{"type":"FAILSAFE","computerId":5,"roomId":1,"computerName":"LAB01-PC05","timestamp":"...", ...}` – thêm theo `type`: `FAILSAFE` → `silenceSeconds, states, count, at, relocked`; `MESSAGE_READ` → `messageId, readAt`; `POWER_SCHEDULED` → `action, delaySeconds, executeAt`; `POWER_CANCELLED` → `action`; v1.19 `LAUNCH_RESULT` → `launchId, ok, error`; `FILE_STATUS` → `transferId, fileName, state (SAVED/FAILED), detail` | (v1.7) Sự kiện riêng từng máy, gắn header phòng (lọc như các topic toàn cục khác) |
| `/topic/schedules` | S→Admin | `{"scheduleId":3,"roomId":1,"lastRunAt":"...","lastResult":"...","enabled":true,"nextRunAt":"..."}`; xóa: `{"scheduleId":3,"roomId":1,"deleted":true}` | (v1.6) Sau mỗi lần chạy / tạo / sửa / xóa lịch |
| `/app/remote/{computerId}/input` | Admin→S | Đúng định dạng `INPUT_EVENT` (`docs/01` Mục 3) | Server chuyển nguyên văn qua TCP `0x0013` |
| `/app/remote/{computerId}/ack` (v1.8.7) | Admin→S | `{}` – gửi mỗi khi nhận 1 khung `/topic/remote/{id}`. **v1.19:** `{"seq": n}` = `seq` của khung vừa nhận/vẽ → Server khớp ĐÚNG khung đó (bỏ luôn các khung cũ hơn chưa ack – client đã bỏ qua, như app điện thoại chỉ ack khung mới nhất đã vẽ); ack có seq không khớp khung nào đang chờ (ack trễ của khung đã bị xóa khi mở lại sau 1 s, ack thứ hai của cùng khung từ người xem thứ hai) → **bỏ qua** (không trừ in-flight, không cho mẫu RTT). `{}` (client cũ) → FIFO như trước. | **Luồng hình độ trễ thấp** (`RemoteFrameFlow`): khi đã có ack, mỗi máy chỉ được tối đa **2 khung đang trên đường** tới Admin; khung `SCREEN_FRAME` đến lúc đầy bị **bỏ** (không xếp hàng trong bộ đệm WebSocket 4 MB → hết trễ 1–2 s khi Wi-Fi chậm; mạng chậm thì giảm fps). Không có ack quá 1 s → mở lại (không đứng hình). Admin cũ không gửi ack → không kiểm soát (như cũ). Khung gửi đi TRƯỚC ack đầu tiên vẫn được **đếm** (28/11 – trước đây không đếm nên trên mạng chậm đường luôn dư 3–4 khung, trễ ~1,3 s). Chỉ nhận từ chính phiên đang xem máy đó (cùng `clientId` + user). **v1.18 (ADR-021):** cửa sổ in-flight theo tích băng thông × độ trễ ĐO ĐƯỢC `clamp(1 + ceil(deliveredFps × minRtt / 1000 − 0.25), 2, 4)` với minRtt = RTT nhỏ nhất ~20 s gần nhất, deliveredFps = số khung được ack / giây trong 2 s gần nhất (chưa có mẫu → 2): LAN **vẫn 2** như cũ, mạng chậm băng thông vẫn 2 (không xếp hàng thêm), VPN 150 ms đủ băng thông → tự nới 3 → 4. RTT = từ lúc Server forward khung tới lúc nhận ack của chính khung đó (hàng đợi FIFO thời điểm forward, chỉ khi đã có ack; khung đi trước ack đầu tiên không cho mẫu; xóa khi mở lại do quá 1 s). RTT / khung bỏ / KB/s mỗi ~2 s cấp cho `RemoteQualityController` (Mục 17.4). |
| `/app/remote/{computerId}/quality` (v1.18) | Admin→S | `{"mode":"AUTO\|HIGH\|BALANCED\|LOW"}` | Chế độ chất lượng Điều khiển từ xa – Mục 17.4 |

> Base64 làm tăng ~33% kích thước nhưng tránh hoàn toàn các lỗi binary frame của STOMP; trong LAN/localhost băng thông dư thừa (xem ADR-010).
