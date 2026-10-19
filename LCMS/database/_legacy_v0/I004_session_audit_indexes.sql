BEGIN;

CREATE INDEX idx_view_sessions_device_started ON view_sessions (device_id, started_at DESC);
CREATE INDEX idx_view_sessions_user_started   ON view_sessions (user_id, started_at DESC);
CREATE INDEX idx_view_sessions_active         ON view_sessions (device_id) WHERE status = 'ACTIVE';

CREATE INDEX idx_control_sessions_device_started ON control_sessions (device_id, started_at DESC);
CREATE INDEX idx_control_sessions_user_started   ON control_sessions (user_id, started_at DESC);

CREATE INDEX idx_broadcast_sessions_user_started ON broadcast_sessions (user_id, started_at DESC);

CREATE INDEX idx_audit_logs_created        ON audit_logs (created_at DESC);
CREATE INDEX idx_audit_logs_user_created   ON audit_logs (user_id, created_at DESC);
CREATE INDEX idx_audit_logs_action_created ON audit_logs (action, created_at DESC);
CREATE INDEX idx_audit_logs_target         ON audit_logs (target_type, target_id);

COMMIT;
