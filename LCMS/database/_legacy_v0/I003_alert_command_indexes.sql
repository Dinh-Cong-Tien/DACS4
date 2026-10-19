BEGIN;

-- Alert
CREATE INDEX idx_alerts_device_created ON alerts (device_id, created_at DESC);
CREATE INDEX idx_alerts_rule_id        ON alerts (rule_id);
CREATE INDEX idx_alerts_unresolved     ON alerts (severity, created_at DESC) WHERE status <> 'RESOLVED';

-- Chống sinh trùng: mỗi (máy, rule) chỉ có tối đa 1 alert chưa RESOLVED
CREATE UNIQUE INDEX uq_alerts_one_unresolved_per_device_rule
    ON alerts (device_id, rule_id)
    WHERE status <> 'RESOLVED' AND rule_id IS NOT NULL;

CREATE INDEX idx_alert_rules_active_metric ON alert_rules (metric) WHERE enabled;

-- Command
CREATE INDEX idx_commands_user_created   ON commands (user_id, created_at DESC);
CREATE INDEX idx_commands_device_created ON commands (device_id, created_at DESC) WHERE device_id IS NOT NULL;
CREATE INDEX idx_commands_room_id        ON commands (room_id) WHERE room_id IS NOT NULL;
CREATE INDEX idx_commands_created        ON commands (created_at DESC);
-- Scheduler quét lệnh đang chạy để đánh dấu TIMEOUT
CREATE INDEX idx_commands_in_flight      ON commands (status, created_at)
    WHERE status NOT IN ('SUCCESS', 'FAILED', 'TIMEOUT');

CREATE INDEX idx_command_results_device ON command_results (device_id, completed_at DESC);

COMMIT;
