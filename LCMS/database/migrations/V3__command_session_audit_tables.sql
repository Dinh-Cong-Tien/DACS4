-- LCMS - V3: command, session, audit

CREATE TABLE IF NOT EXISTS command_groups (
    id           BIGSERIAL PRIMARY KEY,
    user_id      BIGINT REFERENCES users(id) ON DELETE SET NULL,
    command_type VARCHAR(20) NOT NULL,
    scope        VARCHAR(80) NOT NULL,                 -- DEVICE:PC-01 | ROOM:Room A | ALL | SELECTED
    status       VARCHAR(16) NOT NULL DEFAULT 'PENDING'
                 CHECK (status IN ('PENDING','SUCCESS','PARTIAL_SUCCESS','FAILED','TIMEOUT')),
    total        INT NOT NULL DEFAULT 0,
    ip_address   VARCHAR(45),
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    completed_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS commands (
    id           BIGSERIAL PRIMARY KEY,
    command_id   VARCHAR(40) NOT NULL UNIQUE,
    group_id     BIGINT REFERENCES command_groups(id) ON DELETE CASCADE,
    user_id      BIGINT REFERENCES users(id) ON DELETE SET NULL,
    device_id    BIGINT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
    command_type VARCHAR(20) NOT NULL,
    status       VARCHAR(12) NOT NULL DEFAULT 'CREATED'
                 CHECK (status IN ('CREATED','AUTHORIZED','SENT','RECEIVED','EXECUTING','SUCCESS','FAILED','TIMEOUT')),
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    sent_at      TIMESTAMPTZ,
    completed_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS command_results (
    id             BIGSERIAL PRIMARY KEY,
    command_id     VARCHAR(40) NOT NULL REFERENCES commands(command_id) ON DELETE CASCADE,
    device_id      BIGINT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
    status         VARCHAR(12) NOT NULL,
    result_message VARCHAR(500),
    error_code     VARCHAR(40),
    completed_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS view_sessions (
    id         BIGSERIAL PRIMARY KEY,
    user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    device_id  BIGINT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
    mode       VARCHAR(8) NOT NULL DEFAULT 'FOCUS' CHECK (mode IN ('GRID','FOCUS')),
    started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    ended_at   TIMESTAMPTZ,
    status     VARCHAR(10) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','ENDED','FAILED'))
);

CREATE TABLE IF NOT EXISTS control_sessions (
    id         BIGSERIAL PRIMARY KEY,
    user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    device_id  BIGINT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
    started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    ended_at   TIMESTAMPTZ,
    status     VARCHAR(10) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','ENDED','FAILED')),
    result     VARCHAR(255)
);

CREATE TABLE IF NOT EXISTS broadcast_sessions (
    id           BIGSERIAL PRIMARY KEY,
    user_id      BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    target_scope VARCHAR(80) NOT NULL,
    target_count INT NOT NULL DEFAULT 0,
    started_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    ended_at     TIMESTAMPTZ,
    status       VARCHAR(10) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','ENDED','FAILED'))
);

CREATE TABLE IF NOT EXISTS audit_logs (
    id          BIGSERIAL PRIMARY KEY,
    user_id     BIGINT REFERENCES users(id) ON DELETE SET NULL,
    username    VARCHAR(50),
    action      VARCHAR(40) NOT NULL,
    target_type VARCHAR(30),
    target_id   VARCHAR(60),
    status      VARCHAR(12) NOT NULL DEFAULT 'SUCCESS',
    ip_address  VARCHAR(45),
    details     VARCHAR(1000),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
