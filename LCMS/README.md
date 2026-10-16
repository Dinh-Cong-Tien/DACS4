# LCMS — Lab Computer Management System

Quản lý phòng máy tập trung: **giám sát** CPU/RAM/Disk/Network, **xem màn hình**, **điều khiển từ xa**, **khóa/mở khóa**, **broadcast** màn hình giảng viên, **cảnh báo**, **phân quyền** theo phòng/thiết bị và **audit log**.

```
LCMS/
├── frontend/   React + TypeScript + Vite + Tailwind  (Dashboard ADMIN / USER)
├── backend/    Spring Boot — Central Server (REST + WebSocket + TCP cho Agent)
├── agent/      Agent Java (chạy trên từng máy được quản lý, không cần thư viện ngoài)
├── database/   PostgreSQL: migrations, indexes, views, functions, seeds, erd
├── protocol/   Giao thức Server ↔ Agent (NDJSON/TCP) + JSON schema
├── docs/       requirements · architecture · design · api · security · testing · demo · report
├── scripts/    setup · database · build · deployment (.sh và .bat)
├── docker-compose.yml
└── .env.example
```

> **Đọc trước — mức độ đã kiểm chứng.** Toàn bộ mã được viết trong môi trường không có Internet/Maven/PostgreSQL, nên:
> **đã chạy thật** Agent (với server giả), logic thuần của backend, và toàn bộ giao diện trong Chromium headless (64/64 kiểm tra, API giả);
> **chưa chạy** `mvn package`, Spring + PostgreSQL thật và `npm install/build` với thư viện thật.
> Chi tiết trung thực ở [`docs/testing/test-results.md`](docs/testing/test-results.md). Nếu gặp lỗi khi chạy lần đầu, hãy gửi nguyên văn lỗi để chỉnh tiếp.

## Yêu cầu
JDK 17+ · Maven 3.9+ · Node 18+ · PostgreSQL 14+ (hoặc Docker). Kiểm tra: `scripts/setup/check-prerequisites.sh|.bat`.

## Cách 1 — Chạy trực tiếp (Windows / Linux / macOS)
```bash
# 1. Tạo database (hoặc pgAdmin 4: Create → Database → tên "lcms")
scripts/database/create-db.sh            # Windows: scripts\database\create-db.bat

# 2. Build (backend + agent + frontend)
scripts/build/build-all.sh               # Windows: scripts\build\build-all.bat

# 3. Backend (tự tạo bảng + dữ liệu demo lần đầu). Đổi mật khẩu DB nếu cần:
export LCMS_DB_PASSWORD=<mật khẩu postgres>      # Windows: set LCMS_DB_PASSWORD=...
scripts/deployment/start-backend.sh

# 4. Giao diện (cửa sổ khác) → http://localhost:5173
scripts/deployment/start-frontend-dev.sh

# 5. Agent demo (5 máy PC-01..PC-05 trên cùng một máy)
scripts/deployment/run-demo-agents.sh
```
Chạy Agent trên máy thật: `scripts/deployment/run-agent.sh PC-01 <IP-máy-chủ>`; Agent kết nối tới cổng **TCP 9090** của máy chủ (mở tường lửa).

## Cách 2 — Docker
```bash
scripts/deployment/docker-up.sh --agents     # postgres + backend + frontend + 5 Agent demo (headless)
# Dashboard: http://localhost:8081
```
(Agent trong container là headless: có metric/process/lock-state nhưng **không** chụp được màn hình. Để xem/điều khiển màn hình, chạy Agent trực tiếp trên máy có màn hình.)

## Tài khoản & cổng mặc định
| | |
|---|---|
| ADMIN | `admin` / `Admin@123` |
| USER | `user` / `User@123` (xem Room A có màn hình; PC-04 chỉ thông số) |
| Dashboard | dev `5173` · Docker `8081` |
| REST + WebSocket | `8080` |
| TCP Agent | `9090` |
| Agent demo | `PC-01..PC-05`, secret `lcms-secret-<mã máy>` |

**Đổi mật khẩu mặc định và đặt `LCMS_JWT_SECRET` trước khi dùng thật** — xem [`docs/security/security.md`](docs/security/security.md).

## Cấu hình
- Backend: biến môi trường `LCMS_DB_URL`, `LCMS_DB_USER`, `LCMS_DB_PASSWORD`, `LCMS_JWT_SECRET`, `LCMS_TCP_PORT`, `LCMS_DEV_MODE`, `LCMS_CORS_ORIGINS` (xem `backend/src/main/resources/application.yml`).
- Agent: `agent/src/main/resources/application.yml` hoặc `-Dlcms.*` / biến `LCMS_*` (ví dụ `LCMS_SERVER_HOST`, `LCMS_AGENT_DEVICE_CODE`, `LCMS_AGENT_SECRET`).
- Tham số vận hành (heartbeat, timeout, FPS, fail-safe…): **Cài đặt hệ thống** trong Dashboard.

## Demo
Kịch bản 18 bước (login → 5 PC online → xem/điều khiển PC03 → Lock All → Broadcast → Unlock All → PC04 offline/online → Audit): [`docs/demo/demo-script.md`](docs/demo/demo-script.md).

## Xử lý sự cố nhanh
| Triệu chứng | Cách xử lý |
|---|---|
| Backend báo `database "lcms" does not exist` | Chạy `scripts/database/create-db.*` |
| Backend báo sai mật khẩu PostgreSQL | Đặt `LCMS_DB_USER` / `LCMS_DB_PASSWORD` |
| Dashboard hiện "Không kết nối được tới máy chủ" | Backend chưa chạy ở cổng 8080 (dev) hoặc đổi `VITE_BACKEND_URL` |
| Agent không lên Online | Kiểm tra `server.host`, cổng 9090, mã máy + secret khớp thiết bị đã tạo (seed: `lcms-secret-PC-0X`) |
| "Máy không có màn hình để chụp" | Agent chạy trên môi trường headless — chạy trên máy có desktop |
| Bấm Khóa trên máy dùng chung với Dashboard | Dùng chế độ demo `-Dlcms.ui.mode=window` (script demo đã đặt sẵn) |
| Chia sẻ màn hình (Broadcast) không bật | Trình duyệt chỉ cho phép trên `localhost` hoặc HTTPS |

## Giấy phép & phạm vi sử dụng
Công cụ quản trị cho phòng máy của bạn: chỉ dùng trên máy đã cài Agent có credential, trong mạng LAN tin cậy. Không có tính năng ẩn Agent, keylogger hay vô hiệu hóa bảo mật hệ điều hành.
