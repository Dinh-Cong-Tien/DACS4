-- Nâng cấp CSDL đang chạy lúc Server khởi động (spring.sql.init, TRƯỚC khi Hibernate kiểm tra schema).
-- Chỉ câu lệnh idempotent (IF NOT EXISTS) – chạy lại mỗi lần khởi động không đổi gì. Lỗi (vd. user không phải chủ bảng)
-- chỉ ghi log; khi đó chạy tay file tương ứng trong db/migrations/.
-- v1.22: tin nhắn tách theo người nhận (giảng viên / quản trị viên)
ALTER TABLE messages ADD COLUMN IF NOT EXISTS audience VARCHAR(8) NOT NULL DEFAULT 'TEACHER' CHECK (audience IN ('TEACHER', 'ADMIN'));
