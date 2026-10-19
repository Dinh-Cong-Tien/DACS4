# Kế hoạch kiểm thử

| Nhóm | Mục tiêu | Cách thực hiện | Trạng thái |
|---|---|---|---|
| **Unit** | Băm/HMAC, chuyển camelCase, validate đầu vào, so sánh rule, codec, backoff, JSON | `backend/src/test`, `agent/src/test` (JUnit 5) — `mvn test` | Đã viết; xem `test-results.md` để biết phần đã chạy được |
| **Protocol** | Handshake HELLO→AUTH→REGISTER, proof sai bị từ chối, ACK lệnh | Agent thật ↔ `scripts/setup/mock_server.py` | Đã chạy |
| **Integration** | Backend + PostgreSQL + Agent + Dashboard | Chạy theo `docs/demo/demo-script.md` | **Cần chạy trên máy có JDK/Maven/PostgreSQL** |
| **Network** | Agent mất kết nối / Server restart / reconnect | Ngắt Agent (`demo-pc04-disconnect`), tắt/bật backend | Agent: đã thử reconnect khi Server đóng kết nối |
| **Concurrency** | Nhiều Agent đồng thời, nhiều người xem một máy, Lock All song song | 5 Agent demo + 2–3 trình duyệt | Cần chạy tích hợp |
| **Failure** | Agent offline khi Lock All → PARTIAL_SUCCESS; command timeout; Agent không có màn hình | Tắt 1–2 Agent rồi Lock All | Cần chạy tích hợp (logic đã cài, Agent headless trả `UNAVAILABLE` đã kiểm tra) |
| **Security** | Phân quyền USER, token hết hạn, rate-limit, Agent sai secret | Xem checklist bên dưới | Cần chạy tích hợp |
| **UI** | Mọi route, guard vai trò, luồng tương tác | `docs/testing/frontend-smoke` | Đã chạy (64/64) |
| **Performance** | Grid 5 máy, Focus 8 FPS, 1 phòng 30 máy | Đo FPS/độ trễ trên LAN thật | Chưa đo |

## Checklist bảo mật (chạy tay sau khi triển khai)
1. USER gọi `GET /api/admin/users` → **403**; USER mở `/admin` → bị chuyển về `/dashboard`.
2. USER gọi `GET /api/devices/{id}` của máy không được cấp → **403**; danh sách `/api/devices` không chứa máy đó.
3. USER có quyền thông số nhưng **không** có `can_view_screen` → WebSocket `SUBSCRIBE_SCREEN` trả `WS_ERROR`, nút "Xem màn hình" bị khóa.
4. Đăng nhập sai 8 lần → **429**. Token bị thu hồi (đăng xuất/đổi MK/vô hiệu hóa) → **401** ở request kế tiếp và WebSocket bị từ chối.
5. Agent sai secret hoặc thiết bị bị vô hiệu hóa → `AUTH_RESPONSE success=false`, audit `AGENT_AUTH_FAILED`.
6. USER (hoặc WebSocket không phải ADMIN) gửi `CONTROL_START`/`MOUSE`/`BROADCAST_FRAME` → bị từ chối.
7. Lock All khi một máy offline → nhóm `PARTIAL_SUCCESS`, máy offline `FAILED (DEVICE_OFFLINE)`.
8. Ngắt Server khi máy đang khóa → sau `lockdown.failsafe.seconds` Agent tự mở khóa.
