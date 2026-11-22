-- =====================================================================
-- HYBRID LABMASTER - MIGRATION v1.7 (bổ sung điểm danh) – idempotent, chạy lại nhiều lần vẫn an toàn
-- Thêm: attendance_overrides (người quản lý sửa tay trạng thái điểm danh, vd. "Vắng có phép" khi người dùng xin nghỉ qua mail).
-- Áp dụng cho DB đã chạy tới v1_7.sql:
--   psql -h localhost -U labmaster -d hybrid_labmaster -f db/migrations/v1_7_attendance.sql
-- Server validate schema khi khởi động → PHẢI chạy trước khi chạy Server mới. Chỉ THÊM bảng.
-- =====================================================================
SET client_encoding = 'UTF8';

-- 18. ATTENDANCE_OVERRIDES (Sửa tay điểm danh – v1.7). 1 dòng / (buổi, máy, tài khoản Windows) – cùng khóa với dòng của
-- báo cáo; dòng "Vắng" (máy không có bản ghi) dùng windows_user = ''. Xóa dòng = trở lại trạng thái tự động.
CREATE TABLE IF NOT EXISTS attendance_overrides (
    id SERIAL PRIMARY KEY,
    session_id INT NOT NULL REFERENCES class_sessions(id) ON DELETE CASCADE,
    computer_id INT NOT NULL REFERENCES computers(id) ON DELETE CASCADE,
    windows_user VARCHAR(100) NOT NULL DEFAULT '',
    status VARCHAR(10) NOT NULL CHECK (status IN ('PRESENT', 'LATE', 'ABSENT', 'EXCUSED')),
    note VARCHAR(200) NULL,
    updated_by INT REFERENCES users(id) ON DELETE SET NULL,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_attendance_override UNIQUE (session_id, computer_id, windows_user)
);
