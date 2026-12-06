-- Migration v1.12 – Giám sát chuyên sâu: dòng thời gian, thời gian dùng ứng dụng, vi phạm USB_DEVICE.
--   psql -h localhost -U labmaster -d hybrid_labmaster -f db/migrations/v1_12_activity.sql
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

ALTER TABLE exam_violations DROP CONSTRAINT IF EXISTS exam_violations_violation_type_check;
ALTER TABLE exam_violations ADD CONSTRAINT exam_violations_violation_type_check
    CHECK (violation_type IN ('VM_DETECTED', 'MULTI_MONITOR', 'FOCUS_LOST', 'AGENT_DISCONNECTED', 'TOOL_BLOCKED', 'USB_DEVICE'));
