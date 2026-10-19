BEGIN;

CREATE INDEX idx_devices_room_id   ON devices (room_id);
CREATE INDEX idx_devices_status    ON devices (status);
CREATE INDEX idx_devices_last_seen ON devices (last_seen) WHERE enabled;

CREATE INDEX idx_agents_status         ON agents (status);
CREATE INDEX idx_agents_last_heartbeat ON agents (last_heartbeat);

COMMIT;
