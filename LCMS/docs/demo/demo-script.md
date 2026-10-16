# Kịch bản demo (18 bước)

## Chuẩn bị (một lần)
```bash
# 1) PostgreSQL: tạo database
scripts/database/create-db.sh            # hoặc .bat; hoặc pgAdmin → Create → Database → "lcms"
# 2) Build
scripts/build/build-all.sh               # hoặc build-all.bat
# 3) Chạy backend (đặt mật khẩu DB nếu khác postgres/postgres)
export LCMS_DB_PASSWORD=<mật khẩu postgres>
scripts/deployment/start-backend.sh
# 4) Chạy giao diện (cửa sổ khác)
scripts/deployment/start-frontend-dev.sh    # http://localhost:5173
```
Hoặc chạy tất cả bằng Docker: `scripts/deployment/docker-up.sh --agents` → http://localhost:8081.

Tài khoản: **admin / Admin@123** (ADMIN), **user / User@123** (USER, được xem Room A kèm màn hình, PC-04 chỉ xem thông số).

## Các bước
| # | Thao tác | Kết quả mong đợi |
|---|---|---|
| 1 | Mở http://localhost:5173, đăng nhập `admin` | Vào `/admin` (Tổng quan) |
| 2 | `scripts/deployment/run-demo-agents.sh` (5 Agent PC-01..PC-05) | Log Agent: `RUNNING` |
| 3 | Quan sát Dashboard | 5 thiết bị **Online** (toast "Thiết bị online") |
| 4 | Thẻ thống kê & biểu đồ | Tổng 5 · Online 5 · CPU/RAM từng máy (số liệu giả lập khác nhau) |
| 5 | Thiết bị → **PC-03** | Trang chi tiết: Tổng quan / Giám sát / Process |
| 6 | Tab **Xem màn hình** | Khung hình trực tiếp, hiển thị FPS/độ trễ/độ phân giải (Agent cần máy có màn hình) |
| 7 | Tab **Điều khiển** → *Bắt đầu điều khiển* | Click/gõ phím trong khung → chuột/phím của máy PC-03 phản ứng. *Kết thúc điều khiển* |
| 8 | Dashboard → *Thao tác nhanh* → **Khóa tất cả** → xác nhận | Hộp kết quả theo từng máy |
| 9 | Xem các máy | Mỗi Agent hiện cửa sổ "Máy đang được quản trị viên khóa"; trạng thái *Đã khóa* |
| 10 | **Broadcast** → phạm vi *Tất cả* → *Bắt đầu* → chọn cửa sổ/màn hình để chia sẻ | Banner "Đang broadcast" |
| 11 | Quan sát các máy | Mỗi Agent hiện cửa sổ "Broadcast" với hình của Admin |
| 12 | *Dừng broadcast* | Cửa sổ broadcast đóng |
| 13 | **Mở khóa tất cả** | Cửa sổ khóa đóng; `locked=false` |
| 14 | `scripts/deployment/demo-pc04-disconnect.sh` (ngắt PC-04) | — |
| 15 | Chờ vài giây | PC-04 → *Mất tín hiệu* → **Offline**, toast + cảnh báo "Agent offline" |
| 16 | Nhấn Enter trong script (PC-04 kết nối lại) | PC-04 kết nối lại, xác thực lại |
| 17 | Dashboard | PC-04 **Online**, cảnh báo tự **Resolved** |
| 18 | **Nhật ký (Audit)** | Thấy LOGIN, LOCK_ALL (kèm kết quả), BROADCAST_START/STOP, UNLOCK_ALL, AGENT_DISCONNECTED/CONNECTED… |

## Kịch bản phụ
- **Cảnh báo**: `DEMO_SPIKE=PC-02:60 scripts/deployment/run-demo-agents.sh` → sau 60 giây CPU PC-02 ≈ 95% → alert HIGH + thông báo; vài chục giây sau tự resolve.
- **Phân quyền**: đăng nhập `user` → chỉ thấy PC-01..03 (Room A, xem được màn hình) và PC-04 (chỉ thông số, nút "Xem màn hình" bị khóa); `/admin` bị chặn.
- **Partial success**: dừng PC-05 rồi *Khóa tất cả* → nhóm `PARTIAL_SUCCESS`, PC-05 `DEVICE_OFFLINE`.
- **Fail-safe**: khóa máy rồi tắt backend → sau ~60 giây Agent tự mở khóa.

> Demo 5 Agent trên **một** máy dùng cửa sổ nhỏ (`ui.mode=window`) để không khóa trình duyệt của Admin. Triển khai thật dùng `fullscreen` (mặc định) trên từng máy.
