-- =====================================================================
-- HYBRID LABMASTER - MIGRATION v1.6 (idempotent, chạy lại nhiều lần vẫn an toàn)
-- Thêm: sơ đồ phòng (layout_rows/cols, seat_row/col), windows_user, hẹn giờ (schedules),
--       buổi học + điểm danh (class_sessions, attendance_records), chế độ tập trung (app_policies, app_block_events).
-- Áp dụng cho DB đã chạy tới v1_5.sql:
--   psql -h localhost -U labmaster -d hybrid_labmaster -f db/migrations/v1_6.sql
-- Server validate schema khi khởi động → PHẢI chạy trước khi chạy Server v1.6.
-- (Server bản cũ đang chạy vẫn hoạt động bình thường sau migration: chỉ THÊM cột/bảng.)
-- =====================================================================
SET client_encoding = 'UTF8';

-- 2. COMPUTER_ROOMS: kích thước sơ đồ chỗ ngồi
ALTER TABLE computer_rooms ADD COLUMN IF NOT EXISTS layout_rows SMALLINT NOT NULL DEFAULT 5 CHECK (layout_rows BETWEEN 1 AND 20);
ALTER TABLE computer_rooms ADD COLUMN IF NOT EXISTS layout_cols SMALLINT NOT NULL DEFAULT 8 CHECK (layout_cols BETWEEN 1 AND 20);

-- 3. COMPUTERS: chỗ ngồi (0-based) + tài khoản Windows của lần handshake gần nhất
ALTER TABLE computers ADD COLUMN IF NOT EXISTS seat_row SMALLINT;
ALTER TABLE computers ADD COLUMN IF NOT EXISTS seat_col SMALLINT;
ALTER TABLE computers ADD COLUMN IF NOT EXISTS windows_user VARCHAR(100);
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_computers_seat') THEN
        ALTER TABLE computers ADD CONSTRAINT ck_computers_seat CHECK ((seat_row IS NULL) = (seat_col IS NULL));
    END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS uq_computers_seat ON computers(room_id, seat_row, seat_col) WHERE seat_row IS NOT NULL;

-- 12. SCHEDULES (Hẹn giờ tự động – v1.6). Giờ địa phương theo labmaster.timezone (mặc định Asia/Ho_Chi_Minh).
-- Lặp hằng tuần (days_of_week = bitmask T2=1, T3=2, T4=4, T5=8, T6=16, T7=32, CN=64) HOẶC một lần (run_date) – đúng một trong hai.
CREATE TABLE IF NOT EXISTS schedules (
    id SERIAL PRIMARY KEY,
    room_id INT NOT NULL REFERENCES computer_rooms(id) ON DELETE CASCADE,
    name VARCHAR(100) NOT NULL,
    action VARCHAR(20) NOT NULL CHECK (action IN ('WAKE_ON_LAN','SHUTDOWN','LOCK_SCREEN','UNLOCK_SCREEN','START_EXAM','END_EXAM',
                                                   'START_SESSION','END_SESSION','FOCUS_ON','FOCUS_OFF')),
    days_of_week SMALLINT NULL CHECK (days_of_week BETWEEN 1 AND 127),
    run_date DATE NULL,
    run_time TIME NOT NULL,
    exam_id INT NULL REFERENCES exams(id) ON DELETE CASCADE,   -- bắt buộc với START_EXAM/END_EXAM, cùng phòng
    params JSONB NULL,                                         -- LOCK_SCREEN {message}; START_SESSION {title}; FOCUS_ON {mode, processes, message}
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    created_by INT NULL REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    last_run_at TIMESTAMP NULL,
    last_result VARCHAR(255) NULL,
    CONSTRAINT ck_schedules_repeat CHECK ((days_of_week IS NULL) <> (run_date IS NULL))
);
CREATE INDEX IF NOT EXISTS idx_schedules_room ON schedules(room_id);

-- 13. CLASS_SESSIONS (Buổi học – v1.6). Mỗi phòng tối đa 1 buổi đang mở (ended_at IS NULL).
CREATE TABLE IF NOT EXISTS class_sessions (
    id SERIAL PRIMARY KEY,
    room_id INT NOT NULL REFERENCES computer_rooms(id) ON DELETE CASCADE,
    title VARCHAR(150) NOT NULL,
    started_by INT NULL REFERENCES users(id) ON DELETE SET NULL,
    started_at TIMESTAMP NOT NULL DEFAULT NOW(),
    ended_by INT NULL REFERENCES users(id) ON DELETE SET NULL,
    ended_at TIMESTAMP NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_class_sessions_active ON class_sessions(room_id) WHERE ended_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_class_sessions_room ON class_sessions(room_id, started_at DESC);

-- 14. ATTENDANCE_RECORDS (Điểm danh – v1.6). 1 dòng / (buổi, máy, tài khoản Windows); connected_since != NULL = đang online.
CREATE TABLE IF NOT EXISTS attendance_records (
    id SERIAL PRIMARY KEY,
    session_id INT NOT NULL REFERENCES class_sessions(id) ON DELETE CASCADE,
    computer_id INT NOT NULL REFERENCES computers(id) ON DELETE CASCADE,
    windows_user VARCHAR(100) NOT NULL DEFAULT '',
    first_seen TIMESTAMP NOT NULL,
    last_seen TIMESTAMP NOT NULL,
    online_seconds INT NOT NULL DEFAULT 0,
    connected_since TIMESTAMP NULL,
    CONSTRAINT uq_attendance UNIQUE (session_id, computer_id, windows_user)
);
-- Đóng interval khi máy ngắt kết nối (tra theo máy, chỉ dòng đang mở)
CREATE INDEX IF NOT EXISTS idx_attendance_open ON attendance_records(computer_id) WHERE connected_since IS NOT NULL;

-- 15. APP_POLICIES (Chế độ tập trung – v1.6), 1 dòng / phòng. processes = mảng JSON tên .exe đã chuẩn hóa.
CREATE TABLE IF NOT EXISTS app_policies (
    room_id INT PRIMARY KEY REFERENCES computer_rooms(id) ON DELETE CASCADE,
    mode VARCHAR(10) NOT NULL CHECK (mode IN ('OFF','BLACKLIST','WHITELIST')),
    processes JSONB NOT NULL DEFAULT '[]',
    message VARCHAR(200) NULL,
    updated_by INT NULL REFERENCES users(id) ON DELETE SET NULL,
    updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

-- 16. APP_BLOCK_EVENTS (Ứng dụng bị chặn – v1.6, giữ 30 ngày)
CREATE TABLE IF NOT EXISTS app_block_events (
    id BIGSERIAL PRIMARY KEY,
    computer_id INT NOT NULL REFERENCES computers(id) ON DELETE CASCADE,
    room_id INT NULL REFERENCES computer_rooms(id) ON DELETE SET NULL,
    process_name VARCHAR(64) NOT NULL,
    window_title VARCHAR(200) NULL,
    action VARCHAR(10) NOT NULL CHECK (action IN ('KILLED','FAILED')),
    error VARCHAR(200) NULL,
    created_at TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_app_block_events_room_time ON app_block_events(room_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_app_block_events_created ON app_block_events(created_at);
