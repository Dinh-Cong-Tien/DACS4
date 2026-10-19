BEGIN;

-- Gộp 3 loại phiên đang hoạt động cho trang Sessions của Admin
CREATE OR REPLACE VIEW v_active_sessions AS
SELECT 'VIEW'::text AS session_type, s.id AS session_id, s.user_id, u.username,
       s.device_id, d.device_code, NULL::text AS target_scope, s.started_at
  FROM view_sessions s
  JOIN users   u ON u.id = s.user_id
  JOIN devices d ON d.id = s.device_id
 WHERE s.status = 'ACTIVE'
UNION ALL
SELECT 'CONTROL'::text, s.id, s.user_id, u.username,
       s.device_id, d.device_code, NULL::text, s.started_at
  FROM control_sessions s
  JOIN users   u ON u.id = s.user_id
  JOIN devices d ON d.id = s.device_id
 WHERE s.status = 'ACTIVE'
UNION ALL
SELECT 'BROADCAST'::text, s.id, s.user_id, u.username,
       NULL::bigint, NULL::text, s.target_scope::text, s.started_at
  FROM broadcast_sessions s
  JOIN users u ON u.id = s.user_id
 WHERE s.status = 'ACTIVE';

COMMIT;
