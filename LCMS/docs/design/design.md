# Thiết kế

## 1. Backend (`backend/src/main/java/com/lcms/server`)
| Gói | Vai trò |
|---|---|
| `config` | Cấu hình, khởi tạo DB (`DatabaseInitializer` chạy SQL từ `/database`), seed tài khoản demo, `SystemSettings` |
| `security` | JWT HS256, `AuthInterceptor` (RBAC), `PermissionService` (quyền theo thiết bị), BCrypt, rate-limit |
| `auth` `user` `room` `device` `agent` | Nghiệp vụ tài khoản, phòng, thiết bị, Agent |
| `monitoring` `process` `alert` `notification` | Metric, process, Alert Engine, thông báo, dữ liệu Dashboard |
| `command` | Vòng đời command + group, timeout |
| `lockdown` `control` `screen` `broadcast` `session` | Các tính năng điều hành theo phiên |
| `tcp/{protocol,connection,handler}` | Vận chuyển với Agent: codec, hàng đợi ghi, bắt tay, router |
| `websocket/{handler,event}` | Kênh Dashboard, phát sự kiện theo quyền |
| `api/{auth,user,admin}` | REST controller (mỏng, không chứa nghiệp vụ) |
| `audit` `common` `exception` | Audit, tiện ích, xử lý lỗi |

## 2. Agent (`agent/src/main/java/com/lcms/agent`)
`config` · `lifecycle` (STARTING→…→RUNNING, lỗi→RECONNECTING) · `network/{connection,reconnect}` · `authentication` · `registration` · `heartbeat` · `monitoring` · `process` · `screen` · `control` · `lockdown` · `broadcast` · `service` (vòng đời + điều phối lệnh).
**Không phụ thuộc thư viện ngoài** (JSON, YAML, HMAC đều dùng JDK) → một file jar nhỏ, dễ triển khai.

## 3. Máy trạng thái
- **Agent**: `STARTING → CONNECTING → AUTHENTICATING → REGISTERING → READY → RUNNING`; lỗi → `ERROR → RECONNECTING` (backoff 1s…30s + jitter).
- **Thiết bị**: `OFFLINE → CONNECTING → ONLINE → TIMEOUT → OFFLINE`.
- **Command**: `CREATED → AUTHORIZED → SENT → RECEIVED → EXECUTING → SUCCESS | FAILED | TIMEOUT`.
- **Nhóm lệnh**: `PENDING → SUCCESS | PARTIAL_SUCCESS | FAILED | TIMEOUT`.
- **Lockdown (Agent)**: `UNLOCKED ⇄ LOCKED`, tự `UNLOCKED` khi mất Server quá `failsafeSeconds` hoặc khóa quá `maxLockMinutes`.

## 4. Frontend (`frontend/src`)
- React 18 + TypeScript + Vite + Tailwind, `react-router-dom` v6, `recharts`.
- Tầng: `services/api` (REST) · `services/websocket` (client, sự kiện, handler) · `stores/liveStore` (trạng thái realtime, `useSyncExternalStore`) · `contexts` (Auth, Toast, Realtime) · `hooks` (`useApi`, `useDevices`, `useScreenStream`, `useRemoteInput`…) · `components` theo miền · `pages` theo vai trò · `routes` (guard theo vai trò).
- Khung hình màn hình được vẽ thẳng vào `<img>` qua `ref` (không re-render React theo từng frame).
- Giao diện sáng/tối bằng CSS variables; font hệ thống (không cần Internet).

### Bản đồ trang
| ADMIN (`/admin/...`) | USER |
|---|---|
| Tổng quan · Thiết bị (+ chi tiết: Tổng quan, Giám sát, Process, Xem màn hình, Điều khiển, Khóa) · Xem lưới · Phòng · Người dùng (+phân quyền) · Agent · Cảnh báo (+Quy tắc, Chi tiết) · Broadcast · Phiên · Nhật ký · Cài đặt · Thông báo · Hồ sơ (+Mật khẩu, Tùy chọn) | `/dashboard` · `/devices` · `/devices/:id` · `/devices/:id/view` · `/alerts` · `/alerts/:id` · `/notifications` · `/activity` · `/profile` (+password, preferences) |
| Chưa đăng nhập: `/login` · `/forgot-password` · `/reset-password` | |

## 5. Cơ sở dữ liệu
Xem `database/erd/lcms-erd.png`. 19 bảng; script idempotent; index cho truy vấn nóng (metric theo thiết bị/thời gian, alert, command, audit); 2 view tổng hợp.
