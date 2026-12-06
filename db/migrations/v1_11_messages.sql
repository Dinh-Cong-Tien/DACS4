-- Migration v1.11 – Tin nhắn 2 chiều + Giơ tay. Chạy trên CSDL đang có:
--   psql -h localhost -U labmaster -d hybrid_labmaster -f db/migrations/v1_11_messages.sql
-- =====================================================================
-- 24. MESSAGES (Tin nhắn 2 chiều – v1.11, docs/03 Mục 16). 1 dòng / (tin, máy nhận hoặc máy gửi).
-- direction TEACHER: giảng viên → máy (tin gửi nhiều máy = nhiều dòng cùng message_id); STUDENT: máy → giảng viên.
-- session_id = buổi học đang mở của phòng lúc gửi (NULL nếu không có buổi).
-- =====================================================================
CREATE TABLE IF NOT EXISTS messages (
    id BIGSERIAL PRIMARY KEY,
    room_id INT NOT NULL REFERENCES computer_rooms(id) ON DELETE CASCADE,
    computer_id INT NOT NULL REFERENCES computers(id) ON DELETE CASCADE,
    session_id INT NULL REFERENCES class_sessions(id) ON DELETE SET NULL,
    direction VARCHAR(8) NOT NULL CHECK (direction IN ('TEACHER', 'STUDENT')),
    message_id VARCHAR(40) NULL,
    reply_to VARCHAR(40) NULL,
    sender_user_id INT NULL REFERENCES users(id) ON DELETE SET NULL,
    sender_name VARCHAR(100) NULL,
    student_code VARCHAR(20) NULL,
    student_name VARCHAR(100) NULL,
    level VARCHAR(8) NULL CHECK (level IN ('INFO', 'WARNING', 'URGENT')),
    body VARCHAR(500) NOT NULL,
    read_at TIMESTAMP NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_messages_room_time ON messages(room_id, created_at);
CREATE INDEX IF NOT EXISTS idx_messages_computer_time ON messages(computer_id, created_at);
CREATE INDEX IF NOT EXISTS idx_messages_session ON messages(session_id) WHERE session_id IS NOT NULL;

-- 25. HAND_RAISES (Giơ tay – v1.11). lowered_at NULL = đang giơ tay; mỗi máy tối đa 1 lần giơ tay đang mở.
CREATE TABLE IF NOT EXISTS hand_raises (
    id BIGSERIAL PRIMARY KEY,
    room_id INT NOT NULL REFERENCES computer_rooms(id) ON DELETE CASCADE,
    computer_id INT NOT NULL REFERENCES computers(id) ON DELETE CASCADE,
    session_id INT NULL REFERENCES class_sessions(id) ON DELETE SET NULL,
    student_code VARCHAR(20) NULL,
    student_name VARCHAR(100) NULL,
    note VARCHAR(100) NULL,
    raised_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    lowered_at TIMESTAMP NULL,
    lowered_reason VARCHAR(12) NULL CHECK (lowered_reason IN ('SELF', 'TEACHER', 'SESSION_END', 'OFFLINE')),
    lowered_by INT NULL REFERENCES users(id) ON DELETE SET NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_hand_open ON hand_raises(computer_id) WHERE lowered_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_hand_room ON hand_raises(room_id, raised_at);

