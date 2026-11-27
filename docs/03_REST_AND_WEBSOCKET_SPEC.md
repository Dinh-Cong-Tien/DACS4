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
| `ROOM` (v1.5) | `ANY` **và** được phân công phòng của tài nguyên (phòng / phòng **hiện tại** của máy / phòng của ca thi). `ROLE_ADMIN` luôn qua. Quy tắc chi tiết: `docs/07` Mục 6 |

**Phân quyền theo phòng (v1.5).** Giáo viên chỉ thấy và điều khiển phòng được admin phân công (bảng `room_assignments`); mặc định **từ chối**. Nguồn sự thật duy nhất ở Server là `RoomAccessService` (`docs/05` Mục 8). Thứ tự kiểm tra: tài nguyên không tồn tại → `404` như cũ; tồn tại nhưng không được phân công → **`403 ROOM_FORBIDDEN`**, `message` = `"Bạn không được phân công phòng máy này"`. Kiểm phòng chạy **trước** kiểm role hiện có (vd. kill tiến trình vẫn chỉ ADMIN).

### Định dạng lỗi (mọi endpoint)
```json
{ "timestamp": "2026-11-20T09:30:00", "status": 409, "error": "COMPUTER_OFFLINE", "message": "Máy LAB01-PC05 đang offline", "path": "/api/v1/computers/5/processes" }
```

| HTTP | `error` | Khi nào |
| :---: | :--- | :--- |
| 400 | `VALIDATION_ERROR` | Body sai định dạng / đề thi không hợp lệ / thiếu header `X-Client-Id` ở `remote/*`, `broadcast/*` |
| 401 | `UNAUTHORIZED` | Thiếu / sai / hết hạn token, sai mật khẩu |
| 403 | `FORBIDDEN` | Không đủ quyền (role) |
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
| `CANCEL_POWER` | `0x0035` | ADMIN (v1.7) |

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

### 3.1 `POST /api/v1/rooms/{roomId}/broadcast/start` — ROOM
Server gửi `BROADCAST_START` (`0x0050`) `{group, port}` (lấy từ `labmaster.multicast.*`) tới **mọi máy đang kết nối trong phòng, kể cả máy `LOCKED`/`IN_EXAM`** (Agent ghi nhớ `BroadcastRequested` và chỉ hiện bài giảng khi mở khóa/thi xong – `docs/04` Mục 0; không gửi thì máy đang thi sẽ không bao giờ thấy bài giảng sau khi nộp). Trả `{ "dispatched": 37, "group": "239.255.42.99", "port": 5005, "computerIds": null }` – Admin App phát tới đúng group/port này.
- **v1.6 – chiếu cho các máy đã chọn:** body tùy chọn `{"computerIds":[3,5,8]}`. Không gửi body hoặc mảng rỗng = cả phòng (như cũ). Mọi id phải tồn tại và đang thuộc `roomId`, nếu không → 400 `VALIDATION_ERROR` và không máy nào nhận lệnh. Khi đó `BROADCAST_START`/`BROADCAST_STOP` chỉ gửi tới các máy này; máy được chọn kết nối lại → `StateRestorer` gửi lại `BROADCAST_START`, máy không được chọn thì không. Cùng chủ gọi lại `start` với tập máy khác → máy bị bỏ ra nhận `BROADCAST_STOP`. `/topic/broadcast` có thêm `computerIds` (null = cả phòng). Audit `BROADCAST_START` ghi `computers=[…]`.
- **v1.6 – chiếu màn hình SINH VIÊN cho cả lớp (Student Showcase):** body thêm `"sourceComputerId": 12` (tùy chọn, kết hợp được với `computerIds`). Máy nguồn phải tồn tại, thuộc `roomId` (sai → 400 "Máy nguồn không thuộc phòng") và đang có phiên TCP (→ 400 "Máy nguồn đang ngoại tuyến"). Máy nguồn **luôn bị loại khỏi tập nhận** (không nhận `BROADCAST_START`, không bị khóa thao tác, kể cả khi kết nối lại); có `computerIds` thì Server bỏ máy nguồn khỏi tập – tập còn rỗng → 400 "Không còn máy nhận nào ngoài máy nguồn". Server gửi `START_REMOTE {"showcase":true}` tới máy nguồn (chỉ đổi nhãn minh bạch – Admin App vẫn tự gọi `remote/start` để lấy hình); mọi `START_REMOTE` gửi tới máy nguồn trong lúc chiếu (Admin App gọi `remote/start`, máy kết nối lại) đều mang `{"showcase":true}`. Dừng / tự dừng / thu hồi quyền / đổi máy nguồn → nếu máy nguồn còn người xem Remote thì gửi `START_REMOTE {"showcase":false}`, không thì không gửi gì. Máy nguồn mất kết nối giữa chừng → buổi chiếu **không** tự dừng. Response và `/topic/broadcast` có thêm `"source": "TEACHER"|"STUDENT"`, `"sourceComputerId"`, `"sourceComputerName"` (null khi `TEACHER`). Audit `BROADCAST_START` thêm `source=<tên máy>`. Cùng chủ gọi lại `start` với nguồn khác → nguồn mới nhận `BROADCAST_STOP` (nếu đang xem), nguồn cũ trở thành máy nhận.
- **v1.8.1 – máy khác mạng (Tailscale / khác subnet):** body thêm tùy chọn `"senderHosts": ["100.73.249.82", …]` (≤ 16 IPv4 của máy Admin) + `"senderPort": 5006` (1–65535). Sai định dạng → 400 `VALIDATION_ERROR`. Server lưu cho buổi phát hiện tại và gửi kèm trong mọi `BROADCAST_START` (cả khi máy kết nối lại); gọi `start` bị 409 không làm đổi địa chỉ của buổi phát đang chạy. Admin App phải gửi lại 2 trường này ở mọi lần gọi `start` (idempotent / đổi nguồn), không gửi = bỏ. Cơ chế: `docs/01` Mục 7.2.
- **Một người phát:** Server ghi `ownerClientId` (header `X-Client-Id`) + `username`. Cả Server chỉ có **1 buổi phát tại một thời điểm** (mọi phòng dùng chung 1 group Multicast). Đang phát mà `clientId` **khác** gọi `start` (cùng hay khác phòng) → 409 `INVALID_STATE`, body kèm `ownerUsername`, `roomId` ("Đang có giáo viên X phát ở phòng Y"); cùng `clientId` → idempotent. Chủ buổi phát mất STOMP > 30s (Admin crash) → Server tự dừng (`docs/05` Mục 3), nên không bao giờ bị khóa vĩnh viễn.
- Thiếu header `X-Client-Id` ở `remote/*` hoặc `broadcast/*` → 400 `VALIDATION_ERROR`.

### 3.2 `POST /api/v1/rooms/{roomId}/broadcast/stop` — ANY (v1.5: phải được phân công phòng **của buổi phát hiện tại**, không phải `roomId` trên URL; không có buổi phát → 204 như cũ)
Server gửi `BROADCAST_STOP` (`0x0051`). Ghi `audit_logs` action `BROADCAST_START` / `BROADCAST_STOP`. `stop` dừng buổi phát **hiện tại** bất kể `roomId` trên URL. Người gọi không phải chủ buổi phát → 409 `INVALID_STATE`, trừ khi gửi `?force=true` (Admin App hiện hộp xác nhận "Dừng bài giảng của giáo viên khác?"). Mỗi lần start/stop → đẩy `/topic/broadcast` `{active, roomId, ownerUsername, computerIds, source, sourceComputerId, sourceComputerName, timestamp}`; Admin App đang phát nhận `active=false` → dừng track và đóng socket UDP (không tự gọi lại `start`).

Trạng thái "phòng đang phát" lưu trong bộ nhớ Server (không cần lưu DB): nếu Server khởi động lại giữa chừng, Agent vẫn tiếp tục xem vì hình ảnh đi thẳng qua UDP (5 giây không có frame → thẻ "Đang chờ hình bài giảng…" đè lên frame cuối, cửa sổ **không** ẩn – máy vẫn bị giữ trong bài giảng, `docs/04` Mục 11); chỉ `BROADCAST_STOP` mới rời nhóm Multicast, ngoại trừ Fail-safe: Server im lặng ≥ 15s → Agent mở khóa, rời nhóm (`docs/07` Mục 1) và chờ `BROADCAST_START` gửi lại sau khi kết nối. Để không mất trạng thái này khi Server khởi động lại: `start` là **idempotent** (gọi lại khi phòng đang phát → ghi nhớ lại + gửi lại `BROADCAST_START`, không lỗi) và Admin App đang phát mà **kết nối lại STOMP** thì tự gọi lại `start` (`docs/06` Mục 1). Từ đó máy kết nối lại nhận `BROADCAST_START` qua `StateRestorer` như bình thường.

> Server **không** chuyển tiếp hình ảnh bài giảng. Ảnh đi thẳng Admin → UDP Multicast → Agent (ADR-001). Server chỉ báo cho Agent mở/đóng cửa sổ xem.

---

## 4. CA THI

### 4.1 `POST /api/v1/exams` — ROOM (`body.roomId`; phòng không tồn tại → 400 như cũ)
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
Danh sách ca thi (không kèm `examData`): `id, title, durationMinutes, status, startedAt, endedAt, submissionCount`. `status` tùy chọn, nhận **nhiều giá trị cách nhau dấu phẩy** (`status=ACTIVE,ENDING`). Dashboard dùng `status=ACTIVE,ENDING` để biết ca thi đang diễn ra (lúc `ENDING` vẫn có thể có vi phạm) và subscribe `/topic/exams/{id}/alerts` + `/topic/exams/{id}/status`.

### 4.3 `GET /api/v1/exams/{id}` — ROOM
Chi tiết ca thi **kèm đáp án** (chỉ dành cho giáo viên trên Admin App).

### 4.4 `POST /api/v1/exams/{id}/start` — ROOM
- Chuyển trạng thái **nguyên tử**: `UPDATE exams SET status='ACTIVE', started_at=now() WHERE id=? AND status='DRAFT'` → 0 dòng → 409 `INVALID_STATE`; vi phạm index `uq_exams_one_active_per_room` (phòng đã có ca `ACTIVE`/`ENDING`) → 409 `EXAM_ALREADY_ACTIVE` (không được trả 500). Hai lần bấm Bắt đầu cùng lúc chỉ 1 lần thành công.
- Sau khi chuyển `ACTIVE` **và commit** (chạy trong lock của phòng, `docs/05` Mục 5 – không gửi TCP trong transaction): gửi `START_EXAM` (đã lọc đáp án) tới mọi máy online trong phòng (kể cả máy đang `LOCKED` – Kiosk ưu tiên hơn khóa); đặt `status = IN_EXAM`.
- Server tự hẹn giờ: hết `durationMinutes` + 30 giây ân hạn → tự gọi kết thúc (4.5). Hẹn giờ được **tính lại từ `started_at` khi Server khởi động** (xem `docs/05` Mục 5).
- Ghi `audit_logs` action `START_EXAM`.
- **200 OK:** `{ "dispatched": 37, "skippedOffline": [3, 9] }` (máy offline sẽ nhận đề khi kết nối lại).

### 4.5 `POST /api/v1/exams/{id}/end` — ROOM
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

---

## 5. NHẬT KÝ KIỂM TOÁN

### 5.1 `GET /api/v1/audit-logs?limit=100` — ADMIN
```json
[ { "id": 51, "username": "teacher", "action": "LOCK_SCREEN", "targetComputerId": 5, "targetComputerName": "LAB01-PC05", "details": null, "createdAt": "2026-11-20T09:30:00" } ]
```
`user_id` NULL (thao tác tự động, vd. hẹn giờ kết thúc ca thi) → `username = "system"`.

### 5.2 `GET /api/v1/commands/history?computerId=&limit=100` — ANY (v1.3)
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
| GET | `/api/v1/users` | – | `[{id, username, fullName, role, createdAt, roomIds}]` (v1.5: `roomIds` = phòng được phân công; với ROLE_ADMIN không có tác dụng) |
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
Body cùng dạng (không cần `roomId`) → **thay toàn bộ** sơ đồ: máy không có trong `seats` = chưa xếp chỗ. 400 `VALIDATION_ERROR` khi: `rows`/`cols` ngoài 1..20, ô ngoài lưới, 2 máy cùng ô, 1 máy 2 ô, máy không thuộc phòng. Lưu trong 1 transaction (xóa hết chỗ ngồi của phòng rồi đặt lại; unique index `uq_computers_seat`). Trả về sơ đồ mới; audit `UPDATE_LAYOUT` (`roomId=…, 5x8, seats=N`); đẩy `/topic/rooms/{roomId}/layout` (payload = sơ đồ mới). Chuyển máy sang phòng khác (`PUT /computers/{id}/room`) → chỗ ngồi của máy bị xóa.

---

## 10. CHẾ ĐỘ TẬP TRUNG – CHẶN ỨNG DỤNG (v1.6) — ROOM

### 10.1 `GET /api/v1/rooms/{roomId}/app-policy`
```json
{ "roomId": 1, "mode": "BLACKLIST", "processes": ["zalo.exe", "discord.exe"], "message": "Giờ thực hành: không chat",
  "updatedAt": "2026-11-20T08:00:00", "updatedByUsername": "teacher" }
```
Chưa từng cấu hình → `{"roomId":1,"mode":"OFF","processes":[],"message":null,"updatedAt":null,"updatedByUsername":null}`. Khi `mode = OFF` Server **giữ** danh sách cũ (để bật lại nhanh) nhưng gửi xuống Agent danh sách rỗng.

### 10.2 `PUT /api/v1/rooms/{roomId}/app-policy`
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

- `POST /api/v1/rooms/{roomId}/sessions` body `{"title":"..."}` (≤ 150 ký tự; rỗng → "Thực hành <tên phòng> – dd/MM") → **201** SessionDto. Phòng đang có buổi mở → 409 `INVALID_STATE`. Ghi điểm danh ngay cho mọi máy đang online của phòng. Audit `SESSION_START`.
- `POST /api/v1/sessions/{id}/end` → 200 SessionDto (đã kết thúc → 409 `INVALID_STATE`; buổi không tồn tại → 404; phòng của buổi không được phân công → 403). Đóng mọi interval đang mở. Audit `SESSION_END`.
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

### 11.2 `PUT /api/v1/sessions/{id}/attendance` — ROOM (v1.7 – sửa tay điểm danh)
Body `{ "computerId": 3, "windowsUser": "sv01" | null, "status": "PRESENT"|"LATE"|"ABSENT"|"EXCUSED"|"AUTO", "note": "Xin nghỉ qua mail" }` → 200 **Report mới** (như 11.1).
- Dòng phải có trong báo cáo: bản ghi (máy, tài khoản Windows) của buổi, hoặc dòng "Vắng" tự động (`windowsUser` null/"" – máy thuộc phòng, không có bản ghi). Sai → 400; `status` lạ → 400; `note` > 200 ký tự → 400. Buổi không tồn tại → 404; phòng không được phân công → 403. Áp dụng cả buổi đang mở lẫn đã kết thúc.
- `AUTO` (hoặc thiếu) = bỏ sửa tay. Lưu bảng `attendance_overrides` (mọi tài khoản / mọi máy Admin thấy giống nhau). Audit `EDIT_ATTENDANCE` (`target_computer_id` = máy, details `session=#9, user=sv01, ABSENT -> EXCUSED, note=…` – trạng thái trước là trạng thái thật, kể cả tự động).
- Báo cáo áp trạng thái cuối: `AttendanceRow.status` = trạng thái cuối, thêm `autoStatus` (tự tính), `overridden`, `note`, `overriddenBy` (username), `overriddenAt`. `summary` đếm **theo máy** từ trạng thái cuối: `present` = máy có ≥ 1 dòng PRESENT/LATE; `late` = máy có mặt mà không dòng nào PRESENT; `excused` (mới) = máy không có mặt nhưng có dòng EXCUSED; `absent` = phần còn lại. `SessionDto.presentCount` (danh sách buổi, `/topic/rooms/{id}/session`) cũng tính theo sửa tay. Buổi đang mở → đẩy lại `/topic/rooms/{id}/session`.

## 12. HẸN GIỜ TỰ ĐỘNG (v1.6)

Quyền: ROOM theo `roomId` của lịch; **tạo / sửa / xóa / chạy ngay lịch `SHUTDOWN` chỉ ADMIN** (403 `FORBIDDEN`). Giờ là giờ địa phương theo `labmaster.timezone` (mặc định `Asia/Ho_Chi_Minh`).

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

**Cách chạy (`ScheduleService.tick`, mỗi 20 s):** mốc đến hạn gần nhất ≤ hiện tại mà chưa chạy → trễ ≤ 5 phút thì chạy; trễ hơn (Server tắt / vừa bật lại) → **không chạy bù**, `lastResult = "Bỏ lỡ lúc HH:mm (máy chủ không chạy)"`. Lịch một lần đã chạy / bỏ lỡ → `enabled=false`. Mốc trước lúc tạo / sửa lịch không chạy bù. Chạy nhân danh người tạo, **kiểm lại quyền lúc chạy** (người tạo đã bị xóa / không còn được phân công phòng / `SHUTDOWN` mà không còn là ADMIN → không chạy, `lastResult` nêu lý do). Mục tiêu = mọi máy của phòng: `WAKE_ON_LAN` → máy offline; `SHUTDOWN` → máy online (bỏ qua máy đang thi); `LOCK_SCREEN`/`UNLOCK_SCREEN` → mọi máy (máy offline được lưu ý định khóa/mở như lệnh tay, áp dụng khi kết nối lại). Lỗi trạng thái (vd. ca thi không còn `DRAFT`, phòng đã có buổi học) → `lastResult = "Không chạy: <lý do>"`. Audit: dòng của lệnh như bình thường (người tạo, details thêm `schedule=#id`) + `SCHEDULE_RUN`; tạo/sửa/xóa: `CREATE_SCHEDULE` / `UPDATE_SCHEDULE` / `DELETE_SCHEDULE`. Sau mỗi lần chạy / tạo / sửa / xóa đẩy `/topic/schedules`.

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

### 13.2 `PUT /api/v1/system/terminology` — ADMIN
Body `{ "preset": "ENTERPRISE" }` (bộ có sẵn – các trường khác bị bỏ qua) hoặc `{ "preset": "CUSTOM", "manager": "…", "user": "…", "session": "…", "exam": "…", "userCode": "…" }`. Sai → 400; không phải ADMIN → 403. Thành công: lưu DB, audit `UPDATE_TERMINOLOGY`, gửi `0x0070 SET_TERMS` tới mọi máy đang kết nối (`docs/01`), trả bộ đã lưu. Thông báo lỗi / kết quả của Server (vd. "Phòng đang có buổi học khác", "Đã bắt đầu ca thi: gửi đề…") cũng dùng bộ từ hiện hành.

## 14. DANH SÁCH LỚP, MÃ PHÒNG & PHÒNG CHỜ (v1.8)

Luồng: giáo viên tạo **lớp** + nhập danh sách (mã, họ tên) → đưa **mã kích hoạt lớp** cho người dùng → người dùng mở cửa sổ "Vào buổi" trên máy trạm, kích hoạt lần đầu (mã + mã kích hoạt + tự đặt PIN 4–6 số) → các buổi sau chỉ cần **mã + PIN**. Giáo viên bắt đầu buổi (chọn lớp, tùy chọn) → hệ thống sinh **mã phòng** 6 ký tự (hiển thị `K7M-2QX`, hết hạn khi buổi kết thúc). Người có trong danh sách lớp vào thẳng; người ngoài danh sách / vào bằng mã phòng chờ ở **phòng chờ** để giáo viên Cho vào / Từ chối. Giao thức máy trạm: `docs/01` `0x0080`–`0x0082`.

Quyền với lớp: ADMIN mọi lớp; TEACHER chỉ lớp mình tạo (`owner_id`) – lớp của người khác → 404. Quyền với buổi / người vào buổi: ROOM (phòng của buổi).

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

## 6. WEBSOCKET STOMP

- **Endpoint:** `ws://<server>:8080/ws-lab` — **WebSocket thuần, KHÔNG dùng SockJS**.
- **Xác thực:** frame `CONNECT` mang header `Authorization: Bearer <token>` và header `clientId: <UUID>` (Mục 2.6). Server kiểm tra trong `ChannelInterceptor`; sai → từ chối CONNECT.
- **Phân quyền theo phòng (v1.5) – 2 lớp, cả hai bắt buộc:**
  1. **SUBSCRIBE (inbound):** chỉ các destination trong bảng dưới (so khớp **chính xác** bằng regex, id chỉ gồm chữ số; mọi ký tự đại diện `*`, `**`, `{}` hay đường dẫn lạ → từ chối). `/topic/rooms/{roomId}/thumbnails` (v1.6: cả `/layout`, `/session`, `/app-policy`) → phải được phân công `roomId`; `/topic/remote/{computerId}` → phòng **hiện tại** của máy; `/topic/exams/{examId}/*` → phòng của ca thi; các topic toàn cục (`/topic/computers/status`, `/topic/computers/metrics`, `/topic/alerts`, `/topic/broadcast`; v1.6: `/topic/app-blocks`, `/topic/schedules`; v1.7: `/topic/computers/events`) → cho đăng ký, lọc ở lớp 2. Bị từ chối → frame `ERROR` với `message` bắt đầu bằng `FORBIDDEN` (không chứa "token"/"unauthorized" → Admin App không hiểu nhầm là hết phiên) và **Spring đóng kết nối STOMP** → Admin App chỉ đăng ký topic của phòng có trong `/auth/me`.
  2. **Chiều ra (`clientOutboundChannel`):** **mọi** frame `MESSAGE` tới `/topic/**` do Server gắn native header **`lm-room-id: <roomId>`** (phòng của sự kiện; client nhìn thấy header này nhưng không cần dùng). Trước khi gửi xuống từng session, Server tra user của session: user không còn tồn tại → bỏ frame; ADMIN → giữ; TEACHER → chỉ giữ khi được phân công `lm-room-id`; frame **thiếu** header → chỉ ADMIN nhận (fail-closed). Thu hồi phân công có hiệu lực **ngay** với cả subscription đã mở. CONNECTED / RECEIPT / ERROR / heartbeat không bị lọc.
- **SEND (v1.5):** client chỉ được SEND tới `/app/remote/{computerId}/input`; SEND tới `/topic/**` (giả mạo sự kiện, tự đặt `lm-room-id`) → `ERROR FORBIDDEN`. Input chỉ được chuyển cho Agent khi user được phân công phòng hiện tại của máy **và** chính `clientId` của session đó đang mở phiên Remote (`POST /remote/start`) dưới cùng user; ngược lại bỏ qua + log WARN.
- **Broker:** Simple broker, prefix `/topic`; app prefix `/app`; heartbeat 10000/10000 ms.
- **Giới hạn (bắt buộc cấu hình):**
  - Chiều **Server → Admin** (frame remote Base64 ~100KB, 15 fps): `sendBufferSizeLimit = 4 MB`, `sendTimeLimit = 10 s`. Đây là giới hạn quyết định; để mặc định (512KB) thì Admin mạng chậm sẽ bị Server đóng WebSocket.
  - Chiều **Admin → Server** (input chuột/phím, rất nhỏ): `messageSizeLimit = 64 KB` (mặc định) là đủ.

| Destination | Hướng | Payload | Ghi chú |
| :--- | :---: | :--- | :--- |
| *(mọi `/topic/**`)* | S→Admin | – | v1.5: header `lm-room-id` = phòng của sự kiện; giáo viên chỉ nhận frame của phòng được phân công |
| `/topic/computers/status` | S→Admin | `{"computerId":1,"roomId":1,"computerName":"LAB01-PC01","status":"ONLINE","ipAddress":"192.168.1.101","timestamp":"..."}` | Khi máy online/offline/khóa/vào thi. Có `roomId` để Dashboard thêm được thẻ cho máy **mới đăng ký** vào đúng phòng |
| `/topic/computers/metrics` | S→Admin | `{"computerId":1,"cpuPercent":35.5,"ramPercent":60.0,"diskPercent":45.1,"timestamp":"..."}` | Mỗi 2s / máy |
| `/topic/exams/{examId}/alerts` | S→Admin | `{"examId":7,"computerId":1,"computerName":"LAB01-PC01","violationType":"MULTI_MONITOR","details":"Screens=2","detectedAt":"..."}` | Còi báo động đỏ (cùng tên trường với `violations` ở 4.6) |
| `/topic/exams/{examId}/submissions` | S→Admin | `{"examId":7,"computerId":1,"computerName":"LAB01-PC01","studentCode":"22IT123","studentName":"Nguyễn Văn A","correctCount":8,"totalQuestions":10,"score":8.0,"autoSubmitted":false,"submittedAt":"..."}` | Bảng điểm realtime (cùng cấu trúc với `submissions` ở 4.6) |
| `/topic/broadcast` | S→Admin | `{"active":false,"roomId":1,"ownerUsername":"teacher","computerIds":null,"source":"STUDENT","sourceComputerId":12,"sourceComputerName":"LAB01-PC12","timestamp":"..."}` | Mỗi lần bắt đầu/dừng phát bài giảng (v1.6: `source` = `TEACHER`/`STUDENT`, Mục 3.1) |
| `/topic/exams/{examId}/status` | S→Admin | `{"examId":7,"roomId":1,"status":"ENDING","timestamp":"..."}` | Mỗi lần ca đổi `ACTIVE`/`ENDING`/`FINISHED` (kể cả do hẹn giờ) |
| `/topic/remote/{computerId}` | S→Admin | `{"computerId":1,"seq":1024,"jpegBase64":"/9j/4AAQ..."}` | Frame remote. **JPEG mã hóa Base64** trong JSON |
| `/topic/alerts` | S→Admin | `{"event":"OPENED","alert":{...DTO như Mục 8.1...}}` | (v1.3) `event` ∈ `OPENED` (mở cảnh báo), `RESOLVED` (đóng: hạ dưới ngưỡng − 5, máy mất kết nối, hoặc tắt quy tắc), `ACKED` (có người xác nhận) |
| `/topic/rooms/{roomId}/thumbnails` | S→Admin | `{"computerId":1,"jpegBase64":"/9j/...","timestamp":"..."}` | Ảnh màn hình thu nhỏ (v1.2, Mục 2.7). Chỉ gửi khi phòng có người xem |
| `/topic/rooms/{roomId}/layout` | S→Admin | Sơ đồ phòng như Mục 9.1 | (v1.6) Sau mỗi `PUT /layout` |
| `/topic/rooms/{roomId}/session` | S→Admin | `{"active":true,"roomId":1,"session":{...SessionDto...},"presentCount":23,"onlineCount":22,"totalComputers":30}` | (v1.6) Bắt đầu / kết thúc buổi (`active=false`, `session` = buổi vừa kết thúc) và mỗi khi máy vào / ra trong buổi đang mở |
| `/topic/rooms/{roomId}/participants` | S→Admin | `{"sessionId":12,"participants":[...ParticipantDto...]}` | (v1.8) Danh sách người vào buổi đang mở (đủ cả danh sách) mỗi khi có người xin vào / được cho vào / bị từ chối / rời máy. Kết thúc buổi → `participants: []` |
| `/topic/rooms/{roomId}/app-policy` | S→Admin | PolicyDto như Mục 10.1 | (v1.6) Sau mỗi lần đổi chế độ tập trung (REST hoặc lịch hẹn giờ) |
| `/topic/app-blocks` | S→Admin | AppBlockDto như Mục 10.3 | (v1.6) Mỗi gói `APP_BLOCKED` được lưu (đã qua rate limit) |
| `/topic/computers/events` | S→Admin | `{"type":"FAILSAFE","computerId":5,"roomId":1,"computerName":"LAB01-PC05","timestamp":"...", ...}` – thêm theo `type`: `FAILSAFE` → `silenceSeconds, states, count, at, relocked`; `MESSAGE_READ` → `messageId, readAt`; `POWER_SCHEDULED` → `action, delaySeconds, executeAt`; `POWER_CANCELLED` → `action` | (v1.7) Sự kiện riêng từng máy, gắn header phòng (lọc như các topic toàn cục khác) |
| `/topic/schedules` | S→Admin | `{"scheduleId":3,"roomId":1,"lastRunAt":"...","lastResult":"...","enabled":true,"nextRunAt":"..."}`; xóa: `{"scheduleId":3,"roomId":1,"deleted":true}` | (v1.6) Sau mỗi lần chạy / tạo / sửa / xóa lịch |
| `/app/remote/{computerId}/input` | Admin→S | Đúng định dạng `INPUT_EVENT` (`docs/01` Mục 3) | Server chuyển nguyên văn qua TCP `0x0013` |

> Base64 làm tăng ~33% kích thước nhưng tránh hoàn toàn các lỗi binary frame của STOMP; trong LAN/localhost băng thông dư thừa (xem ADR-010).
