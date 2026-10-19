# Báo cáo dự án — LCMS

## Chương 1 — Giới thiệu
Phòng máy thực hành cần một công cụ để giảng viên/quản trị theo dõi tình trạng máy, xem và hỗ trợ trực tiếp, kiểm soát giờ làm bài và trình chiếu. LCMS đáp ứng bằng một Central Server, Agent trên từng máy và Dashboard web.

## Chương 2 — Yêu cầu
Xem `docs/requirements/requirements.md`.

## Chương 3 — Phân tích & thiết kế
Kiến trúc, luồng xử lý (Remote View, Lock All): `docs/architecture/architecture.md`. Thiết kế mô-đun, máy trạng thái, ERD: `docs/design/design.md`, `database/erd`. Giao thức Server↔Agent: `protocol/`.

## Chương 4 — Bảo mật
Xem `docs/security/security.md` (xác thực, RBAC, phân quyền dữ liệu, Agent challenge–response, audit, fail-safe, hạn chế).

## Chương 5 — Cài đặt
| Thành phần | Công nghệ | Ghi chú |
|---|---|---|
| Server | Spring Boot 3, JDBC, WebSocket, PostgreSQL | 77 lớp Java, 67 REST endpoint, TCP NDJSON |
| Agent | Java 17 thuần (không thư viện ngoài) | monitor, process, screen (Robot), control, lockdown (Swing kiosk), broadcast |
| Dashboard | React + TypeScript + Vite + Tailwind | 36 trang (ADMIN, USER, khách) + layout, 40 component |
| Authentication | JWT + phiên DB, BCrypt, rate-limit | |
| Monitoring / Process | Agent → METRIC / PROCESS_LIST → DB → WebSocket | |
| Remote View / Control | Robot (chụp, chuột, phím) → JPEG base64 | Grid ≈ 1 FPS/320px; Focus ≈ 8 FPS/1280px |
| Lockdown | Cửa sổ kiosk do Agent quản lý + fail-safe | không can thiệp bảo mật OS |
| Broadcast | `getDisplayMedia` → JPEG → WS → TCP → Agent | ≈ 8 FPS, tối đa 1280px |

## Chương 6 — Kiểm thử
Xem `docs/testing/test-plan.md` và `test-results.md` (ghi rõ phần đã chạy, phần chưa chạy được trong môi trường phát triển, và 3 lỗi thật đã phát hiện/sửa).

## Chương 7 — Kết quả
Demo 18 bước: `docs/demo/demo-script.md`. Ảnh chụp màn hình & số đo hiệu năng: **cần bổ sung sau khi chạy trên LAN thật** (chưa có trong gói này).

## Chương 8 — Kết luận & hướng phát triển
**Đạt được**: đủ các nhóm chức năng của đặc tả (giám sát, view, control, lockdown, broadcast, alert, phân quyền, audit) trong một kiến trúc tách lớp rõ ràng, protocol riêng, mã Agent không phụ thuộc thư viện ngoài.
**Hạn chế**: chưa có TLS tích hợp cho TCP Agent; chụp màn hình bằng Robot (chưa dùng mã hóa video/ DXGI); Agent chưa chạy như dịch vụ hệ điều hành; đặt lại mật khẩu chưa có SMTP; chưa đo hiệu năng quy mô lớn; rate-limit trong bộ nhớ.
**Hướng phát triển**: TLS/mTLS cho Agent; **P2P/WebRTC** cho Remote View để giảm tải Server; nén video (H.264/VP8) thay JPEG; cài Agent như Windows Service/systemd; cập nhật Agent tự động; đa ngôn ngữ giao diện; báo cáo xuất PDF/Excel; Prometheus metrics.
