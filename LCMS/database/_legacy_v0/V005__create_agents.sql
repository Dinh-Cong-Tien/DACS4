BEGIN;

CREATE TABLE agents (
    id                BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    device_id         BIGINT       NOT NULL,
    agent_id          UUID         NOT NULL DEFAULT gen_random_uuid(),
    credential_hash   VARCHAR(255) NOT NULL,
    version           VARCHAR(30),
    status            agent_status NOT NULL DEFAULT 'OFFLINE',
    last_heartbeat    TIMESTAMPTZ,
    connected_at      TIMESTAMPTZ,
    disconnected_at   TIMESTAMPTZ,
    created_at        TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at        TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT uq_agents_device_id UNIQUE (device_id),   -- 1 máy = 1 Agent
    CONSTRAINT uq_agents_agent_id  UNIQUE (agent_id),
    CONSTRAINT fk_agents_device FOREIGN KEY (device_id)
        REFERENCES devices (id) ON DELETE CASCADE
);

CREATE TRIGGER trg_agents_set_updated_at
    BEFORE UPDATE ON agents
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

COMMENT ON COLUMN agents.credential_hash IS 'Hash credential Agent dùng để xác thực với Server, không lưu bản gốc.';

COMMIT;
