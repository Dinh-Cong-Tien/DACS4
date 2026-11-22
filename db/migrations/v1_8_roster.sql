-- =====================================================================
-- HYBRID LABMASTER - MIGRATION v1.8 (Danh sách lớp + Mã phòng + Phòng chờ) – idempotent, chạy lại nhiều lần vẫn an toàn
-- Thêm: student_classes, students, session_participants; class_sessions thêm class_id + room_code.
-- Áp dụng cho DB đã chạy tới v1_7_attendance.sql:
--   psql -h localhost -U labmaster -d hybrid_labmaster -f db/migrations/v1_8_roster.sql
-- Server validate schema khi khởi động → PHẢI chạy trước khi chạy Server mới. Chỉ THÊM bảng / cột.
-- =====================================================================
SET client_encoding = 'UTF8';

-- 19. STUDENT_CLASSES (Lớp – v1.8). activation_code: 8 ký tự [23456789ABCDEFGHJKMNPQRSTUVWXYZ], hiển thị "ABCD-EFGH";
-- người dùng dùng 1 lần để kích hoạt tài khoản (đặt PIN). owner_id = người tạo (giảng viên chỉ thấy lớp của mình).
CREATE TABLE IF NOT EXISTS student_classes (
    id SERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    activation_code VARCHAR(8) NOT NULL UNIQUE,
    owner_id INT REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 20. STUDENTS (Danh sách lớp – v1.8). 1 dòng / (lớp, mã người dùng). pin_hash = BCrypt của PIN 4–6 chữ số;
-- NULL = chưa kích hoạt (hoặc giáo viên vừa đặt lại PIN).
CREATE TABLE IF NOT EXISTS students (
    id SERIAL PRIMARY KEY,
    class_id INT NOT NULL REFERENCES student_classes(id) ON DELETE CASCADE,
    student_code VARCHAR(20) NOT NULL,
    full_name VARCHAR(100) NOT NULL,
    pin_hash VARCHAR(100) NULL,
    activated_at TIMESTAMP NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_students_class_code UNIQUE (class_id, student_code)
);
CREATE INDEX IF NOT EXISTS idx_students_code ON students(student_code);

-- Buổi học gắn lớp (tùy chọn) + mã phòng 6 ký tự (chỉ có giá trị khi buổi đang mở; kết thúc → NULL = hết hạn).
ALTER TABLE class_sessions ADD COLUMN IF NOT EXISTS class_id INT NULL REFERENCES student_classes(id) ON DELETE SET NULL;
ALTER TABLE class_sessions ADD COLUMN IF NOT EXISTS room_code VARCHAR(6) NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_class_sessions_room_code ON class_sessions(room_code) WHERE room_code IS NOT NULL;

-- 21. SESSION_PARTICIPANTS (Người vào buổi – v1.8). 1 dòng / (buổi, mã người dùng).
-- status: PENDING (phòng chờ) / ADMITTED (đã vào) / REJECTED (bị từ chối). left_at != NULL = đã rời máy (đăng xuất,
-- sang máy khác bị thay, buổi kết thúc). in_roster = mã có trong danh sách lớp của buổi; verified = đã xác thực bằng PIN.
CREATE TABLE IF NOT EXISTS session_participants (
    id SERIAL PRIMARY KEY,
    session_id INT NOT NULL REFERENCES class_sessions(id) ON DELETE CASCADE,
    student_code VARCHAR(20) NOT NULL,
    full_name VARCHAR(100) NOT NULL,
    student_id INT NULL REFERENCES students(id) ON DELETE SET NULL,
    computer_id INT NULL REFERENCES computers(id) ON DELETE SET NULL,
    status VARCHAR(10) NOT NULL CHECK (status IN ('PENDING', 'ADMITTED', 'REJECTED')),
    in_roster BOOLEAN NOT NULL DEFAULT FALSE,
    verified BOOLEAN NOT NULL DEFAULT FALSE,
    joined_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    admitted_at TIMESTAMP NULL,
    decided_by INT NULL REFERENCES users(id) ON DELETE SET NULL,
    left_at TIMESTAMP NULL,
    CONSTRAINT uq_session_participant UNIQUE (session_id, student_code)
);
CREATE INDEX IF NOT EXISTS idx_participants_computer ON session_participants(computer_id) WHERE left_at IS NULL;
