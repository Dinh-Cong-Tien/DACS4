# REST API

Base URL: `/api` (dev: proxy của Vite → `http://localhost:8080`). Mọi endpoint (trừ mục *Công khai*) cần header `Authorization: Bearer <JWT>`.
Lỗi trả về dạng `{ "error": "CODE", "message": "..." }` với mã HTTP tương ứng (400, 401, 403, 404, 409, 429, 500).

> Bảng dưới được sinh từ mã nguồn controller (`backend/.../api/`).

| Method | Đường dẫn | Quyền | Controller |
|---|---|---|---|
| GET | `/api/admin/agents` | ADMIN | AdminAgentController.list |
| POST | `/api/admin/agents/{deviceId}/reset-credential` | ADMIN | AdminAgentController.reset |
| GET | `/api/admin/alert-rules` | ADMIN | AdminAlertController.rules |
| POST | `/api/admin/alert-rules` | ADMIN | AdminAlertController.create |
| DELETE | `/api/admin/alert-rules/{id}` | ADMIN | AdminAlertController.delete |
| PUT | `/api/admin/alert-rules/{id}` | ADMIN | AdminAlertController.update |
| POST | `/api/admin/alerts/{id}/acknowledge` | ADMIN | AdminAlertController.ack |
| POST | `/api/admin/alerts/{id}/resolve` | ADMIN | AdminAlertController.resolve |
| GET | `/api/admin/audit` | ADMIN | AdminAuditController.search |
| GET | `/api/admin/audit/actions` | ADMIN | AdminAuditController.actions |
| GET | `/api/admin/broadcast` | ADMIN | AdminBroadcastController.state |
| POST | `/api/admin/broadcast/start` | ADMIN | AdminBroadcastController.start |
| POST | `/api/admin/broadcast/stop` | ADMIN | AdminBroadcastController.stop |
| GET | `/api/admin/commands` | ADMIN | AdminCommandController.commands |
| GET | `/api/admin/commands/groups` | ADMIN | AdminCommandController.groups |
| GET | `/api/admin/commands/groups/{id}` | ADMIN | AdminCommandController.group |
| GET | `/api/admin/dashboard` | ADMIN | AdminSettingController.dashboard |
| POST | `/api/admin/devices` | ADMIN | AdminDeviceController.create |
| DELETE | `/api/admin/devices/{id}` | ADMIN | AdminDeviceController.delete |
| PUT | `/api/admin/devices/{id}` | ADMIN | AdminDeviceController.update |
| PUT | `/api/admin/devices/{id}/enabled` | ADMIN | AdminDeviceController.enabled |
| PUT | `/api/admin/devices/{id}/room` | ADMIN | AdminDeviceController.room |
| GET | `/api/admin/devices/{id}/view-history` | ADMIN | AdminDeviceController.viewHistory |
| POST | `/api/admin/lockdown/lock` | ADMIN | AdminCommandController.lock |
| POST | `/api/admin/lockdown/unlock` | ADMIN | AdminCommandController.unlock |
| GET | `/api/admin/rooms` | ADMIN | AdminRoomController.list |
| POST | `/api/admin/rooms` | ADMIN | AdminRoomController.create |
| DELETE | `/api/admin/rooms/{id}` | ADMIN | AdminRoomController.delete |
| GET | `/api/admin/rooms/{id}` | ADMIN | AdminRoomController.get |
| PUT | `/api/admin/rooms/{id}` | ADMIN | AdminRoomController.update |
| GET | `/api/admin/sessions` | ADMIN | AdminSessionController.overview |
| POST | `/api/admin/sessions/{kind}/{id}/end` | ADMIN | AdminSessionController.end |
| GET | `/api/admin/settings` | ADMIN | AdminSettingController.list |
| PUT | `/api/admin/settings` | ADMIN | AdminSettingController.update |
| GET | `/api/admin/users` | ADMIN | AdminUserController.list |
| POST | `/api/admin/users` | ADMIN | AdminUserController.create |
| DELETE | `/api/admin/users/{id}` | ADMIN | AdminUserController.delete |
| GET | `/api/admin/users/{id}` | ADMIN | AdminUserController.get |
| PUT | `/api/admin/users/{id}` | ADMIN | AdminUserController.update |
| GET | `/api/admin/users/{id}/permissions` | ADMIN | AdminUserController.permissions |
| PUT | `/api/admin/users/{id}/permissions` | ADMIN | AdminUserController.setPermissions |
| POST | `/api/admin/users/{id}/reset-password` | ADMIN | AdminUserController.reset |
| GET | `/api/alerts` | ADMIN + USER (lọc theo quyền) | UserAlertController.list |
| GET | `/api/alerts/stats` | ADMIN + USER (lọc theo quyền) | UserAlertController.stats |
| GET | `/api/alerts/{id}` | ADMIN + USER (lọc theo quyền) | UserAlertController.get |
| POST | `/api/auth/change-password` | ADMIN + USER (lọc theo quyền) | AuthController.change |
| POST | `/api/auth/forgot-password` | Công khai | AuthController.forgot |
| POST | `/api/auth/login` | Công khai | AuthController.login |
| POST | `/api/auth/logout` | ADMIN + USER (lọc theo quyền) | AuthController.logout |
| GET | `/api/auth/me` | ADMIN + USER (lọc theo quyền) | AuthController.me |
| POST | `/api/auth/reset-password` | Công khai | AuthController.reset |
| GET | `/api/dashboard` | ADMIN + USER (lọc theo quyền) | UserNotificationController.dashboard |
| GET | `/api/devices` | ADMIN + USER (lọc theo quyền) | UserDeviceController.list |
| GET | `/api/devices/{id}` | ADMIN + USER (lọc theo quyền) | UserDeviceController.get |
| GET | `/api/devices/{id}/metrics` | ADMIN + USER (lọc theo quyền) | UserDeviceController.metrics |
| GET | `/api/devices/{id}/processes` | ADMIN + USER (lọc theo quyền) | UserDeviceController.processes |
| POST | `/api/devices/{id}/viewed` | ADMIN + USER (lọc theo quyền) | UserDeviceController.viewed |
| GET | `/api/health` | Công khai | HealthController.health |
| GET | `/api/me/activity` | ADMIN + USER (lọc theo quyền) | MeController.activity |
| GET | `/api/me/preferences` | ADMIN + USER (lọc theo quyền) | MeController.prefs |
| PUT | `/api/me/preferences` | ADMIN + USER (lọc theo quyền) | MeController.setPrefs |
| GET | `/api/me/profile` | ADMIN + USER (lọc theo quyền) | MeController.profile |
| PUT | `/api/me/profile` | ADMIN + USER (lọc theo quyền) | MeController.update |
| GET | `/api/notifications` | ADMIN + USER (lọc theo quyền) | UserNotificationController.list |
| POST | `/api/notifications/read-all` | ADMIN + USER (lọc theo quyền) | UserNotificationController.readAll |
| POST | `/api/notifications/{id}/read` | ADMIN + USER (lọc theo quyền) | UserNotificationController.read |
| GET | `/api/rooms` | ADMIN + USER (lọc theo quyền) | UserDeviceController.rooms |

## Quy ước phân quyền
- `/api/admin/**` chỉ ADMIN (kiểm tra trong `AuthInterceptor`), các endpoint còn lại cần đăng nhập.
- Với USER, mọi truy vấn thiết bị/metric/process/alert **được lọc ở backend** theo `user_permissions` (theo thiết bị hoặc theo phòng). Truy cập thiết bị không được cấp → `403`.
- Xem màn hình cần thêm cờ `can_view_screen` (kiểm tra tại WebSocket subscription — xem `websocket-api.md`).

## Ví dụ
```http
POST /api/auth/login
{ "identifier": "admin", "password": "Admin@123" }
→ 200 { "token": "...", "expiresAt": "...", "user": { "id": 1, "username": "admin", "role": "ADMIN", ... } }

POST /api/admin/lockdown/lock          (202 Accepted)
{ "scope": "ROOM", "roomId": 1, "message": "Giờ kiểm tra" }
→ { "id": 12, "commandType": "LOCK", "scope": "ROOM:Room A", "status": "PENDING"|..., "total": 3,
    "results": [ { "commandId": "cmd-…", "deviceCode": "PC-01", "status": "SENT" } ] }
```
`scope` ∈ `DEVICE` (kèm `deviceId`) | `ROOM` (kèm `roomId`) | `ALL` | `SELECTED` (kèm `deviceIds[]`).
Kết quả cuối cùng của từng máy đến sau (Agent ACK) qua WebSocket `COMMAND_RESULT` hoặc `GET /api/admin/commands/groups/{id}`.
Trạng thái nhóm: `SUCCESS` / `PARTIAL_SUCCESS` / `FAILED` / `TIMEOUT` — không bao giờ báo thành công nếu còn máy thất bại.
