-- =====================================================================
-- HYBRID LABMASTER - DATABASE INIT SCRIPT (PostgreSQL 15+)
-- NGUỒN DUY NHẤT (single source of truth) cho schema.
-- Được Docker tự chạy khi volume còn trống (docker-entrypoint-initdb.d).
-- Muốn khởi tạo lại: docker compose down -v && docker compose up -d postgres
SET client_encoding = 'UTF8';  -- tránh lỗi font tiếng Việt khi chạy bằng psql trên Windows
-- Spring Boot KHÔNG tự tạo bảng (ddl-auto=validate, spring.sql.init.mode=never).
-- Mọi thay đổi schema phải sửa file này VÀ docs/02_DATABASE_SCHEMA.md cùng lúc.
-- =====================================================================

-- 1. USERS (Tài khoản Giáo viên & Quản trị)
CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    username VARCHAR(50) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    full_name VARCHAR(100) NOT NULL,
    role VARCHAR(20) NOT NULL CHECK (role IN ('ROLE_ADMIN', 'ROLE_TEACHER')),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 2. COMPUTER_ROOMS (Phòng máy)
CREATE TABLE IF NOT EXISTS computer_rooms (
    id SERIAL PRIMARY KEY,
    room_name VARCHAR(100) UNIQUE NOT NULL,
    ip_subnet VARCHAR(50),
    description TEXT,
    -- v1.6: kích thước sơ đồ chỗ ngồi (bản đồ phòng máy)
    layout_rows SMALLINT NOT NULL DEFAULT 5 CHECK (layout_rows BETWEEN 1 AND 20),
    layout_cols SMALLINT NOT NULL DEFAULT 8 CHECK (layout_cols BETWEEN 1 AND 20)
);

-- 3. COMPUTERS (Máy trạm) - tự đăng ký khi Agent Handshake lần đầu
CREATE TABLE IF NOT EXISTS computers (
    id SERIAL PRIMARY KEY,
    room_id INT NOT NULL REFERENCES computer_rooms(id) ON DELETE CASCADE,
    computer_name VARCHAR(50) NOT NULL,
    mac_address VARCHAR(17) UNIQUE NOT NULL,
    ip_address VARCHAR(45),
    status VARCHAR(20) NOT NULL DEFAULT 'OFFLINE' CHECK (status IN ('ONLINE', 'OFFLINE', 'LOCKED', 'IN_EXAM')),
    specs_info JSONB,
    agent_version VARCHAR(20),
    last_heartbeat TIMESTAMP,
    -- Ý định khóa của giáo viên, lưu bền để khôi phục kể cả khi Server khởi động lại
    lock_requested BOOLEAN NOT NULL DEFAULT FALSE,
    lock_message VARCHAR(200),
    -- v1.6: chỗ ngồi trên sơ đồ phòng (0-based, cả hai cùng NULL = chưa xếp chỗ)
    seat_row SMALLINT,
    seat_col SMALLINT,
    -- v1.6: tài khoản Windows của lần handshake gần nhất (điểm danh)
    windows_user VARCHAR(100),
    CONSTRAINT ck_computers_seat CHECK ((seat_row IS NULL) = (seat_col IS NULL))
);
-- v1.6: mỗi ô của sơ đồ tối đa 1 máy
CREATE UNIQUE INDEX IF NOT EXISTS uq_computers_seat ON computers(room_id, seat_row, seat_col) WHERE seat_row IS NOT NULL;

-- 4. SYSTEM_METRICS (Lịch sử hiệu năng - lấy mẫu 30s/máy, giữ 7 ngày)
CREATE TABLE IF NOT EXISTS system_metrics (
    id BIGSERIAL PRIMARY KEY,
    computer_id INT NOT NULL REFERENCES computers(id) ON DELETE CASCADE,
    cpu_percent NUMERIC(5,2),
    ram_percent NUMERIC(5,2),
    disk_percent NUMERIC(5,2),
    recorded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_metrics_comp_time ON system_metrics(computer_id, recorded_at DESC);

-- 5. EXAMS (Ca thi)
CREATE TABLE IF NOT EXISTS exams (
    id SERIAL PRIMARY KEY,
    created_by INT NOT NULL REFERENCES users(id),
    room_id INT NOT NULL REFERENCES computer_rooms(id),
    title VARCHAR(200) NOT NULL,
    duration_minutes INT NOT NULL CHECK (duration_minutes BETWEEN 1 AND 300),
    exam_data JSONB NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'ACTIVE', 'ENDING', 'FINISHED')),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    started_at TIMESTAMP,
    ended_at TIMESTAMP
);
-- Mỗi phòng tối đa 1 ca thi đang diễn ra (ACTIVE, hoặc ENDING = đã gửi END_EXAM, đang chờ 10s nhận bài tự nộp)
CREATE UNIQUE INDEX IF NOT EXISTS uq_exams_one_active_per_room ON exams(room_id) WHERE status IN ('ACTIVE', 'ENDING');

-- 6. EXAM_SUBMISSIONS (Bài nộp) - mỗi máy chỉ nộp 1 lần / ca thi
CREATE TABLE IF NOT EXISTS exam_submissions (
    id BIGSERIAL PRIMARY KEY,
    exam_id INT NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
    computer_id INT NOT NULL REFERENCES computers(id),
    student_code VARCHAR(20) NOT NULL,
    student_name VARCHAR(100) NOT NULL,
    answers_payload JSONB,
    correct_count INT,
    total_questions INT,
    score NUMERIC(4,2),
    auto_submitted BOOLEAN NOT NULL DEFAULT FALSE,
    submitted_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_submission_exam_computer UNIQUE (exam_id, computer_id)
);

-- 7. EXAM_VIOLATIONS (Nhật ký vi phạm)
CREATE TABLE IF NOT EXISTS exam_violations (
    id BIGSERIAL PRIMARY KEY,
    exam_id INT NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
    computer_id INT NOT NULL REFERENCES computers(id),
    violation_type VARCHAR(50) NOT NULL CHECK (violation_type IN ('VM_DETECTED', 'MULTI_MONITOR', 'FOCUS_LOST', 'AGENT_DISCONNECTED', 'TOOL_BLOCKED', 'USB_DEVICE')), -- v1.8.9: TOOL_BLOCKED
    details TEXT,
    detected_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    -- v1.15 (chống gian lận – docs/03 Mục 19): event_id nối với ảnh bằng chứng; severity INFO = không tính điểm rủi ro;
    -- review_status do giảng viên xem xét (DISMISSED = báo nhầm, không tính điểm).
    event_id VARCHAR(40),
    severity VARCHAR(8) NOT NULL DEFAULT 'WARN' CHECK (severity IN ('WARN', 'INFO')),
    review_status VARCHAR(12) NOT NULL DEFAULT 'PENDING' CHECK (review_status IN ('PENDING', 'CONFIRMED', 'DISMISSED')),
    reviewed_by INT REFERENCES users(id) ON DELETE SET NULL,
    reviewed_at TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_violations_exam ON exam_violations(exam_id, detected_at DESC);
CREATE INDEX IF NOT EXISTS idx_violations_event ON exam_violations(exam_id, computer_id, event_id); -- v1.15

-- 8. AUDIT_LOGS (Nhật ký kiểm toán)
CREATE TABLE IF NOT EXISTS audit_logs (
    id BIGSERIAL PRIMARY KEY,
    user_id INT REFERENCES users(id),
    target_computer_id INT REFERENCES computers(id) ON DELETE SET NULL,
    action VARCHAR(50) NOT NULL,
    details TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_audit_created_at ON audit_logs(created_at DESC);
-- v1.3: lịch sử lệnh theo máy (GET /commands/history?computerId=) + ON DELETE SET NULL khi xóa máy
CREATE INDEX IF NOT EXISTS idx_audit_target ON audit_logs(target_computer_id, created_at DESC);

-- 9. ALERT_RULES (Ngưỡng cảnh báo tài nguyên – v1.3, 1 dòng / chỉ số, ADMIN sửa qua REST)
CREATE TABLE IF NOT EXISTS alert_rules (
    metric VARCHAR(10) PRIMARY KEY CHECK (metric IN ('CPU','RAM','DISK')),
    threshold_percent NUMERIC(5,2) NOT NULL CHECK (threshold_percent BETWEEN 50 AND 100),
    duration_seconds INT NOT NULL DEFAULT 60 CHECK (duration_seconds BETWEEN 0 AND 3600),
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 10. RESOURCE_ALERTS (Cảnh báo CPU/RAM/Disk vượt ngưỡng – v1.3)
CREATE TABLE IF NOT EXISTS resource_alerts (
    id BIGSERIAL PRIMARY KEY,
    computer_id INT NOT NULL REFERENCES computers(id) ON DELETE CASCADE,
    metric VARCHAR(10) NOT NULL CHECK (metric IN ('CPU','RAM','DISK')),
    threshold_percent NUMERIC(5,2) NOT NULL,
    peak_percent NUMERIC(5,2) NOT NULL,
    status VARCHAR(12) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','RESOLVED')),
    acknowledged_by INT REFERENCES users(id) ON DELETE SET NULL,
    acknowledged_at TIMESTAMP,
    started_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    resolved_at TIMESTAMP
);
-- Mỗi máy tối đa 1 cảnh báo OPEN / chỉ số
CREATE UNIQUE INDEX IF NOT EXISTS uq_alert_open ON resource_alerts(computer_id, metric) WHERE status = 'OPEN';
CREATE INDEX IF NOT EXISTS idx_alerts_started ON resource_alerts(started_at DESC);
-- GET /alerts?status=OPEN (Admin App gọi mỗi lần đăng nhập): partial index chỉ chứa dòng OPEN, sẵn thứ tự mới nhất trước
CREATE INDEX IF NOT EXISTS idx_alerts_open ON resource_alerts(started_at DESC, id DESC) WHERE status = 'OPEN';
-- GET /alerts?computerId= (trang chi tiết máy) + ON DELETE CASCADE khi xóa máy
CREATE INDEX IF NOT EXISTS idx_alerts_computer ON resource_alerts(computer_id, started_at DESC);

-- 11. ROOM_ASSIGNMENTS (Phân công phòng cho giáo viên – v1.5, docs/07 Mục 6)
-- ROLE_TEACHER chỉ thấy/điều khiển phòng có dòng ở đây (mặc định từ chối). ROLE_ADMIN luôn thấy mọi phòng
-- (dòng gán cho admin được lưu nhưng không có tác dụng). Xóa user / xóa phòng → xóa phân công (CASCADE).
CREATE TABLE IF NOT EXISTS room_assignments (
    user_id     INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    room_id     INT NOT NULL REFERENCES computer_rooms(id) ON DELETE CASCADE,
    assigned_by INT REFERENCES users(id) ON DELETE SET NULL,
    assigned_at TIMESTAMP NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, room_id)
);
-- PK (user_id, room_id) phục vụ tra theo user; index này cho tra theo phòng (cột "Giáo viên phụ trách")
CREATE INDEX IF NOT EXISTS idx_room_assignments_room ON room_assignments(room_id);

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

-- 17. SYSTEM_SETTINGS (Cấu hình hệ thống – v1.7), key/value JSON. Hiện dùng key 'terminology' = bộ từ hiển thị
-- (người quản lý / người dùng / phiên làm việc / bài kiểm tra / mã người dùng) để hệ thống dùng chung cho trường học,
-- doanh nghiệp… mà không cố định "giảng viên / sinh viên". Thiếu dòng → bộ "Chung".
CREATE TABLE IF NOT EXISTS system_settings (
    setting_key VARCHAR(50) PRIMARY KEY,
    value JSONB NOT NULL,
    updated_by INT REFERENCES users(id) ON DELETE SET NULL,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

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

-- =====================================================================
-- 22. WORKSPACES (Bài tập thực hành – v1.10, docs/03 Mục 15). File đề / bài nộp lưu trên ĐĨA của Server
-- (labmaster.workspace.dir, mặc định ./data/workspaces/<id>/), bảng chỉ giữ thông tin.
-- status: DRAFT (chưa phát) → RUNNING (đã phát, đang làm) → COLLECTING (giảng viên đã bấm Thu bài) → CLOSED.
-- Hết giờ KHÔNG tự thu – chỉ giảng viên bấm. Mỗi phòng tối đa 1 bài RUNNING/COLLECTING.
-- =====================================================================
CREATE TABLE IF NOT EXISTS workspaces (
    id SERIAL PRIMARY KEY,
    room_id INT NOT NULL REFERENCES computer_rooms(id) ON DELETE CASCADE,
    title VARCHAR(100) NOT NULL,
    folder_name VARCHAR(60) NOT NULL,
    duration_minutes INT NOT NULL CHECK (duration_minutes BETWEEN 1 AND 600),
    status VARCHAR(12) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'RUNNING', 'COLLECTING', 'CLOSED')),
    file_name VARCHAR(255) NOT NULL,
    file_size BIGINT NOT NULL,
    file_count INT NOT NULL,
    file_sha256 CHAR(64) NOT NULL,
    created_by INT NULL REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    started_at TIMESTAMP NULL,
    deadline_at TIMESTAMP NULL,
    collect_requested_at TIMESTAMP NULL,
    closed_at TIMESTAMP NULL,
    grading_config JSONB NULL          -- v1.16: cấu hình chấm tự động Java (docs/03 Mục 20); NULL = không chấm
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_workspace_active_room ON workspaces(room_id) WHERE status IN ('RUNNING', 'COLLECTING');

-- 23. WORKSPACE_SUBMISSIONS (v1.10). 1 dòng / (bài tập, máy): tạo khi phát đề tới máy; cập nhật khi máy tải đề,
-- báo trạng thái, nộp bài. late_seconds = submitted_at − deadline_at (âm = nộp trước hạn).
CREATE TABLE IF NOT EXISTS workspace_submissions (
    id SERIAL PRIMARY KEY,
    workspace_id INT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    computer_id INT NOT NULL REFERENCES computers(id) ON DELETE CASCADE,
    state VARCHAR(16) NOT NULL DEFAULT 'SENT'
        CHECK (state IN ('SENT', 'READY', 'DOWNLOAD_FAILED', 'SUBMITTED', 'SUBMIT_FAILED')),
    detail VARCHAR(200) NULL,
    student_code VARCHAR(20) NULL,
    student_name VARCHAR(100) NULL,
    downloaded_at TIMESTAMP NULL,
    submitted_at TIMESTAMP NULL,
    late_seconds INT NULL,
    file_size BIGINT NULL,
    file_count INT NULL,
    file_sha256 CHAR(64) NULL,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_workspace_submission UNIQUE (workspace_id, computer_id)
);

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
    -- v1.22: hội thoại với giảng viên (TEACHER) hay quản trị viên (ADMIN) – hai hội thoại tách biệt
    audience VARCHAR(8) NOT NULL DEFAULT 'TEACHER' CHECK (audience IN ('TEACHER', 'ADMIN')),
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

-- =====================================================================
-- 26. ACTIVITY_EVENTS (Dòng thời gian từng máy – v1.12, docs/03 Mục 17). Giữ 30 ngày.
-- =====================================================================
CREATE TABLE IF NOT EXISTS activity_events (
    id BIGSERIAL PRIMARY KEY,
    computer_id INT NOT NULL REFERENCES computers(id) ON DELETE CASCADE,
    room_id INT NULL REFERENCES computer_rooms(id) ON DELETE SET NULL,
    session_id INT NULL REFERENCES class_sessions(id) ON DELETE SET NULL,
    type VARCHAR(16) NOT NULL CHECK (type IN ('ONLINE', 'OFFLINE', 'IDLE_START', 'IDLE_END', 'USB_IN', 'USB_OUT',
        'LOCK', 'UNLOCK', 'REMOTE_START', 'REMOTE_STOP', 'EXAM_START', 'EXAM_SUBMIT', 'VIOLATION', 'APP_BLOCKED',
        'HAND_RAISE', 'MESSAGE')),
    severity VARCHAR(5) NOT NULL DEFAULT 'INFO' CHECK (severity IN ('INFO', 'WARN', 'CRIT')),
    detail VARCHAR(300) NULL,
    at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_activity_computer_time ON activity_events(computer_id, at);
CREATE INDEX IF NOT EXISTS idx_activity_room_type_time ON activity_events(room_id, type, at);

-- 27. APP_USAGE (Thời gian dùng ứng dụng – v1.12). 1 dòng / đoạn liên tục 1 ứng dụng ở phía trước (≥ 5 giây). Giữ 30 ngày.
CREATE TABLE IF NOT EXISTS app_usage (
    id BIGSERIAL PRIMARY KEY,
    computer_id INT NOT NULL REFERENCES computers(id) ON DELETE CASCADE,
    room_id INT NULL REFERENCES computer_rooms(id) ON DELETE SET NULL,
    session_id INT NULL REFERENCES class_sessions(id) ON DELETE SET NULL,
    process_name VARCHAR(80) NOT NULL,
    window_title VARCHAR(200) NULL,
    started_at TIMESTAMP NOT NULL,
    ended_at TIMESTAMP NOT NULL,
    seconds INT NOT NULL CHECK (seconds >= 0)
);
CREATE INDEX IF NOT EXISTS idx_app_usage_computer_time ON app_usage(computer_id, started_at);
CREATE INDEX IF NOT EXISTS idx_app_usage_session ON app_usage(session_id) WHERE session_id IS NOT NULL;

-- =====================================================================
-- 28. STUDENT_ATTENDANCE_OVERRIDES (Sửa tay chuyên cần theo NGƯỜI trong danh sách lớp – v1.13, docs/03 Mục 18).
-- Khác attendance_overrides (theo máy + tài khoản Windows). Không có dòng = trạng thái tự động (docs/03 Mục 14.5).
-- =====================================================================
CREATE TABLE IF NOT EXISTS student_attendance_overrides (
    session_id INT NOT NULL REFERENCES class_sessions(id) ON DELETE CASCADE,
    student_code VARCHAR(20) NOT NULL,
    status VARCHAR(10) NOT NULL CHECK (status IN ('PRESENT', 'LATE', 'ABSENT', 'EXCUSED')),
    note VARCHAR(200) NULL,
    updated_by INT NULL REFERENCES users(id) ON DELETE SET NULL,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (session_id, student_code)
);

-- 29. APP_POLICY_EXCEPTIONS (Ngoại lệ kiểm soát ứng dụng theo máy – v1.13). extra_processes rỗng = miễn hoàn toàn;
-- có mục = được dùng thêm các ứng dụng đó (BLACKLIST: bỏ khỏi danh sách chặn; WHITELIST: thêm vào danh sách cho phép).
CREATE TABLE IF NOT EXISTS app_policy_exceptions (
    room_id INT NOT NULL REFERENCES computer_rooms(id) ON DELETE CASCADE,
    computer_id INT NOT NULL REFERENCES computers(id) ON DELETE CASCADE,
    extra_processes JSONB NOT NULL DEFAULT '[]',
    note VARCHAR(100) NULL,
    updated_by INT NULL REFERENCES users(id) ON DELETE SET NULL,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (room_id, computer_id)
);

-- =====================================================================
-- 30. EXAM_EVIDENCE (Ảnh bằng chứng vi phạm / chụp theo yêu cầu – v1.15, docs/03 Mục 19). File JPEG lưu trên ĐĨA
-- của Server: labmaster.evidence.dir (mặc định ./data/evidence) / <examId>/<id>.jpg; bảng chỉ giữ thông tin.
-- kind VIOLATION: đi sau EXAM_VIOLATION cùng event_id (violation_id NULL nếu chưa nối được); MANUAL: giảng viên bấm chụp.
-- =====================================================================
CREATE TABLE IF NOT EXISTS exam_evidence (
    id BIGSERIAL PRIMARY KEY,
    exam_id INT NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
    computer_id INT NOT NULL REFERENCES computers(id) ON DELETE CASCADE,
    violation_id BIGINT REFERENCES exam_violations(id) ON DELETE SET NULL,
    event_id VARCHAR(40),
    kind VARCHAR(10) NOT NULL CHECK (kind IN ('VIOLATION', 'MANUAL')),
    violation_type VARCHAR(50),
    file_name VARCHAR(120) NOT NULL,          -- <examId>/<id>.jpg trong labmaster.evidence.dir
    size_bytes INT NOT NULL,
    foreground_process VARCHAR(120),
    foreground_title VARCHAR(200),
    screens INT,
    requested_by INT REFERENCES users(id) ON DELETE SET NULL,   -- MANUAL
    captured_at TIMESTAMP,
    received_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_evidence_exam ON exam_evidence(exam_id, computer_id);

-- 31. EXAM_INTEGRITY_REVIEWS (Kết luận gian lận của giảng viên – v1.15). 1 dòng / (ca thi, máy); không có dòng = chưa kết luận.
-- void_score chỉ TRUE khi CHEATING → điểm sau xử lý = 0 (KHÔNG sửa exam_submissions.score).
CREATE TABLE IF NOT EXISTS exam_integrity_reviews (
    exam_id INT NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
    computer_id INT NOT NULL REFERENCES computers(id) ON DELETE CASCADE,
    verdict VARCHAR(10) NOT NULL CHECK (verdict IN ('CLEAN', 'WARNING', 'CHEATING')),
    void_score BOOLEAN NOT NULL DEFAULT FALSE,
    note VARCHAR(500),
    reviewed_by INT REFERENCES users(id) ON DELETE SET NULL,
    reviewed_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (exam_id, computer_id)
);

-- =====================================================================
-- 32. WORKSPACE_GRADES (v1.16 – chấm tự động bài tập Java, docs/03 Mục 20). 1 dòng / (bài tập, máy đã nộp).
-- score = điểm máy chấm (thang max_score); override_* = giảng viên sửa tay (điểm cuối = override_score nếu có).
-- results = [{name, status, points, earned, timeMs, actual (≤ 2 KB), stderr (≤ 1 KB)}].
-- =====================================================================
CREATE TABLE IF NOT EXISTS workspace_grades (
    workspace_id INT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    computer_id INT NOT NULL REFERENCES computers(id) ON DELETE CASCADE,
    status VARCHAR(16) NOT NULL CHECK (status IN ('QUEUED', 'RUNNING', 'DONE', 'COMPILE_ERROR', 'NO_SOURCE', 'ERROR')),
    score NUMERIC(6,2),
    max_score NUMERIC(6,2),
    passed INT,
    total INT,
    compile_output TEXT,
    results JSONB,
    main_class VARCHAR(200),
    submission_hash VARCHAR(64),
    graded_at TIMESTAMP,
    override_score NUMERIC(6,2),
    override_note VARCHAR(500),
    override_by INT REFERENCES users(id) ON DELETE SET NULL,
    override_at TIMESTAMP,
    PRIMARY KEY (workspace_id, computer_id)
);

-- 33. WORKSPACE_SIMILARITY (v1.16 – phân tích độ giống, CHỈ để giảng viên xem xét, không kết luận chép bài).
-- Luôn computer_a < computer_b. Chỉ lưu cặp level ≠ NONE (hoặc cặp đã được giảng viên xem xét).
CREATE TABLE IF NOT EXISTS workspace_similarity (
    workspace_id INT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    computer_a INT NOT NULL REFERENCES computers(id) ON DELETE CASCADE,
    computer_b INT NOT NULL REFERENCES computers(id) ON DELETE CASCADE,
    structural NUMERIC(4,3) NOT NULL,
    verbatim NUMERIC(4,3) NOT NULL,
    level VARCHAR(8) NOT NULL CHECK (level IN ('NONE', 'LOW', 'REVIEW', 'HIGH')),
    reasons JSONB NOT NULL,
    review_status VARCHAR(12) NOT NULL DEFAULT 'PENDING' CHECK (review_status IN ('PENDING', 'NOT_COPIED', 'SUSPECTED')),
    review_note VARCHAR(500),
    reviewed_by INT REFERENCES users(id) ON DELETE SET NULL,
    reviewed_at TIMESTAMP,
    computed_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (workspace_id, computer_a, computer_b)
);

-- =====================================================================
-- 34. QUESTION_BANK (v1.17 – ngân hàng câu hỏi, docs/03 Mục 21). Kho riêng từng giảng viên; shared = TRUE → giảng viên
-- khác xem & dùng khi tạo đề (chỉ người tạo sửa/xóa). content = 1 câu định dạng v1.9 KHÔNG có "id".
-- content_hash = sha256(type | câu hỏi chuẩn hóa | phương án chuẩn hóa) – chống nhập trùng trong kho 1 người.
-- times_used / attempts / correct_count: cộng khi ca thi FINISHED (đúng 1 lần) → độ khó thực tế.
-- =====================================================================
CREATE TABLE IF NOT EXISTS question_bank (
    id SERIAL PRIMARY KEY,
    owner_id INT REFERENCES users(id) ON DELETE SET NULL,
    topic VARCHAR(100) NOT NULL,
    difficulty VARCHAR(6) NOT NULL CHECK (difficulty IN ('EASY', 'MEDIUM', 'HARD')),
    type VARCHAR(10) NOT NULL CHECK (type IN ('SINGLE', 'MULTIPLE', 'TRUE_FALSE', 'SHORT')),
    content JSONB NOT NULL,
    content_hash VARCHAR(64) NOT NULL,
    shared BOOLEAN NOT NULL DEFAULT FALSE,
    times_used INT NOT NULL DEFAULT 0,
    attempts INT NOT NULL DEFAULT 0,
    correct_count INT NOT NULL DEFAULT 0,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS ix_qbank_owner_topic ON question_bank(owner_id, topic);
CREATE INDEX IF NOT EXISTS ix_qbank_shared ON question_bank(shared) WHERE shared;
CREATE UNIQUE INDEX IF NOT EXISTS uq_qbank_owner_hash ON question_bank(owner_id, content_hash);

-- 35. EXAM_VARIANT_ASSIGNMENTS (v1.17 – mã đề theo chỗ ngồi, chỉ ở chế độ MÃ ĐỀ). Gán lúc bắt đầu ca (cùng transaction
-- DRAFT → ACTIVE) hoặc lần đầu phát đề cho máy vào sau; đã gán thì không bao giờ đổi. seat_* = chỗ ngồi lúc gán.
CREATE TABLE IF NOT EXISTS exam_variant_assignments (
    exam_id INT NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
    computer_id INT NOT NULL REFERENCES computers(id) ON DELETE CASCADE,
    variant_code SMALLINT NOT NULL CHECK (variant_code BETWEEN 101 AND 199),
    seat_row SMALLINT,
    seat_col SMALLINT,
    assigned_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (exam_id, computer_id)
);

-- =====================================================================
-- DỮ LIỆU MẪU
-- Mật khẩu mặc định cho cả 2 tài khoản: Password@123
-- Hash BCrypt ($2a$, cost 10) đã được kiểm chứng khớp với Password@123.
-- =====================================================================
INSERT INTO users (username, password_hash, full_name, role)
VALUES
('admin',   '$2a$10$sFBFxs7AhfvxDkZ9petfeujO7MGRTGwVMl9HtPJGzXUlqepp9dj8m', 'Quản trị viên IT',     'ROLE_ADMIN'),
('teacher', '$2a$10$sFBFxs7AhfvxDkZ9petfeujO7MGRTGwVMl9HtPJGzXUlqepp9dj8m', 'Giảng viên Thực hành', 'ROLE_TEACHER')
ON CONFLICT (username) DO NOTHING;

-- Phòng mặc định (id = 1). Agent không khai báo roomId sẽ được gán vào phòng này.
INSERT INTO computer_rooms (room_name, ip_subnet, description)
VALUES ('Phòng Lab 302 - VKU', '192.168.1.0/24', 'Dàn máy thực hành 40 máy Core i5')
ON CONFLICT (room_name) DO NOTHING;

-- Ngưỡng cảnh báo mặc định (v1.3)
INSERT INTO alert_rules (metric, threshold_percent, duration_seconds, enabled) VALUES
 ('CPU', 90, 60, TRUE), ('RAM', 90, 60, TRUE), ('DISK', 95, 0, TRUE)
ON CONFLICT (metric) DO NOTHING;

-- Phân công mẫu (v1.5): tài khoản teacher phụ trách phòng mẫu (Phòng Lab 302 - VKU, id = 1)
INSERT INTO room_assignments (user_id, room_id)
SELECT u.id, r.id FROM users u, computer_rooms r
WHERE u.username = 'teacher' AND r.room_name = 'Phòng Lab 302 - VKU'
ON CONFLICT DO NOTHING;
