BEGIN;

-- Các con số ở Admin Dashboard: Total, Online, Offline, Locked, Warning, Critical, Active Sessions
CREATE OR REPLACE VIEW v_dashboard_stats AS
SELECT
    (SELECT count(*) FROM devices WHERE enabled)                          AS total_devices,
    (SELECT count(*) FROM devices WHERE enabled AND status = 'ONLINE')    AS online_devices,
    (SELECT count(*) FROM devices WHERE enabled AND status = 'OFFLINE')   AS offline_devices,
    (SELECT count(*) FROM devices WHERE enabled AND status = 'LOCKED')    AS locked_devices,
    (SELECT count(*) FROM devices WHERE enabled AND status = 'WARNING')   AS warning_devices,
    (SELECT count(*) FROM alerts  WHERE status = 'OPEN')                  AS open_alerts,
    (SELECT count(*) FROM alerts  WHERE status <> 'RESOLVED'
                                    AND severity = 'CRITICAL')            AS critical_alerts,
    (SELECT count(*) FROM view_sessions      WHERE status = 'ACTIVE')
  + (SELECT count(*) FROM control_sessions   WHERE status = 'ACTIVE')
  + (SELECT count(*) FROM broadcast_sessions WHERE status = 'ACTIVE')     AS active_sessions;

COMMIT;
