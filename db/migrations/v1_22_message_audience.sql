-- Migration v1.22 – Tin nhắn tách theo người nhận (giảng viên / quản trị viên), docs/03 Mục 16.
-- Server v1.22 tự chạy câu lệnh này lúc khởi động (server/src/main/resources/db/upgrade.sql); file này để chạy tay nếu cần:
--   psql -h localhost -U labmaster -d hybrid_labmaster -f db/migrations/v1_22_message_audience.sql
-- Tin cũ (trước v1.22) thuộc hội thoại với giảng viên.
ALTER TABLE messages ADD COLUMN IF NOT EXISTS audience VARCHAR(8) NOT NULL DEFAULT 'TEACHER' CHECK (audience IN ('TEACHER', 'ADMIN'));
