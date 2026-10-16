# WebSocket API (Dashboard ↔ Server)

Endpoint: `ws(s)://<host>/ws?token=<JWT>`. Token được xác thực **ngay lúc bắt tay** (cùng kiểm tra phiên đăng nhập như REST); sai/hết hạn → 401.
Mỗi message là một JSON text frame.

## Server → Dashboard
Dạng `{ "event": "<TÊN>", "data": { ... } }`. Sự kiện gắn với thiết bị chỉ gửi cho ADMIN và USER có quyền với thiết bị đó.

| event | data (rút gọn) | Gửi cho |
|---|---|---|
| `CONNECTED` | `{userId, role}` | người vừa kết nối |
| `PONG` | `{t}` (đo độ trễ) | người gửi PING |
| `DEVICE_ONLINE` / `DEVICE_OFFLINE` / `DEVICE_UPDATED` | bản tóm tắt thiết bị (như `GET /devices/{id}`) | người có quyền thiết bị |
| `METRIC_UPDATED` | `{deviceId, cpuUsage, memoryUsage, diskUsage, networkUpload, networkDownload, ...}` | người có quyền thiết bị |
| `ALERT_CREATED` / `ALERT_UPDATED` | alert | người có quyền thiết bị |
| `NOTIFICATION_CREATED` | thông báo | đúng người nhận |
| `COMMAND_RESULT` | kết quả từng lệnh hoặc cả nhóm (`group:true`) | ADMIN |
| `SCREEN_FRAME` | `{deviceId, mode, width, height, seq, data(base64 JPEG), serverTime}` | người đang xem thiết bị |
| `BROADCAST_STATE` | `{active, scope, username, targetCount, ...}` | ADMIN |
| `SESSION_UPDATED` | `{kind:"VIEW"\|"CONTROL", deviceId, sessionId, state, message}` | người liên quan / ADMIN |
| `WS_ERROR` | `{message, code}` | người gửi action lỗi/không đủ quyền |

## Dashboard → Server
Dạng `{ "action": "<TÊN>", ... }`.

| action | Tham số | Quyền | Tác dụng |
|---|---|---|---|
| `PING` | `t` | mọi người | đo độ trễ |
| `SUBSCRIBE_SCREEN` | `deviceId`, `mode` (`GRID`\|`FOCUS`) | **có `can_view_screen`** (hoặc ADMIN) | bắt đầu xem; Server gửi `VIEW_SCREEN` tới Agent khi có người xem đầu tiên |
| `UNSUBSCRIBE_SCREEN` | `deviceId` | người đã đăng ký | hết người xem → Server gửi `STOP_VIEW` |
| `CONTROL_START` / `CONTROL_STOP` | `deviceId` | **ADMIN** | mở/đóng phiên điều khiển (một người điều khiển mỗi máy) |
| `MOUSE` | `deviceId`, `op` (`move/down/up/click/dblclick/wheel`), `x`,`y` (0–1), `button`, `delta` | **ADMIN**, chủ phiên | chuyển sự kiện chuột tới Agent |
| `KEY` | `deviceId`, `op` (`down/up`), `keyCode` | **ADMIN**, chủ phiên | chuyển phím tới Agent |
| `BROADCAST_FRAME` | `data` (base64 JPEG), `width`, `height` | **ADMIN**, chủ phiên broadcast | Server chuyển tiếp tới các Agent đích (giới hạn ~12 FPS, ≤ ~3 MB/frame) |

Ghi chú: client chậm sẽ bị **bỏ frame** (không dồn bộ đệm); ngắt kết nối WebSocket tự kết thúc các phiên xem/điều khiển/broadcast của kết nối đó.
