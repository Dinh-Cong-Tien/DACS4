-- LCMS - V5: view phục vụ dashboard / báo cáo
CREATE OR REPLACE VIEW v_device_overview AS
SELECT d.id, d.device_code, d.hostname, d.ip_address, d.status, d.locked, d.enabled,
       d.last_seen, r.name AS room_name,
       m.cpu_usage, m.memory_usage, m.disk_usage, m.timestamp AS metric_time
FROM devices d
LEFT JOIN rooms r ON r.id = d.room_id
LEFT JOIN LATERAL (
    SELECT cpu_usage, memory_usage, disk_usage, timestamp
    FROM metrics WHERE device_id = d.id ORDER BY timestamp DESC LIMIT 1
) m ON TRUE;

CREATE OR REPLACE VIEW v_group_command_summary AS
SELECT g.id AS group_id, g.command_type, g.scope, g.status, g.total, g.created_at,
       COUNT(*) FILTER (WHERE c.status = 'SUCCESS')  AS success_count,
       COUNT(*) FILTER (WHERE c.status = 'FAILED')   AS failed_count,
       COUNT(*) FILTER (WHERE c.status = 'TIMEOUT')  AS timeout_count
FROM command_groups g
LEFT JOIN commands c ON c.group_id = g.id
GROUP BY g.id;
