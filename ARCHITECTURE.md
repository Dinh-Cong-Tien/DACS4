# HIGH-LEVEL ARCHITECTURE (ARCHITECTURE.MD) – v1.1

> **Mô hình kiến trúc tổng thể 1 trang của Hybrid LabMaster**

---

## 1. SƠ ĐỒ KHỐI 3 TẦNG (3-TIER HYBRID ARCHITECTURE)

```
+-------------------------------------------------------------------------+
|                      MÁY GIẢNG VIÊN (ADMIN APP)                         |
|   Electron + React 18 + TypeScript + TailwindCSS + Node.js dgram        |
+-------------------+-----------------+-------------------+---------------+
                    |                 ^                   |
      REST (HTTP)   |                 | WebSocket STOMP   | UDP Multicast
      Port 8080     |                 | Port 8080 (JWT)   | 239.255.42.99:5005
      (JWT)         v                 |                   | (chunk ≤ 1200B)
+-------------------+-----------------+--------+          |
|        MÁY CHỦ TRUNG TÂM (CENTRAL SERVER)    |          |
|  Spring Boot 3 + TCP Server đa luồng + JWT   |          |
+-------------------+--------------------------+          |
                    |  Custom TCP 8888                    |
                    |  (Header 8B + JSON/JPEG)            |
                    v                                     v
+-------------------------------------------------------------------------+
|              CÁC MÁY TRẠM SINH VIÊN (40-50 MÁY WINDOWS AGENT)           |
|  .NET 8 WinForms (phiên người dùng) + Win32 Hook + WMI + UDP Receiver   |
+-------------------------------------------------------------------------+

  [ PostgreSQL 15 – db/init.sql ] <── JDBC 5432 ── chỉ CENTRAL SERVER kết nối (Agent và Admin App không truy cập DB)
```

---

## 2. BẢNG PHÂN BỔ CỔNG MẠNG VÀ GIAO THỨC

| Cổng | Giao thức | Hướng | Mục đích |
| :--- | :--- | :--- | :--- |
| **8888** | Custom TCP | Agent ↔ Server | Handshake, Heartbeat, Metrics, JPEG Remote, Input, Lệnh khóa/nguồn, Tiến trình, Đề thi, Vi phạm, Nộp bài, Báo mở/đóng Broadcast |
| **8080** | HTTP REST | Admin → Server | Đăng nhập JWT, phòng máy, lệnh điều khiển, tiến trình, remote start/stop, broadcast start/stop, ca thi, audit log |
| **8080** | WebSocket STOMP | Server ↔ Admin | Trạng thái, CPU/RAM, frame Remote (Base64), input chuột/phím, còi vi phạm, bài nộp realtime, trạng thái ca thi (`/topic/exams/{id}/status`), trạng thái phát bài giảng (`/topic/broadcast`) |
| **5005** | UDP Multicast | Admin → Agents | Nhóm `239.255.42.99`, phát bài giảng, không đi qua Server |
| **5432** | PostgreSQL | Server → DB | Tài khoản, phòng, máy, metrics, đề thi, bài nộp, vi phạm, audit |

---

## 3. CÁC LUỒNG DỮ LIỆU CHÍNH

1. **Kết nối & giám sát:** `Agent` —HANDSHAKE (token)→ `Server` (đăng ký máy) —STOMP status→ `Admin`; `Agent` —METRICS 2s→ `Server` —STOMP metrics→ `Admin`.
2. **Điều khiển từ xa 1-1:**
   - Ảnh: `Admin` —REST remote/start→ `Server` —START_REMOTE→ `Agent` —SCREEN_FRAME JPEG→ `Server` —STOMP Base64→ `Admin Canvas`.
   - Chuột/Phím: `Admin Canvas` —STOMP `/app/remote/{id}/input`→ `Server` —INPUT_EVENT→ `Agent (SendInput)`.
3. **Phát sóng bài giảng:** `Admin Electron` lấy luồng màn hình (getUserMedia) → thành công mới gọi REST broadcast/start → `Server` —BROADCAST_START {group, port}→ `Agents` (join nhóm, hiện viewer khi có frame); `Admin Electron` (JPEG → chunk) —UDP Multicast→ `Switch LAN` → `40-50 Agents`.
4. **Khóa máy & Fail-safe:** `Admin` —REST commands→ `Server` —LOCK_MACHINE→ `Agent`; mất Server ≥ 15s → Agent tự mở khóa; kết nối lại → Server gửi lại trạng thái.
5. **Phòng thi an toàn:** `Admin` —REST exams/start→ `Server` —START_EXAM (không đáp án)→ `Agent` (Anti-VM, Kiosk, Hook) —EXAM_VIOLATION→ `Server` —STOMP alerts→ `Admin`; `Agent` —SUBMIT_EXAM→ `Server` (chấm điểm) —EXAM_RESULT→ `Agent` & —STOMP submissions→ `Admin`.
