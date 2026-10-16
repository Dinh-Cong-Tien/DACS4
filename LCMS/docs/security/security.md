# Bảo mật

## 1. Nguyên tắc
LCMS là công cụ quản trị **minh bạch**: chỉ hoạt động trên máy đã cài Agent có credential; mọi thao tác nhạy cảm đều qua xác thực, phân quyền và ghi audit.

## 2. Các lớp kiểm soát
| Lớp | Cơ chế | Mã nguồn |
|---|---|---|
| Xác thực người dùng | JWT HS256 + **phiên lưu DB** (`auth_sessions`, thu hồi được); kiểm tra tài khoản còn ACTIVE ở mỗi request | `security/JwtService`, `SessionAuthenticator` |
| Mật khẩu | BCrypt (cost 10), chính sách ≥ 8 ký tự gồm chữ + số, đổi MK → thu hồi các phiên khác | `security/PasswordService`, `auth/AuthService` |
| Chống dò mật khẩu | Rate-limit đăng nhập (8 lần sai / 5 phút / IP+tài khoản), thông báo lỗi chung chung, so sánh BCrypt giả khi không có user (giảm timing leak) | `security/RateLimiter` |
| Đặt lại mật khẩu | Token ngẫu nhiên, lưu **băm SHA-256**, hiệu lực 15 phút, dùng một lần, giới hạn tần suất; phản hồi luôn giống nhau (không lộ tài khoản) | `auth/AuthService` |
| RBAC | `/api/admin/**` chỉ ADMIN (interceptor); kiểm tra lại ở service (ví dụ `CommandService` từ chối lệnh ADMIN-only nếu người gọi không phải ADMIN) | `security/AuthInterceptor`, `command/CommandService` |
| Phân quyền dữ liệu | USER chỉ thấy thiết bị được cấp (theo thiết bị/phòng); quyền xem màn hình tách riêng; lọc **ở backend** và ở WebSocket | `security/PermissionService` |
| WebSocket | JWT xác thực lúc bắt tay; mỗi action kiểm tra quyền lại; sự kiện theo thiết bị chỉ gửi người có quyền | `websocket/` |
| Agent ↔ Server | Challenge–response (secret không qua mạng), nonce mỗi kết nối, kiểm tra timestamp ±5 phút, chỉ nhận ACK cho command của chính thiết bị, thiết bị bị vô hiệu hóa không đăng nhập được | `tcp/handler`, `command/CommandService.onAck` |
| Giới hạn tài nguyên | Giới hạn 8 MiB/message, 500 kết nối, kích thước frame broadcast, tần suất frame; client WebSocket chậm bị bỏ frame | `tcp/`, `broadcast/` |
| Điều khiển từ xa | Chỉ ADMIN; một người/máy; chỉ chủ phiên gửi được chuột/phím; Agent chỉ nhận khi phiên được Server cấp; mọi phiên có audit | `control/ControlService` |
| Lockdown an toàn | Chỉ ADMIN; màn hình khóa do Agent tự quản (không tắt bảo mật OS); **fail-safe** tự mở khi mất Server/quá thời gian | `lockdown/`, Agent `lockdown/` |
| Audit | Đăng nhập/xuất, đổi MK, CRUD, phân quyền, Lock/Unlock (kèm kết quả nhóm), xem màn hình, điều khiển, broadcast, cấp lại credential… (kèm IP) | `audit/AuditService` |
| Input validation | Kiểm tra độ dài/định dạng/enum ở service; SQL luôn dùng tham số (`?`), tên cột sắp xếp theo whitelist | `common/Check`, các service |
| Lưu trữ bí mật | Chỉ lưu băm (mật khẩu BCrypt, token băm, credential Agent = SHA-256 của secret). Secret Agent chỉ hiển thị **một lần** khi tạo/cấp lại | `device/`, `agent/` |

## 3. Cấu hình bắt buộc khi triển khai thật
1. Đặt `LCMS_JWT_SECRET` (≥ 32 ký tự ngẫu nhiên) — mặc định dev sẽ in cảnh báo.
2. Đổi mật khẩu `admin`/`user` mặc định ngay lần đầu; đặt `LCMS_DEV_MODE=false` (tắt trả token reset trong API).
3. Đặt `LCMS_CORS_ORIGINS` theo domain thật (mặc định `*` cho tiện dev).
4. **Đặt HTTPS/WSS** bằng reverse proxy (nginx/Caddy). Mặc định HTTP + TCP Agent **không mã hóa** — chỉ nên chạy trong LAN tin cậy hoặc bọc TLS/VPN.
5. Giới hạn cổng 9090 chỉ cho dải IP phòng máy.

## 4. Hạn chế đã biết
- TCP Agent chưa có TLS tích hợp (xem mục 3.4). JWT lưu ở `localStorage` (rủi ro XSS — đã giảm bằng việc không render HTML tùy ý; cân nhắc cookie HttpOnly nếu mở rộng).
- Rate-limit lưu trong bộ nhớ (mất khi restart, không chia sẻ giữa nhiều instance).
- Chưa có SMTP: đặt lại mật khẩu ở dev-mode trả token trong API / ghi vào log server.
- Màn hình khóa kiosk là biện pháp quản lý, không phải rào cản an ninh tuyệt đối (người dùng có quyền cao vẫn có thể kết thúc tiến trình Agent trên máy của họ).
