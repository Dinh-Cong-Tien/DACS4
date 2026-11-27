# SPECIFICATION: CUSTOM TCP SOCKET PROTOCOL (v1.1)

> **Áp dụng cho:** Giao tiếp Socket TCP giữa `agent/` (C#) và `server/` (Java) trên Port `8888`, và định dạng datagram UDP Multicast (Mục 7).
> **Byte Order:** Big-Endian (Network Byte Order).
> **Encoding JSON:** UTF-8, không BOM. Tên trường dùng `camelCase`.

---

## 1. CẤU TRÚC KHUNG GÓI TIN (8-BYTE FIXED HEADER + PAYLOAD)

```
 0                   1                   2                   3
 0 1 2 3 4 5 6 7 8 9 0 1 2 3 4 5 6 7 8 9 0 1 2 3 4 5 6 7 8 9 0 1
+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+
|       Magic Number (0x4C4D)   |          Opcode (Type)        |
+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+
|                       Payload Length (N Bytes)                |
+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+
|                   Dynamic Payload (N Bytes)                   |
|                  (JSON UTF-8 hoặc Binary JPEG)                |
+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+
```

1. **Magic Number (2B, uint16):** Cố định `0x4C4D` (ASCII `'L'`,`'M'`).
2. **Opcode (2B, uint16):** Loại thông điệp (Mục 2). Java phải đọc dạng unsigned (`readUnsignedShort()`).
3. **Payload Length (4B, uint32):** Độ dài $N$ của payload (0 nếu không có).
   - **Giới hạn:** `0 ≤ N ≤ 8 388 608` (8 MB, cấu hình `TCP_MAX_PAYLOAD_BYTES`). Vượt quá hoặc âm (khi đọc bằng `int` Java) → **ngắt kết nối ngay** (chống OOM).
4. **Payload (N bytes):** JSON UTF-8 hoặc binary JPEG tùy opcode.

---

## 2. BẢNG DANH MỤC OPCODES

| Opcode | Tên | Hướng | Payload | Mô tả |
| :---: | :--- | :---: | :---: | :--- |
| `0x0001` | `PING` | A→S | 0 byte | Nhịp tim mỗi 3s |
| `0x0002` | `PONG` | S→A | 0 byte | Phản hồi PING |
| `0x0003` | `METRICS_REPORT` | A→S | JSON | % CPU, RAM, Disk mỗi 2s |
| `0x0004` | `HANDSHAKE_REQ` | A→S | JSON | **Gói đầu tiên bắt buộc**: MAC, tên máy, token, specs |
| `0x0005` | `HANDSHAKE_RESP` | S→A | JSON | Chấp thuận / từ chối |
| `0x0010` | `START_REMOTE` | S→A | 0 byte / JSON tùy chọn (v1.6) | Bắt đầu stream màn hình; `{showcase}` đổi chữ nhãn minh bạch (Mục 3) |
| `0x0011` | `STOP_REMOTE` | S→A | 0 byte | Dừng stream |
| `0x0012` | `SCREEN_FRAME` | A→S | Binary JPEG | 1 frame màn hình (≤ 15 fps) |
| `0x0013` | `INPUT_EVENT` | S→A | JSON | Sự kiện chuột/phím từ Admin |
| `0x0014` | `START_THUMBNAILS` | S→A | JSON | Bắt đầu gửi ảnh màn hình thu nhỏ cho lưới giám sát (v1.2) |
| `0x0015` | `STOP_THUMBNAILS` | S→A | 0 byte | Dừng gửi ảnh thu nhỏ (v1.2) |
| `0x0016` | `THUMBNAIL_FRAME` | A→S | Binary JPEG | 1 ảnh màn hình thu nhỏ, ≤ 64 KB (v1.2) |
| `0x0020` | `START_EXAM` | S→A | JSON | Đề thi (KHÔNG có đáp án) + bật Kiosk |
| `0x0021` | `EXAM_VIOLATION` | A→S | JSON | Báo vi phạm |
| `0x0022` | `SUBMIT_EXAM` | A→S | JSON | Bài làm của thí sinh |
| `0x0023` | `END_EXAM` | S→A | JSON | Kết thúc ca thi: Agent tự nộp bài nếu chưa nộp |
| `0x0024` | `EXAM_RESULT` | S→A | JSON | Server xác nhận đã nhận bài → Agent đóng Kiosk |
| `0x0030` | `LOCK_MACHINE` | S→A | JSON (tùy chọn) | Khóa màn hình nhắc nhở; v1.7 thêm `from`, `autoUnlockSeconds` |
| `0x0031` | `UNLOCK_MACHINE` | S→A | 0 byte | Mở khóa màn hình |
| `0x0032` | `REBOOT` | S→A | 0 byte / JSON tùy chọn (v1.7) | Khởi động lại máy trạm; v1.7 `{delaySeconds, from, message}` = đếm ngược |
| `0x0033` | `SHUTDOWN` | S→A | 0 byte / JSON tùy chọn (v1.7) | Tắt máy trạm; payload như `REBOOT` |
| `0x0034` | `SHOW_MESSAGE` | S→A | JSON | Hiện thông báo của giáo viên trên máy trạm (v1.2); v1.7 thêm `messageId`, `level` |
| `0x0035` | `CANCEL_POWER` | S→A | 0 byte | (v1.7) Hủy lệnh khởi động lại / tắt máy đang đếm ngược |
| `0x0036` | `MESSAGE_ACK` | A→S | JSON | (v1.7) Sinh viên bấm "Đã hiểu" trên tin nhắn: `{"messageId":"m-1a2b"}` |
| `0x0040` | `GET_PROCESSES` | S→A | JSON | Yêu cầu danh sách tiến trình |
| `0x0041` | `PROCESS_LIST` | A→S | JSON | Trả danh sách tiến trình |
| `0x0042` | `KILL_PROCESS` | S→A | JSON | Yêu cầu tắt tiến trình |
| `0x0043` | `KILL_RESULT` | A→S | JSON | Kết quả tắt tiến trình |
| `0x0050` | `BROADCAST_START` | S→A | JSON | Bật cửa sổ xem bài giảng Multicast |
| `0x0051` | `BROADCAST_STOP` | S→A | 0 byte | Tắt cửa sổ xem bài giảng |
| `0x0060` | `APP_POLICY` | S→A | JSON | Kiểm soát ứng dụng: áp/bỏ chính sách chặn ứng dụng của phòng (v1.6) |
| `0x0061` | `APP_BLOCKED` | A→S | JSON | Agent báo vừa tắt (hoặc tắt thất bại) một ứng dụng bị cấm (v1.6) |
| `0x0070` | `SET_TERMS` | S→A | JSON | (v1.7) Bộ từ hiển thị "Môi trường sử dụng" vừa được quản trị viên đổi |
| `0x0080` | `STUDENT_JOIN` | A→S | JSON | (v1.8) Người dùng trên máy trạm xin vào buổi: MSSV + PIN / kích hoạt lần đầu / mã phòng |
| `0x0081` | `STUDENT_STATUS` | S→A | JSON | (v1.8) Trạng thái người dùng của máy trong buổi đang mở (chưa vào / chờ duyệt / đã vào / bị từ chối) |
| `0x0082` | `STUDENT_LEAVE` | A→S | 0 byte | (v1.8) Người dùng bấm "Rời buổi / Đăng xuất" trên máy trạm |

**Quy tắc chung:**
- Opcode không xác định → ghi log WARN và **bỏ qua** (không ngắt kết nối) để tương thích phiên bản.
- Payload JSON sai cú pháp → log WARN, bỏ qua gói đó.
- Opcode "0 byte" mà nhận $N > 0$ → vẫn phải đọc hết $N$ byte rồi bỏ qua payload (giữ đồng bộ luồng).

---

## 3. ĐẶC TẢ PAYLOAD JSON

### `0x0004 HANDSHAKE_REQ`
```json
{
  "macAddress": "00:1A:2B:3C:4D:5E",
  "computerName": "LAB01-PC05",
  "secretToken": "VKU_DACS4_LABMASTER_SECRET_2026",
  "roomId": 1,
  "agentVersion": "1.0.0",
  "windowsUser": "sv102220001",
  "specs": { "os": "Windows 11 Pro 64-bit", "cpu": "Intel Core i5-12400", "ramGb": 16.0, "diskGb": 512.0 }
}
```
- `macAddress`: IN HOA, phân cách `:`, 17 ký tự. Lấy từ **card mạng đang mang IP local của chính kết nối TCP** (`tcpClient.Client.LocalEndPoint`) – không lấy card ảo/VPN. Nếu IP đó là loopback (Server chạy cùng máy khi dev) hoặc MAC rỗng → lấy card Ethernet/Wi-Fi vật lý đầu tiên đang `Up`.
- `windowsUser` (v1.6, tùy chọn, ≤ 100 ký tự): tài khoản Windows đang chạy Agent (`Environment.UserName`, không kèm domain). Dùng cho **điểm danh**. Server cắt bớt nếu dài hơn, thiếu → `null`. Agent cũ không gửi vẫn hợp lệ.
- `failSafe` (v1.7, tùy chọn, mặc định `null`): Agent đã **tự mở khóa bằng Fail-safe 15 s** trong lúc mất Server (`docs/07` Mục 1d) và chưa báo được. Dạng `{"at":"2026-11-20T09:30:15.000+07:00","silenceSeconds":17.3,"states":["LOCKED","BROADCAST"],"count":1}` – `at` giờ máy trạm của lần kích hoạt gần nhất, `silenceSeconds` số giây không nhận gói Server lúc kích hoạt, `states` ⊆ `EXAM`/`LOCKED`/`BROADCAST`, `count` số lần kích hoạt từ lần báo trước. Agent gửi kèm **mọi** handshake cho tới khi một handshake chứa nó được chấp nhận. Server kẹp giá trị (silence 0–86 400, count 1–1 000, bỏ state lạ, `at` ≤ 40 ký tự), ghi audit `FAILSAFE_UNLOCK` và đẩy `/topic/computers/events` (`docs/03` Mục 6). Server cũ bỏ qua trường lạ.
- `roomId`, `agentVersion`, `specs`: tùy chọn. Thiếu `roomId` **hoặc `roomId` không tồn tại trong `computer_rooms`** → Server dùng `DEFAULT_ROOM_ID` và log WARN (không từ chối, tránh lỗi khóa ngoại).
- Máy đã đăng ký trước đó: Server **giữ nguyên `room_id` cũ** (giáo viên có thể đã chuyển phòng), chỉ gán phòng khi đăng ký lần đầu.
- IP máy trạm: Server lấy từ `socket.getInetAddress()`, Agent **không** tự khai báo.

### `0x0005 HANDSHAKE_RESP`
```json
{ "accepted": true, "computerId": 12, "heartbeatIntervalMs": 3000,
  "terms": { "preset": "GENERAL", "manager": "người quản lý", "user": "người dùng", "session": "phiên làm việc", "exam": "bài kiểm tra", "userCode": "mã người dùng" } }
```
- **v1.7 `terms` – "Môi trường sử dụng":** hệ thống vận hành chung cho mọi nơi (trường học, doanh nghiệp, trung tâm…); chỉ **cách gọi** vai trò / hoạt động là cấu hình được. Agent dùng các từ này trên mọi màn hình máy trạm (màn hình khóa "Máy tính đã được <manager> tạm khóa", tin nhắn "Thông báo từ <manager>", Kiosk "<userCode>", "<Exam> đã kết thúc"…), lưu đệm ở `%LOCALAPPDATA%\HybridLabMaster\terms.json` để dùng cả trước lần kết nối đầu. Mỗi trường 1–40 ký tự, không ký tự điều khiển; sai / thiếu → giữ bộ đang dùng. Quản trị viên đổi → Server gửi `0x0070 SET_TERMS` (cùng JSON như `terms`) tới mọi máy đang kết nối; cửa sổ mở sau đó dùng từ mới. Server cũ không gửi → bộ "Chung".
```json
{ "accepted": false, "reason": "INVALID_TOKEN" }
```
- `reason` ∈ `INVALID_TOKEN`, `INVALID_PAYLOAD`, `SERVER_FULL` (đã đủ `TCP_MAX_CLIENTS` phiên – Agent đợi 30s rồi thử lại).
- Khi từ chối: Server gửi RESP rồi đóng socket. Agent chờ **30 giây** mới thử lại (không phải 3s) để tránh spam.

### `0x0003 METRICS_REPORT`
```json
{ "cpu": 35.2, "ram": 58.0, "disk": 45.1 }
```
Đơn vị: **% đã sử dụng** (0–100), làm tròn 1 chữ số thập phân. `disk` = % dung lượng đã dùng của ổ hệ điều hành.
- **v1.7 – `broadcast` (chỉ có khi máy đang được yêu cầu xem trình chiếu):** `{"fps":9.5,"lossPercent":1.2,"lastFrameAgeMs":80,"state":"OK"}` – số khung hình hiển thị/giây và % khung bị mất (bộ ráp bỏ) trong 2 s gần nhất, tuổi khung cuối; `state` ∈ `OK`, `DEGRADED` (mất ≥ 20 %), `NO_SIGNAL` (chưa từng có / ≥ 5 s không có khung). Không trình chiếu → **không có** trường này. Server kiểm giá trị rồi chuyển vào sự kiện `/topic/computers/metrics` (`docs/03` Mục 6) để giảng viên biết máy nào không nhận được hình (sai card mạng, tường lửa UDP 5005, Wi-Fi chặn Multicast).

### `0x0013 INPUT_EVENT`
```json
{ "type": "mouse", "action": "move",  "x": 0.4512, "y": 0.6031 }
{ "type": "mouse", "action": "down",  "btn": 0, "x": 0.45, "y": 0.60 }
{ "type": "mouse", "action": "up",    "btn": 0, "x": 0.45, "y": 0.60 }
{ "type": "mouse", "action": "wheel", "delta": -120, "x": 0.45, "y": 0.60 }
{ "type": "key",   "action": "down",  "code": "KeyA" }
{ "type": "key",   "action": "up",    "code": "KeyA" }
```
- `x`, `y` ∈ [0, 1] tương đối với **màn hình chính** (clamp nếu vượt).
- `delta` (chỉ `wheel`): theo chuẩn Win32 – **dương = cuộn lên**, mỗi nấc = 120. Admin quy đổi từ `WheelEvent`: `delta = -Math.sign(e.deltaY) * 120` (mỗi sự kiện 1 nấc; `deltaY` của trình duyệt dương = cuộn xuống, đơn vị pixel). Agent truyền thẳng vào `mouseData`.
- `btn`: 0 = trái, 1 = giữa, 2 = phải (theo chuẩn `MouseEvent.button`).
- `code`: giá trị `KeyboardEvent.code` của trình duyệt. Agent ánh xạ sang Virtual-Key (bảng ở `docs/04` Mục 4). Mã không có trong bảng → bỏ qua.
- Không có action `click`: Admin gửi `down` rồi `up`.
- **v1.7 – gửi văn bản:** `{ "type": "text", "text": "Xin chào, …" }` (≤ 500 ký tự / sự kiện; Admin cắt đoạn dài thành nhiều sự kiện, không cắt đôi cặp surrogate). Agent gõ từng ký tự UTF-16 bằng `SendInput` + `KEYEVENTF_UNICODE` (không phụ thuộc bố cục bàn phím / bộ gõ tiếng Việt của máy trạm); `\n` → Enter, `\t` → Tab, ký tự điều khiển khác bị bỏ.

### `0x0014 START_THUMBNAILS` / `0x0015 STOP_THUMBNAILS` / `0x0016 THUMBNAIL_FRAME` (v1.2 – lưới giám sát màn hình)
```json
{ "intervalMs": 2000, "width": 320 }
```
- Server gửi `START_THUMBNAILS` cho mọi máy online của phòng khi phòng đó có **ít nhất 1** Admin đang mở lưới giám sát; gửi `STOP_THUMBNAILS` khi người xem cuối cùng rời đi (`docs/03` Mục 2.7).
- Agent: cứ `intervalMs` (kẹp 1000–10000) chụp màn hình chính, thu nhỏ về rộng `width` px (kẹp 160–480, giữ tỉ lệ), nén JPEG chất lượng ~50 và gửi `THUMBNAIL_FRAME` (payload = byte JPEG thô, **≤ 64 KB**; lớn hơn → giảm chất lượng hoặc bỏ ảnh đó).
- Ảnh không đổi so với ảnh đã gửi (phát hiện thay đổi lưới luma – ADR-013) → **không gửi**, nhưng tối đa 10 s vẫn gửi lại 1 ảnh (keyframe) để Admin mới mở thấy hình ngay.
- **v1.7 – tham số thích ứng theo số máy online của phòng:** ≤ 10 máy → `{"intervalMs":1500,"width":360}`; 11–30 → `{"intervalMs":2000,"width":320}`; > 30 → `{"intervalMs":3000,"width":288}`. Máy vào phòng làm số máy vượt ngưỡng sang bậc khác → Server gửi lại `START_THUMBNAILS` (tham số mới) cho cả phòng; cùng bậc → chỉ gửi cho máy vừa vào.
- `START_THUMBNAILS` lặp lại (vd. sau khi kết nối lại) là idempotent: chỉ cập nhật `intervalMs`/`width`. Mất kết nối TCP → Agent tự dừng; Server gửi lại khi khôi phục (Mục 4).
- Server nhận `THUMBNAIL_FRAME` > 64 KB hoặc từ máy thuộc phòng không có người xem → bỏ qua (không ngắt kết nối).

### `0x0020 START_EXAM` (Zero-Knowledge – KHÔNG BAO GIỜ có `correctAnswer`)
```json
{
  "examId": 7,
  "title": "Kiểm tra 15p Kiến trúc Máy tính",
  "durationMinutes": 15,
  "remainingSeconds": 900,
  "questions": [
    { "id": 1, "question": "Cổng HTTP mặc định là?", "options": ["A. 21", "B. 80", "C. 443"] }
  ]
}
```
- `remainingSeconds`: Server tính từ `started_at`, **kẹp về ≥ 0** → Agent kết nối lại giữa giờ vẫn còn đúng thời gian. Agent nhận `remainingSeconds = 0` → không hiện đề, **tự nộp ngay** (`autoSubmitted = true`) nếu đã có `ExamSession`.
- Nếu Agent đã có `ExamSession` cùng `examId` (gửi lại do reconnect) → **giữ nguyên** đáp án đang chọn, chỉ cập nhật đồng hồ.
- Nếu `ExamSession` cùng `examId` **đã nộp nhưng chưa nhận `EXAM_RESULT`** → không mở lại màn hình câu hỏi; hiện "Đang nộp bài..." và gửi lại `SUBMIT_EXAM` **nếu chưa gửi trên kết nối hiện tại** (tối đa 1 lần / kết nối – `docs/04` Mục 3; Server trả `DUPLICATE` nếu bài đã được lưu).
- Chưa có `ExamSession` mà nhận `remainingSeconds = 0` → bỏ qua (không tạo phiên, không nộp).
- Đang giữ `ExamSession` của `examId` **khác** → bỏ phiên cũ (ca cũ chắc chắn đã kết thúc vì mỗi phòng chỉ 1 ca `ACTIVE`/`ENDING`), mở phiên mới.
- **Phiên mồ côi:** sau `HANDSHAKE_RESP` mà 5 giây không nhận `START_EXAM`/`END_EXAM` cho phiên đang giữ (ca đã `FINISHED` trong lúc Agent offline) → gửi `SUBMIT_EXAM` ngầm (không mở Kiosk; chỉ khi chưa gửi trên kết nối này); nhận `EXAM_RESULT` bất kỳ → xóa phiên. Hết giờ của phiên khi Kiosk không mở → nộp ngầm, không mở lại Kiosk.

### `0x0021 EXAM_VIOLATION`
```json
{ "examId": 7, "violationType": "MULTI_MONITOR", "details": "Screens=2" }
```
`violationType` ∈ `VM_DETECTED`, `MULTI_MONITOR`, `FOCUS_LOST`. (`AGENT_DISCONNECTED` do Server tự ghi – Agent gửi giá trị này hoặc giá trị lạ → Server bỏ qua.) `VM_DETECTED` gửi **tối đa 1 lần / `examId`** (không gửi lại mỗi lần reconnect).
Server chỉ ghi khi `examId` là ca `ACTIVE`/`ENDING` **của đúng phòng máy gửi**; ngược lại log WARN và bỏ qua.

### `0x0022 SUBMIT_EXAM`
```json
{
  "examId": 7,
  "studentCode": "22IT123",
  "studentName": "Nguyễn Văn A",
  "autoSubmitted": false,
  "answers": [ { "questionId": 1, "selected": "B" } ]
}
```
- `selected`: 1 chữ cái in hoa (`A`–`F`) hoặc `null` nếu bỏ trống.
- `autoSubmitted = true` khi hết giờ hoặc nhận `END_EXAM`. Tự nộp khi sinh viên chưa nhập thông tin → `studentCode = "UNKNOWN"`, `studentName` = tên máy (Server lưu bình thường; giáo viên đối chiếu theo tên máy).

### `0x0023 END_EXAM`
```json
{ "examId": 7 }
```
Agent đang thi → tự nộp (`autoSubmitted = true`). Agent không mở Kiosk (ví dụ Fail-safe vừa đóng) nhưng còn `ExamSession` chưa nộp của `examId` này → cũng tự nộp ngay. Không có `ExamSession` → bỏ qua. Phiên đang chờ kết quả và đã gửi `SUBMIT_EXAM` trên kết nối này → không gửi lại.

### `0x0024 EXAM_RESULT`
```json
{ "examId": 7, "status": "ACCEPTED", "score": 8.0 }
```
`status` ∈ `ACCEPTED`, `DUPLICATE` (đã nộp trước đó), `EXAM_NOT_ACTIVE` (ca không còn nhận bài: `DRAFT`/`FINISHED`, không tồn tại, hoặc không thuộc phòng của máy). Cả 3 trường hợp Agent đều đóng Kiosk. Phiên đã `Done` mà nhận thêm `EXAM_RESULT` (ví dụ `DUPLICATE` của lần gửi lại) → bỏ qua. Bài nộp được nhận khi ca `ACTIVE` **hoặc `ENDING`**.
`score` chỉ trả tổng điểm (không tiết lộ đáp án từng câu).

### `0x0030 LOCK_MACHINE`
```json
{ "message": "Vui lòng tập trung nghe giảng", "from": "Nguyễn Văn A", "autoUnlockSeconds": 600 }
```
Payload có thể rỗng (N = 0) → Agent dùng thông báo mặc định.
- v1.7: `from` (họ tên giáo viên khóa, ≤ 100 ký tự) và `autoUnlockSeconds` (khóa có thời hạn, 1–14 400; thiếu / ngoài khoảng → không đếm ngược). Màn hình khóa hiện "Khóa bởi Nguyễn Văn A lúc 09:30 · Tự mở khóa sau 09:59 (lúc 09:40)". **Server** là bên mở khóa khi hết hạn (gửi `UNLOCK_MACHINE`); đếm ngược trên Agent chỉ để hiển thị. Khi khôi phục sau kết nối lại, Server gửi `autoUnlockSeconds` = số giây **còn lại**.
- v1.8.4: payload không đổi, chỉ đổi cách Agent khóa. Agent **không che màn hình** nữa: màn hình giữ nguyên, bàn phím và chuột vật lý bị chặn, Điều khiển từ xa vẫn dùng được (`docs/04` Mục 3). `message` / `from` / giờ tự mở khóa hiện trong bong bóng khay hệ thống.

### `0x0032 REBOOT` / `0x0033 SHUTDOWN` – payload tùy chọn (v1.7)
```json
{ "delaySeconds": 60, "from": "Quản trị viên IT", "message": "Bảo trì phòng máy" }
```
- Thiếu payload (Server cũ) → như trước: `shutdown /t 5`. `delaySeconds` kẹp 0–600. Agent chạy `shutdown /r|/s /t N /c "<from>: <message>"` (bỏ dấu `"` / ký tự điều khiển, ≤ 200 ký tự) và hiện hộp đếm ngược đỏ "Máy sắp tắt · Tắt máy sau 00:59 – lưu bài ngay" (không lấy focus, nằm trên Kiosk / màn hình khóa).
- `0x0035 CANCEL_POWER` (0 byte): Agent chạy `shutdown /a`, đóng hộp đếm ngược và báo "Giảng viên đã hủy lệnh – máy tiếp tục hoạt động bình thường".

### `0x0034 SHOW_MESSAGE` (v1.2)
```json
{ "message": "Còn 5 phút nữa hết giờ, các em kiểm tra lại bài", "from": "Nguyễn Văn A", "durationSeconds": 15,
  "messageId": "m-0a1b2c3d4e5f", "level": "WARNING" }
```
- v1.7: `messageId` (≤ 40 ký tự ASCII in được, sai → bỏ) và `level` ∈ `INFO` (xanh, mặc định) / `WARNING` (vàng) / `URGENT` (đỏ, **không tự đóng, không có nút ×** – sinh viên phải bấm "Đã hiểu"). Có `messageId` → nút đổi thành **"Đã hiểu"**, bấm → Agent gửi `0x0036 MESSAGE_ACK {"messageId":"m-0a1b2c3d4e5f"}`; đóng bằng × hoặc tự hết giờ → không gửi. Server chỉ chấp nhận ACK của máy có trong danh sách nhận, 1 lần / máy, trong 24 h, và đẩy sự kiện `MESSAGE_READ` (`docs/03` Mục 6).
- `message`: 1–500 ký tự (bắt buộc). `from`: họ tên giáo viên gửi. `durationSeconds`: 5–120 (mặc định 15). Server đã kiểm tra các giới hạn này; Agent vẫn phòng thủ: `message` rỗng → bỏ qua gói, dài hơn 500 → cắt còn 500, `from` rỗng → "Giáo viên", `durationSeconds` ngoài khoảng → kẹp về 5–120.
- Agent hiện một hộp thông báo **không chặn** (không cướp focus bàn phím, không có hook), luôn nằm trên cùng – kể cả trên Kiosk thi và màn hình khóa – ở góc dưới phải màn hình chính, có nút Đóng, tự đóng sau `durationSeconds`. Tin mới đến khi tin cũ còn hiện → thay nội dung và đặt lại thời gian (không chồng nhiều hộp).
- Không đổi trạng thái máy; không ảnh hưởng Fail-safe.

### `0x0040 GET_PROCESSES` / `0x0041 PROCESS_LIST`
```json
{ "requestId": "b7e1c2" }
```
```json
{ "requestId": "b7e1c2", "processes": [ { "pid": 1042, "processName": "chrome.exe", "memoryMb": 420.5 } ] }
```
Top 30 tiến trình theo RAM (`WorkingSet64`), sắp xếp giảm dần.
- **v1.7:** mỗi dòng thêm `cpuPercent` (% của cả máy, đo bằng 2 lần đọc `TotalProcessorTime` cách 0,5 s; `null` nếu không đọc được), `windowTitle` (tiêu đề cửa sổ chính, ≤ 120 ký tự, `null` với tiến trình chạy nền) và `isProtected` (Agent sẽ từ chối kết thúc – cùng danh sách bảo vệ 36 tên của Kiểm soát ứng dụng + chính Agent). Danh sách = top 30 theo RAM **∪ mọi tiến trình ≥ 5 % CPU** (tiến trình ngốn CPU nhưng ít RAM không bị giấu).

### `0x0042 KILL_PROCESS` / `0x0043 KILL_RESULT`
```json
{ "requestId": "c91f00", "pid": 1042 }
```
```json
{ "requestId": "c91f00", "pid": 1042, "success": false, "message": "PROTECTED_PROCESS" }
```
`message` ∈ `OK`, `NOT_FOUND`, `ACCESS_DENIED`, `PROTECTED_PROCESS`.

### `0x0050 BROADCAST_START`
```json
{ "group": "239.255.42.99", "port": 5005 }
```
Giá trị lấy từ cấu hình Server (`MULTICAST_GROUP_IP`, `MULTICAST_PORT`). Agent **dùng group/port trong payload**; `MulticastGroup`/`MulticastPort` trong `appsettings.json` chỉ là giá trị dự phòng khi payload rỗng.
v1.8.1: thêm tùy chọn `senderHosts` (mảng IPv4 của máy Admin, ≤ 16) + `senderPort` – Agent gửi gói chào RX_HELLO về đó để nhận được hình gửi thẳng khi khác mạng (Mục 7.2). Agent cũ bỏ qua 2 trường này.

### `0x0010 START_REMOTE` – payload tùy chọn (v1.6)
Mặc định 0 byte như cũ. Từ v1.6 Server có thể gửi kèm JSON:
```json
{ "showcase": true }
```
- `showcase: true` → màn hình máy này **đang được chiếu cho cả lớp** (Student Showcase). Agent vẫn stream như Remote bình thường, chỉ đổi chữ trên nhãn minh bạch thành "Màn hình của bạn đang được chiếu cho cả lớp".
- `showcase: false` hoặc payload rỗng → nhãn thường "Giáo viên đang xem và điều khiển màn hình".
- Gửi lại `START_REMOTE` khi đang stream là **idempotent** (chỉ cập nhật nhãn, không khởi động lại capture). Agent cũ bỏ qua payload (đọc hết N byte – quy tắc chung Mục 2).

### `0x0060 APP_POLICY` (v1.6 – Kiểm soát ứng dụng)
```json
{ "mode": "BLACKLIST", "processes": ["zalo.exe", "discord.exe"], "message": "Giờ thực hành: không dùng ứng dụng chat" }
```
- `mode` ∈ `OFF` (bỏ chặn), `BLACKLIST` (tắt các ứng dụng có trong `processes`), `WHITELIST` (chỉ cho phép ứng dụng có cửa sổ nằm trong `processes`; các ứng dụng **có cửa sổ** khác bị tắt).
- `processes`: tên file thực thi, chữ thường, đuôi `.exe`, khớp `^[a-z0-9._+ -]{1,60}\.exe$`, tối đa 200 mục. Server chuẩn hóa trước khi gửi; Agent vẫn tự lọc mục sai.
- `message`: tùy chọn, ≤ 200 ký tự, hiện cho sinh viên khi một ứng dụng bị tắt.
- Agent **không bao giờ** tắt danh sách tiến trình được bảo vệ (tiến trình hệ thống, `explorer.exe`, chính `LabAgent.exe`… – `docs/04` Mục 13), kể cả khi có trong `processes`.
- Mỗi gói thay thế toàn bộ chính sách trước. Server gửi lại khi máy kết nối lại (`StateRestorer`). Fail-safe (Server im lặng ≥ 15 s) → Agent **tạm ngưng** chặn cho tới khi nhận `APP_POLICY` mới.

### `0x0061 APP_BLOCKED` (v1.6)
```json
{ "processName": "zalo.exe", "windowTitle": "Zalo", "action": "KILLED", "error": null, "timestamp": "2026-11-20T08:15:30" }
```
- `action` ∈ `KILLED`, `FAILED` (không tắt được – vd. thiếu quyền; `error` là lý do ngắn).
- `windowTitle` ≤ 200 ký tự, có thể rỗng. `timestamp` giờ địa phương của Agent, ISO-8601 không múi giờ.
- Agent giới hạn **1 gói / tên tiến trình / 10 giây** (ứng dụng tự mở lại liên tục không làm ngập Server). Server giới hạn thêm 30 gói / máy / phút.

### `0x0080 STUDENT_JOIN` (v1.8 – Danh sách lớp + Mã phòng)
Ba cách vào buổi (trường `mode`):
```json
{ "mode": "PIN",      "studentCode": "2251220001", "pin": "482913" }
{ "mode": "ACTIVATE", "studentCode": "2251220001", "activationCode": "ABCD-EFGH", "pin": "482913" }
{ "mode": "CODE",     "roomCode": "K7M-2QX", "studentCode": "2251220001", "fullName": "Nguyễn Văn An" }
```
- `studentCode` 1–20 ký tự `[A-Za-z0-9._-]` (Server bỏ khoảng trắng 2 đầu, so khớp **không phân biệt hoa thường**, lưu chữ hoa). `pin` 4–6 chữ số. `activationCode` / `roomCode`: bỏ `-` và khoảng trắng, đổi chữ hoa trước khi so.
- **PIN:** Server tìm mọi dòng `students` có mã này và `pin_hash` khớp (BCrypt). Có dòng thuộc **lớp của buổi** → `ADMITTED` ngay (`inRoster`, `verified`). Chỉ khớp ở lớp khác / buổi không gắn lớp → `PENDING` (`verified`, không `inRoster`). Không khớp → lỗi `"Mã hoặc PIN không đúng"`; mã có trong danh sách nhưng chưa có PIN → lỗi `"Tài khoản chưa kích hoạt – chọn Kích hoạt lần đầu"`.
- **ACTIVATE:** lớp có `activation_code` này + dòng `students` có mã này trong lớp đó. Đã có PIN → lỗi `"Tài khoản đã kích hoạt – quên PIN thì nhờ <manager> đặt lại"`. Hợp lệ → lưu `pin_hash`, `activated_at`, rồi xử lý như PIN. Kích hoạt được cả khi phòng không có buổi đang mở (chỉ đặt PIN, trả `state` hiện tại).
- **CODE (khách / người chưa có tài khoản):** `roomCode` phải là mã của buổi **đang mở của phòng chứa máy này**; `fullName` 2–100 ký tự. Luôn → `PENDING` (`verified = false`; `inRoster` = mã có trong lớp của buổi, chỉ để giáo viên tham khảo).
- Chống dò: tối đa **5 lần sai / máy / 5 phút** (sai PIN, sai mã kích hoạt, sai mã phòng); quá → lỗi kèm `retryAfterSeconds`.
- Một người chỉ ở **một máy**: vào ở máy khác → dòng cũ chuyển sang máy mới, máy cũ nhận `STUDENT_STATUS` `NONE`. Một máy chỉ có **một người**: người khác vào trên máy đó → người trước bị cho rời (`left_at`) và máy nhận trạng thái của người mới.
- Người bị `REJECTED` xin vào lại → `PENDING` lần nữa (vẫn tính giới hạn sai). Người đã `ADMITTED` gửi lại (vd. sau khi Agent khởi động lại) → giữ `ADMITTED`.
- Server trả lời **luôn** bằng `0x0081 STUDENT_STATUS` (có `error` khi thất bại; khi đó `state` là trạng thái đang có của máy).

### `0x0081 STUDENT_STATUS` (v1.8)
```json
{ "state": "ADMITTED",
  "session": { "id": 12, "title": "Thực hành Lab 302 – 22/11", "className": "DACS4 – Nhóm 1", "teacher": "Giảng viên Thực hành" },
  "student": { "code": "2251220001", "name": "Nguyễn Văn An" },
  "error": null, "retryAfterSeconds": 0 }
```
- `state` ∈ `NONE` (máy chưa có người vào buổi), `PENDING` (đang ở phòng chờ), `ADMITTED`, `REJECTED`.
- `session` = buổi đang mở của phòng chứa máy; `null` = phòng không có buổi → Agent ẩn mục "Vào buổi" và đóng cửa sổ đăng nhập. `className` `null` khi buổi không gắn lớp; `teacher` = họ tên người mở buổi (`null` nếu mở bằng lịch).
- `student` có khi `state` ≠ `NONE`.
- Server gửi khi: máy kết nối xong (`StateRestorer`), buổi bắt đầu / kết thúc (mọi máy của phòng; đổi mã phòng thì không gửi), giáo viên **Cho vào / Từ chối**, trả lời `STUDENT_JOIN` / `STUDENT_LEAVE`, người dùng bị thay bởi người khác / chuyển sang máy khác, máy bị chuyển phòng.
- Agent **không lưu PIN**; chỉ giữ `student` trong bộ nhớ để điền sẵn mã + họ tên ở màn hình làm bài (Kiosk).

### `0x0082 STUDENT_LEAVE` (v1.8)
0 byte. Server đặt `left_at` cho người đang ở máy (nếu có) rồi trả `STUDENT_STATUS` `NONE`.

---

## 4. LUỒNG PHIÊN KẾT NỐI (SESSION LIFECYCLE)

1. Agent mở TCP → gửi ngay `HANDSHAKE_REQ`.
2. Server: nếu **trong 5 giây** không nhận được `HANDSHAKE_REQ`, hoặc gói đầu tiên không phải `0x0004` → đóng socket.
3. Server kiểm token → đăng ký/cập nhật bảng `computers` → gửi `HANDSHAKE_RESP`.
4. Sau khi accepted: Server **khôi phục trạng thái** cho máy (`StateRestorer`, chạy trong lock của phòng – `docs/05` Mục 5 – để không chạy xen với bắt đầu/kết thúc ca thi), theo thứ tự ưu tiên:
   1. Phòng đang có ca thi `ACTIVE` và máy chưa nộp → gửi `START_EXAM` (với `remainingSeconds` mới) và đặt `computers.status = IN_EXAM`. **Dừng.**
   2. Phòng có ca thi `ENDING` (đang chờ 10s nhận bài) và máy chưa nộp → gửi `END_EXAM` (Agent còn `ExamSession` sẽ tự nộp ngay), `status = IN_EXAM`. **Dừng.**
   3. Nếu `computers.lock_requested = true` → gửi `LOCK_MACHINE` (kèm `lock_message`) và đặt `status = LOCKED`; ngược lại `status = ONLINE`.
   4. **Sau nhánh nào ở trên cũng vậy** (kể cả 1, 2): nếu phòng đang phát bài giảng → gửi `BROADCAST_START` (máy đang thi/khóa sẽ ghi nhớ và chỉ hiện bài giảng khi trở về bình thường – `docs/04` Mục 0).
   5. Nếu máy còn người xem remote (`RemoteSessionManager`) → gửi `START_REMOTE` (Agent rớt mạng/khởi động lại giữa lúc giáo viên đang xem thì modal tự có hình lại). (v1.6) Máy là **nguồn** của buổi chiếu màn hình sinh viên → gửi một gói `START_REMOTE {"showcase":true}` (kể cả khi không ai đang xem Remote).
   6. Nếu phòng của máy đang có người mở lưới giám sát màn hình → gửi `START_THUMBNAILS` (v1.2).
   7. (v1.6) Phòng đã từng có chính sách chế độ tập trung → gửi `APP_POLICY` (kể cả `OFF`, để Agent rớt mạng < 15 s không giữ chính sách cũ). Phòng chưa từng có → không gửi.
   8. (v1.6) Phòng đang có buổi học mở → Server ghi điểm danh cho máy (dùng `windowsUser` của `HANDSHAKE_REQ`); không gửi gói nào.
   Ghi chú (v1.6): bước 4 chỉ gửi `BROADCAST_START` nếu máy thuộc tập máy đang được chiếu (`docs/03` Mục 3.1).
   Trạng thái khóa được lưu trong **DB** (cột `lock_requested`), nên vẫn khôi phục được kể cả khi chính Server vừa khởi động lại.
5. Agent gửi `PING` mỗi 3s, `METRICS_REPORT` mỗi 2s.
6. **Bất kỳ** gói hợp lệ nào nhận được đều tính là "còn sống" (cả hai phía).
7. Cùng MAC kết nối lại khi phiên cũ còn → Server đóng phiên cũ, giữ phiên mới.

---

## 5. TEST VECTORS (BẮT BUỘC CÓ UNIT TEST Ở CẢ JAVA VÀ C#)

> **Lưu ý:** Test so khớp byte cho **bộ đóng gói khung** với chuỗi payload cho sẵn. KHÔNG so byte của JSON do serializer sinh ra (C#/Java có thể in `60.0` thành `60`).

### Vector 1: PING (`0x0001`, 0 byte) – 8 bytes
```text
4C 4D 00 01 00 00 00 00
```

### Vector 2: PONG (`0x0002`, 0 byte) – 8 bytes
```text
4C 4D 00 02 00 00 00 00
```

### Vector 3: METRICS_REPORT (`0x0003`, payload `{"cpu":25.5,"ram":60.0}` = 23 bytes = `0x17`)
```text
4C 4D 00 03 00 00 00 17 7B 22 63 70 75 22 3A 32 35 2E 35 2C 22 72 61 6D 22 3A 36 30 2E 30 7D
```

### Vector 4: LOCK_MACHINE (`0x0030`, 0 byte)
```text
4C 4D 00 30 00 00 00 00
```

### Vector 5 (âm): Magic sai → decoder phải ném lỗi / đóng kết nối
```text
4C 4E 00 01 00 00 00 00
```

### Vector 6 (âm): Length vượt giới hạn (`0x7FFFFFFF`) → đóng kết nối, KHÔNG cấp phát bộ nhớ
```text
4C 4D 00 03 7F FF FF FF
```

### Vector 7 (chống dính/phân mảnh gói)
- Ghép Vector 1 + Vector 3 + Vector 2 thành 1 mảng 47 bytes, đưa vào decoder → phải ra đúng 3 gói theo thứ tự.
- Đưa Vector 3 vào decoder **từng byte một** (stream giả lập phân mảnh) → vẫn ra đúng 1 gói METRICS.

---

## 6. QUY CÁCH ĐỌC / GHI SOCKET

### Đọc (chống dính gói)
1. Đọc **đủ** 8 bytes header (Java: `DataInputStream.readFully`; C#: `Stream.ReadExactly` (.NET 7+) hoặc vòng lặp tới khi đủ). **Cấm** `readLine()`, cấm giả định 1 lần `read()` trả đủ.
2. Kiểm tra `Magic == 0x4C4D`, sai → đóng kết nối.
3. Kiểm tra `0 ≤ N ≤ MAX_PAYLOAD`, sai → đóng kết nối.
4. Đọc đủ $N$ bytes → chuyển cho handler theo opcode → quay lại bước 1.

### Ghi (chống xen kẽ khung)
- Mỗi socket có **đúng một khóa ghi** (Java: `synchronized`/`ReentrantLock` trong `ClientSession.send()`; C#: `SemaphoreSlim(1,1)` trong `AgentClient.SendAsync()`).
- Header + payload phải được ghi **trong cùng một lần giữ khóa**. Nếu không, luồng PING, luồng METRICS và luồng SCREEN_FRAME ghi đồng thời sẽ làm hỏng khung gói.
- Bật `TCP_NODELAY = true` ở cả hai phía để giảm trễ remote.

---

## 7. ĐỊNH DẠNG DATAGRAM UDP MULTICAST (SCREEN BROADCAST)

Một frame JPEG thường lớn hơn kích thước an toàn của 1 gói UDP, nên **mỗi frame được chia thành nhiều mảnh (chunk)**. Mỗi datagram có header 12 bytes, Big-Endian:

```
[Magic: 2B = 0x4C42 ('L','B')] [FrameId: 4B uint32] [ChunkIndex: 2B uint16] [ChunkCount: 2B uint16] [Reserved: 2B = 0x0000] [JPEG chunk: ≤ 1200 B]
```

- **Kích thước chunk tối đa: 1200 bytes** (datagram ≤ 1212 B < MTU 1500 → không bị phân mảnh IP; mất 1 mảnh chỉ mất 1 frame).
- `FrameId` tăng dần (wrap-around khi tràn uint32). Admin App khởi động lại sẽ đếm lại từ 0, nên bên nhận **không** so sánh lớn/nhỏ.
- **Không gửi frame rỗng** (0 byte): bên phát bỏ qua; nên luôn có `ChunkCount ≥ 1`. Frame N byte → `ChunkCount = ceil(N / 1200)`.
- **Bên nhận ráp frame:** gom theo `FrameId`; đủ `ChunkCount` mảnh → decode JPEG → hiển thị. Nhận mảnh của `FrameId` **khác** frame đang ráp mà frame đó chưa đủ → **bỏ frame cũ**, bắt đầu ráp frame mới. Reset bộ ráp khi nhận `BROADCAST_START`. Frame chưa đủ sau 500ms → bỏ.
- Datagram có Magic sai, hoặc `ChunkIndex ≥ ChunkCount + ceil(ChunkCount / 8)` → bỏ qua. (`ChunkIndex` nằm trong `[ChunkCount, ChunkCount + ceil(ChunkCount/8))` là **mảnh parity**, xem 7.1.)

### 7.1 Sửa lỗi mất gói – XOR parity FEC (v1.1+)
Mạng phòng lab (switch cũ, Wi-Fi) thường mất lẻ tẻ 0,1–1% datagram. Một frame 50 KB có ~43 mảnh, nên chỉ cần mất **1 mảnh** là mất cả frame: với 1% mất gói, ~35% frame bị bỏ. Để tránh việc này, bên phát gửi thêm mảnh **parity**:
- Chia các mảnh dữ liệu thành nhóm `G = 8` mảnh liên tiếp. Nhóm `g` gồm các mảnh `[8g, 8g+8)`, nhóm cuối có thể ít hơn 8.
- Mảnh parity của nhóm `g`:
  - `payload` = XOR của các mảnh dữ liệu trong nhóm. Mảnh ngắn hơn được coi như đệm 0; độ dài parity = độ dài mảnh dài nhất của nhóm.
  - `ChunkIndex = ChunkCount + g` và `ChunkCount` giữ nguyên.
  - `Reserved` = **độ dài mảnh dữ liệu cuối cùng của frame** (1–1200).
  - Được gửi **ngay sau** nhóm của nó.
- **Bên nhận:** khi một nhóm thiếu **đúng 1** mảnh và đã có parity của nhóm đó → `mảnh_thiếu = parity ⊕ (các mảnh còn lại của nhóm)`. Độ dài mảnh khôi phục là 1200, trừ khi đó là mảnh cuối: khi ấy lấy độ dài từ `Reserved`. Nhóm thiếu từ 2 mảnh trở lên thì không khôi phục được và frame bị bỏ như cũ.
- Parity của frame **đã ráp xong** (đến sau mảnh cuối) → bỏ qua, không tính là frame lỗi.
- **Chi phí:** +1/8 băng thông (12,5%). Mất 1 mảnh bất kỳ trong mỗi nhóm 8 mảnh vẫn hiển thị được frame.
- **Tương thích ngược:** bên nhận cũ coi `ChunkIndex ≥ ChunkCount` là sai nên tự bỏ mảnh parity. Bên phát cũ không gửi parity thì bên nhận mới vẫn ráp frame bình thường.
- Cài đặt: `admin-app/electron/chunker.ts` (`splitFrame`), `agent/LabAgent/Broadcast/FrameAssembler.cs`. Test khôi phục từng vị trí mảnh có ở cả 2 phía.

### 7.2 Gửi thẳng (unicast) cho máy khác mạng + gói chào RX_HELLO (v1.8.1)
Multicast chỉ đi trong một mạng tầng 2. Máy trạm nối qua **Tailscale / WireGuard** (VPN tầng 3) hoặc ở **subnet khác** không nhận được (`docs/09` Mục 3). Vì vậy:
- **Admin gửi thêm bản unicast.** Mỗi datagram (đúng định dạng Mục 7 + 7.1, không đổi gì) được gửi thêm bằng unicast tới `IP máy trạm:port` (port = `port` của `BROADCAST_START`, mặc định 5005).
  - Chỉ gửi cho máy **không cùng mạng** với card phát đã chọn (IP máy lấy từ danh sách máy của phòng = địa chỉ Server thấy ở kết nối TCP). Máy cùng LAN đã nhận multicast nên không gửi trùng.
  - Chọn card Tailscale (/32) → mọi máy đều được gửi thẳng.
  - Gửi từ **socket riêng** bind `0.0.0.0:5006` (cổng bận → cổng tạm), không gắn card, để hệ điều hành tự chọn đường (Tailscale, Wi-Fi…).
  - Băng thông upload của máy giảng viên tăng theo số máy gửi thẳng (~1,5–3 Mbps mỗi máy ở 10 fps).
- **Địa chỉ của Admin.** `BROADCAST_START` có thêm 2 trường tùy chọn:
  ```json
  { "group": "239.255.42.99", "port": 5005, "senderHosts": ["100.73.249.82", "192.168.1.151"], "senderPort": 5006 }
  ```
  - `senderHosts`: tối đa 16 IPv4 của máy Admin. `senderPort`: cổng socket gửi thẳng.
  - Admin gửi 2 trường này trong `POST …/broadcast/start` (`docs/03` Mục 3.1). Server lưu lại cho buổi phát và gửi kèm mọi `BROADCAST_START`, kể cả khi máy kết nối lại (`StateRestorer`).
  - Không có 2 trường này → hành vi như cũ.
- **RX_HELLO (Agent → Admin), 4 byte:** `[0x4C 0x48 ('L','H')] [Version: 1B = 0x01] [Reserved: 1B = 0x00]`.
  - Từ lúc nhận `BROADCAST_START` có `senderHosts` cho tới `BROADCAST_STOP`, Agent gửi RX_HELLO **từ chính socket nhận hình** (cổng `port`) tới mọi `senderHosts:senderPort`. Gửi ngay khi bắt đầu, sau đó mỗi 2 giây.
  - Mục đích: tường lửa Windows chặn UDP lạ đi vào cổng 5005 (`run_agent.bat` không mở rule). Gói đi ra tạo một "luồng" UDP, nên datagram Admin gửi về từ đúng `IP:5006` được coi là trả lời và được cho vào.
  - Admin không cần xử lý RX_HELLO (đọc rồi bỏ). Địa chỉ không tới được → lỗi gửi bị bỏ qua.
- **Bên nhận:** socket nhận bind `0.0.0.0:port` nên nhận cả multicast lẫn unicast. Join multicast thất bại (card VPN từ chối) **không** đóng socket, Agent vẫn nhận unicast. Một máy nhận cùng frame từ cả 2 đường thì mảnh trùng bị bỏ (Mục 7, `FrameAssembler`).
- Cài đặt: `admin-app/electron/MulticastBroadcaster.ts` (`pickUnicastTargets`, `prepareUnicast`), `agent/LabAgent/Broadcast/BroadcastSenders.cs`, `MulticastReceiver.cs`, Server `BroadcastService.Senders`.

---

## 8. UDP DISCOVERY – AGENT TỰ TÌM SERVER (v1.3)

Mục tiêu: cài Agent lên máy trạm **không cần sửa IP Server** (`appsettings.json` → `"ServerHost": "auto"`). Agent hỏi bằng UDP broadcast, Server trả lời kèm **bằng chứng HMAC** để Agent loại Server giả mạo. Không phải opcode TCP → không thuộc bảng Mục 2 (khung 8 byte chỉ dùng cho TCP).

### 8.1 Cổng & luồng
- Server lắng nghe UDP `SERVER_DISCOVERY_PORT` (mặc định **8889**) trên `0.0.0.0`, 1 luồng daemon (`DiscoveryResponder`). Cổng bận → log WARN, Server vẫn chạy (Agent cấu hình IP tay vẫn kết nối được).
- Agent gửi yêu cầu tới `255.255.255.255:8889`, `127.0.0.1:8889` và địa chỉ directed-broadcast của từng card mạng IPv4 đang bật (vd. `192.168.1.255`). Cổng đích lấy từ cấu hình Agent `DiscoveryPort` (mặc định 8889).
- Server trả lời **unicast** về đúng `ip:port` nguồn của datagram yêu cầu. Agent dùng **IP nguồn của datagram trả lời** làm địa chỉ Server và `tcpPort` trong nội dung để kết nối TCP.
- Agent gửi lại mỗi 2s, bỏ vòng sau 6s, nghỉ tăng dần tới tối đa 10s giữa các vòng, lặp mãi (không chặn UI / watchdog). Agent nhớ host tìm được lần gần nhất; mất kết nối thì thử lại host đó trước, thất bại 3 lần liên tiếp mới tìm lại. Chi tiết phía Agent: `docs/04`.

### 8.2 Định dạng datagram (UTF-8 JSON, không có header nhị phân)
**Agent → Server** (≤ 512 B):
```json
{"type":"LM_DISCOVER","v":1,"nonce":"00112233445566778899aabbccddeeff"}
```
`nonce` = 16 byte ngẫu nhiên mới cho mỗi vòng tìm, mã hóa **32 ký tự hex**.

**Server → Agent:**
```json
{"type":"LM_SERVER","v":1,"nonce":"00112233445566778899aabbccddeeff","tcpPort":8888,"httpPort":8080,"serverName":"LAB-SERVER","proof":"2cdd94ff0100656182b9f9eb60e25eac1bcf0601d2c08f128a45d71d9cb4b745"}
```
- `nonce`: trả nguyên văn. `tcpPort` = `SERVER_TCP_PORT`, `httpPort` = `SERVER_HTTP_PORT`, `serverName` = hostname máy chủ (chỉ để hiển thị/log).
- `proof` = **hex chữ thường** của `HMAC-SHA256(key = UTF-8(AGENT_HANDSHAKE_SECRET), msg = UTF-8(nonce + "|" + tcpPort))`.
- Agent bỏ qua phản hồi > 1024 B.

**Server im lặng bỏ qua** (không trả lỗi – không cho kẻ dò quét biết gì): datagram > 512 B, JSON sai / không phải object, `type ≠ "LM_DISCOVER"`, `v` không phải số nguyên `1`, `nonce` không đúng 32 ký tự hex.

**Giới hạn tốc độ:** tối đa **20 phản hồi / giây / IP nguồn** (bộ đếm theo từng giây, sang giây mới xóa toàn bộ – map không phình qua các giây). Trong cùng 1 giây map bị chặn trần **4096 IP**: đầy thì IP nguồn mới bị bỏ qua tới hết giây (chống giả hàng loạt IP nguồn làm phình bộ nhớ). `AGENT_HANDSHAKE_SECRET` trống → Server không mở discovery (không có khóa HMAC thì `proof` vô nghĩa). Phản hồi nhỏ (~250 B) và không lớn hơn yêu cầu nhiều → Server không thành "loa khuếch đại" UDP đáng kể.

### 8.3 Test vector (bắt buộc có unit test ở cả Java và C#)
| secret | nonce | tcpPort | proof |
| :--- | :--- | :---: | :--- |
| `VKU_DACS4_LABMASTER_SECRET_2026` | `00112233445566778899aabbccddeeff` | 8888 | `2cdd94ff0100656182b9f9eb60e25eac1bcf0601d2c08f128a45d71d9cb4b745` |
| `VKU_DACS4_LABMASTER_SECRET_2026` | `0123456789abcdef0123456789abcdef` | 8888 | `acc478f60164236e8b2608a728a129a22a3fab700a3ee08060960bbfe2cac650` |

Cài đặt: `server/.../tcp/DiscoveryProtocol.java` (+ `DiscoveryProtocolTest`), Agent: `docs/04`.

### 8.4 Vì sao an toàn (lý do thiết kế)
- **Secret không bao giờ đi trên mạng ở bước discovery.** Server chỉ gửi HMAC của một `nonce` do Agent sinh ngẫu nhiên; từ `proof` không suy ra được secret, và `nonce` mới mỗi vòng nên không phát lại (replay) được phản hồi cũ.
- **Server giả mạo (rogue) không giả được `proof`** vì không có secret → Agent so sánh hằng thời gian (`CryptographicOperations.FixedTimeEquals`) thấy sai → bỏ qua. Nhờ vậy Agent **không bao giờ kết nối TCP và gửi `secretToken` trong `HANDSHAKE_REQ` cho Server mạo danh** (nếu Agent tin phản hồi đầu tiên, kẻ tấn công trong LAN chỉ cần trả lời nhanh hơn là lấy được token).
- `tcpPort` nằm trong thông điệp được ký → kẻ đứng giữa không đổi được cổng mà không làm hỏng `proof`. (IP thì lấy từ địa chỉ nguồn của datagram; kẻ giả IP nguồn vẫn không có `proof` hợp lệ cho `nonce` mới.)
- Giới hạn: discovery chỉ chống **mạo danh Server**; nó không mã hóa kênh TCP (cả hệ thống chạy trong LAN tin cậy – ADR tương ứng).

### 8.5 Giới hạn mạng
- **Broadcast không đi qua router: khác subnet / khác VLAN thì discovery không tìm thấy Server.** Khi đó đặt `ServerHost` cụ thể trong `appsettings.json` hoặc chạy Agent với `--server <host>[:port]`.
- Hai máy ở hai mạng Internet khác nhau: dùng mạng LAN ảo tầng 2 (ZeroTier) thì discovery vẫn chạy; VPN tầng 3 (Tailscale) thì phải dùng `--server`. Xem `docs/09`.
- Tường lửa máy chủ phải mở **UDP 8889 inbound** (`scripts/setup_server_firewall.bat`, `docs/07` Mục 5).
