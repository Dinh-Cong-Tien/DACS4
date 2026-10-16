BEGIN;

CREATE TABLE view_sessions (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id     BIGINT         NOT NULL,
    device_id   BIGINT         NOT NULL,
    started_at  TIMESTAMPTZ    NOT NULL DEFAULT now(),
    ended_at    TIMESTAMPTZ,
    status      session_status NOT NULL DEFAULT 'ACTIVE',
    CONSTRAINT fk_view_sessions_user   FOREIGN KEY (user_id)   REFERENCES users   (id) ON DELETE RESTRICT,
    CONSTRAINT fk_view_sessions_device FOREIGN KEY (device_id) REFERENCES devices (id) ON DELETE RESTRICT,
    CONSTRAINT ck_view_sessions_ended CHECK ((status = 'ACTIVE') = (ended_at IS NULL)),
    CONSTRAINT ck_view_sessions_order CHECK (ended_at IS NULL OR ended_at >= started_at)
);

COMMIT;
