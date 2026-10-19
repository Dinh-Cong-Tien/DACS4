BEGIN;

-- Danh sách máy kèm Room, trạng thái Agent, metric mới nhất, số alert chưa xử lý xong
CREATE OR REPLACE VIEW v_device_overview AS
SELECT
    d.id            AS device_id,
    d.device_code,
    d.hostname,
    d.ip_address,
    d.os,
    d.status        AS device_status,
    d.enabled,
    d.last_seen,
    r.id            AS room_id,
    r.name          AS room_name,
    a.status        AS agent_status,
    a.version       AS agent_version,
    a.last_heartbeat,
    m.cpu_usage,
    m.memory_usage,
    m.disk_usage,
    m.recorded_at   AS metric_at,
    COALESCE(al.unresolved_alerts, 0) AS unresolved_alerts
FROM devices d
LEFT JOIN rooms  r ON r.id = d.room_id
LEFT JOIN agents a ON a.device_id = d.id
LEFT JOIN LATERAL (
    SELECT cpu_usage, memory_usage, disk_usage, recorded_at
      FROM metrics
     WHERE device_id = d.id
     ORDER BY recorded_at DESC
     LIMIT 1
) m ON TRUE
LEFT JOIN LATERAL (
    SELECT count(*) AS unresolved_alerts
      FROM alerts
     WHERE device_id = d.id AND status <> 'RESOLVED'
) al ON TRUE;

COMMIT;
