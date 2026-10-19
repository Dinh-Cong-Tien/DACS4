BEGIN;

CREATE TABLE control_sessions (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id     BIGINT         NOT NULL,
    device_id   BIGINT         NOT NULL,
    started_at  TIMESTAMPTZ    NOT NULL DEFAULT now(),
    ended_at    TIMESTAMPTZ,
    status      session_status NOT NULL DEFAULT 'ACTIVE',
    CONSTRAINT fk_control_sessions_user   FOREIGN KEY (user_id)   REFERENCES users   (id) ON DELETE RESTRICT,
    CONSTRAINT fk_control_sessions_device FOREIGN KEY (device_id) REFERENCES devices (id) ON DELETE RESTRICT,
    CONSTRAINT ck_control_sessions_ended CHECK ((status = 'ACTIVE') = (ended_at IS NULL)),
    CONSTRAINT ck_control_sessions_order CHECK (ended_at IS NULL OR ended_at >= started_at)
);

-- Mỗi máy chỉ được 1 phiên điều khiển ACTIVE tại một thời điểm
CREATE UNIQUE INDEX uq_control_sessions_one_active_per_device
    ON control_sessions (device_id) WHERE status = 'ACTIVE';

COMMIT;
