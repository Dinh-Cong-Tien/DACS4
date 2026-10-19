-- LCMS - V4: index
CREATE INDEX IF NOT EXISTS idx_metrics_device_ts        ON metrics (device_id, timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_process_device           ON process_snapshots (device_id, captured_at DESC);
CREATE INDEX IF NOT EXISTS idx_alerts_device_status     ON alerts (device_id, status);
CREATE INDEX IF NOT EXISTS idx_alerts_created           ON alerts (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_user       ON notifications (user_id, is_read, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_commands_device          ON commands (device_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_commands_group           ON commands (group_id);
CREATE INDEX IF NOT EXISTS idx_commands_status          ON commands (status);
CREATE INDEX IF NOT EXISTS idx_view_sessions_status     ON view_sessions (status);
CREATE INDEX IF NOT EXISTS idx_control_sessions_status  ON control_sessions (status);
CREATE INDEX IF NOT EXISTS idx_audit_created            ON audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_user               ON audit_logs (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_devices_room             ON devices (room_id);
CREATE INDEX IF NOT EXISTS idx_permissions_user         ON user_permissions (user_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_permissions_device ON user_permissions (user_id, device_id) WHERE device_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_permissions_room   ON user_permissions (user_id, room_id)   WHERE room_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_auth_sessions_user       ON auth_sessions (user_id, revoked);
