# ERD — LCMS

- `lcms-erd.mmd`: nguồn Mermaid (xem trực tiếp trên GitHub/VS Code/mermaid.live)
- `lcms-erd.png`: ảnh đã render

Schema thật nằm ở `../migrations/` (bảng), `../indexes/`, `../views/`, `../functions/`, `../seeds/`.
Backend tự chạy các script này khi khởi động (idempotent) — thứ tự: migrations → indexes → views → seeds (lần đầu).

Ghi chú thiết kế:
- `user_permissions`: mỗi dòng cấp quyền **hoặc theo thiết bị hoặc theo phòng** (CHECK), kèm cờ riêng `can_view_screen`.
- `agents.credential_hash` = SHA-256 của secret; secret không bao giờ được lưu.
- `command_groups` → `commands` → `command_results`: một thao tác nhiều máy = một nhóm; trạng thái nhóm tính từ các lệnh con.
- `metrics` có chính sách giữ lại `metrics.retention.hours` (mặc định 24 giờ), dọn định kỳ.
