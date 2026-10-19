# Cài đặt môi trường

| Thành phần | Phiên bản | Ghi chú |
|---|---|---|
| JDK | 17 trở lên | Backend + Agent |
| Maven | 3.9+ | Build backend/agent |
| Node.js | 18+ (khuyên dùng 20) | Frontend |
| PostgreSQL | 14+ | Có thể dùng pgAdmin 4 để tạo database `lcms` |
| Docker (tùy chọn) | 24+ | `docker compose` chạy toàn bộ hệ thống |

Kiểm tra nhanh: `./check-prerequisites.sh` (Linux/macOS) hoặc `check-prerequisites.bat` (Windows).

`mock_server.py`: Central Server **giả** (Python) chỉ để thử Agent độc lập, không cần PostgreSQL/backend:
`python3 mock_server.py 9090` rồi chạy Agent — xem log handshake, metric, LOCK/UNLOCK.
