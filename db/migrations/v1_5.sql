-- =====================================================================
-- HYBRID LABMASTER - MIGRATION v1.5 (idempotent, chạy lại nhiều lần vẫn an toàn)
-- Thêm: room_assignments – phân quyền theo phòng (giáo viên chỉ thấy/điều khiển phòng được phân công).
-- Áp dụng cho DB đã tạo từ db/init.sql bản cũ (sau v1_3.sql):
--   psql -h localhost -U labmaster -d hybrid_labmaster -f db/migrations/v1_5.sql
-- Server validate schema khi khởi động → PHẢI chạy trước khi chạy Server v1.5.
-- =====================================================================
SET client_encoding = 'UTF8';

-- 11. ROOM_ASSIGNMENTS (user ↔ phòng). Xóa user / xóa phòng → xóa phân công (CASCADE).
CREATE TABLE IF NOT EXISTS room_assignments (
    user_id     INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    room_id     INT NOT NULL REFERENCES computer_rooms(id) ON DELETE CASCADE,
    assigned_by INT REFERENCES users(id) ON DELETE SET NULL,
    assigned_at TIMESTAMP NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, room_id)
);
CREATE INDEX IF NOT EXISTS idx_room_assignments_room ON room_assignments(room_id);

-- GIỮ HÀNH VI CŨ CHO DỮ LIỆU ĐANG CÓ: trước v1.5 mọi giáo viên thấy mọi phòng, nên lần nâng cấp này gán
-- MỌI tài khoản ROLE_TEACHER hiện có cho MỌI phòng hiện có (không ai mất quyền đột ngột sau khi nâng cấp).
-- Quản trị viên thu hẹp lại sau ở trang Quản trị → Tài khoản → "Phân công phòng".
-- Từ đây trở đi: giáo viên MỚI và phòng MỚI mặc định KHÔNG có phân công (fail-closed).
-- Chỉ chạy khi bảng còn RỖNG (lần nâng cấp đầu tiên): chạy lại file này KHÔNG gán lại các cặp admin đã gỡ.
INSERT INTO room_assignments (user_id, room_id)
SELECT u.id, r.id FROM users u CROSS JOIN computer_rooms r
WHERE u.role = 'ROLE_TEACHER'
  AND NOT EXISTS (SELECT 1 FROM room_assignments)
ON CONFLICT DO NOTHING;
