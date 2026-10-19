# Đặc tả yêu cầu — LCMS (Lab Computer Management System)

## 1. Mục tiêu
Quản lý tập trung các máy trong phòng máy: giám sát thời gian thực, xem màn hình, điều khiển từ xa, khóa/mở khóa, broadcast màn hình giảng viên, cảnh báo và truy vết thao tác. Hệ thống chạy trong **mạng LAN**, trên các **Managed Device** có cài Agent được cấp credential (không phải công cụ truy cập trái phép).

## 2. Vai trò
| Vai trò | Quyền |
|---|---|
| **ADMIN** | Toàn quyền: thiết bị, phòng, người dùng & phân quyền, Agent, cảnh báo & quy tắc, xem/điều khiển, Lock/Unlock, Broadcast, phiên, audit, cài đặt |
| **USER** | Chỉ xem: Dashboard, thiết bị/metric/process/alert **được cấp** (theo thiết bị hoặc phòng); xem màn hình chỉ khi được cấp quyền riêng; thông báo; hoạt động & hồ sơ của mình |

## 3. Yêu cầu chức năng (đã triển khai)
| Mã | Chức năng | Vị trí chính |
|---|---|---|
| FR-01 | Đăng nhập/đăng xuất, quên & đặt lại mật khẩu, đổi mật khẩu, hồ sơ, tùy chọn giao diện | `auth/`, `user/`, `pages/auth`, `pages/user/profile` |
| FR-02 | RBAC ADMIN/USER; phân quyền xem theo thiết bị/phòng + quyền xem màn hình riêng | `security/`, `user/` |
| FR-03 | Quản lý thiết bị (thêm/sửa/xóa/bật-tắt/gán phòng), phòng, Agent (credential) | `device/`, `room/`, `agent/` |
| FR-04 | Agent: kết nối TCP, xác thực challenge–response, đăng ký, heartbeat, tự kết nối lại | `agent/` (module Agent), `tcp/` |
| FR-05 | Giám sát CPU/RAM/Disk/Network, lịch sử & biểu đồ, uptime | `monitoring/` |
| FR-06 | Danh sách process (chỉ đọc) | `process/` |
| FR-07 | Alert Engine: rule → alert → thông báo; xác nhận/giải quyết; auto-resolve | `alert/`, `notification/` |
| FR-08 | Remote View: Grid (nhỏ, FPS thấp) và Focus (lớn, FPS cao) | `screen/` |
| FR-09 | Remote Control (chuột/phím) — chỉ ADMIN, một người/máy, có phiên & audit | `control/` |
| FR-10 | Lock/Unlock một máy – nhóm – tất cả; kết quả từng máy; PARTIAL_SUCCESS | `lockdown/`, `command/` |
| FR-11 | Broadcast màn hình Admin tới máy đích | `broadcast/` |
| FR-12 | Phiên (view/control/broadcast/login), kết thúc phiên | `session/` |
| FR-13 | Audit log: ai – làm gì – đối tượng – kết quả – IP – thời gian; lọc/tìm/phân trang | `audit/` |
| FR-14 | Cài đặt hệ thống (chu kỳ, timeout, FPS, fail-safe…) | `config/SystemSettings` |
| FR-15 | Realtime Dashboard qua WebSocket (trạng thái, metric, alert, thông báo, kết quả lệnh) | `websocket/` |

## 4. Yêu cầu phi chức năng
- **Bảo mật**: JWT + phiên có thể thu hồi, BCrypt, rate-limit đăng nhập, kiểm tra quyền ở backend (không tin UI), audit, Agent không nhận lệnh nếu chưa xác thực. Xem `docs/security`.
- **Độ tin cậy**: heartbeat + timeout (ONLINE → TIMEOUT → OFFLINE), reconnect backoff, command timeout, group status chính xác, fail-safe mở khóa.
- **Hiệu năng**: Grid 1 FPS/320px; Focus ~8 FPS/1280px; client WebSocket chậm bị bỏ frame; hàng đợi gửi riêng cho từng Agent.
- **Khả năng triển khai**: Windows/Linux, Docker Compose, script build/chạy.
- **Khả năng mở rộng**: protocol tách riêng (`protocol/`), module hóa theo nghiệp vụ.

## 5. Ngoài phạm vi (cố ý)
Không có: keylogger, ẩn Agent, vô hiệu hóa bảo mật hệ điều hành, thực thi shell/kill process từ xa, truyền file, P2P/WebRTC (hướng phát triển), SMTP gửi email thật (đặt lại mật khẩu dùng token ở dev-mode).
