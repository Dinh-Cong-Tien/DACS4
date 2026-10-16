-- LCMS - V1: bảng lõi (users, rooms, devices, agents, quyền, phiên đăng nhập, cấu hình)
-- Script idempotent: có thể chạy lại nhiều lần.

CREATE TABLE IF NOT EXISTS users (
    id            BIGSERIAL PRIMARY KEY,
    username      VARCHAR(50)  NOT NULL UNIQUE,
    email         VARCHAR(120) NOT NULL UNIQUE,
    password_hash VARCHAR(100) NOT NULL,
    full_name     VARCHAR(120) NOT NULL,
    role          VARCHAR(10)  NOT NULL CHECK (role IN ('ADMIN','TEACHER','STUDENT','USER')),
    status        VARCHAR(10)  NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','DISABLED')),
    avatar_url    TEXT,
    preferences   TEXT         NOT NULL DEFAULT '{}',
    created_at    TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ  NOT NULL DEFAULT now(),
    last_login    TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS rooms (
    id          BIGSERIAL PRIMARY KEY,
    name        VARCHAR(80) NOT NULL UNIQUE,
    description VARCHAR(255),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS devices (
    id             BIGSERIAL PRIMARY KEY,
    device_code    VARCHAR(40) NOT NULL UNIQUE,
    hostname       VARCHAR(120),
    ip_address     VARCHAR(45),
    mac_address    VARCHAR(30),
    os             VARCHAR(120),
    architecture   VARCHAR(20),
    agent_version  VARCHAR(20),
    room_id        BIGINT REFERENCES rooms(id) ON DELETE SET NULL,
    status         VARCHAR(12) NOT NULL DEFAULT 'OFFLINE' CHECK (status IN ('ONLINE','OFFLINE','TIMEOUT','CONNECTING')),
    locked         BOOLEAN     NOT NULL DEFAULT FALSE,
    enabled        BOOLEAN     NOT NULL DEFAULT TRUE,
    uptime_seconds BIGINT      NOT NULL DEFAULT 0,
    last_seen      TIMESTAMPTZ,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS agents (
    id              BIGSERIAL PRIMARY KEY,
    device_id       BIGINT NOT NULL UNIQUE REFERENCES devices(id) ON DELETE CASCADE,
    agent_id        VARCHAR(60) NOT NULL UNIQUE,
    credential_hash VARCHAR(64) NOT NULL,          -- SHA-256 hex của secret (secret không lưu)
    version         VARCHAR(20),
    status          VARCHAR(12) NOT NULL DEFAULT 'OFFLINE' CHECK (status IN ('ONLINE','OFFLINE','ERROR')),
    last_error      VARCHAR(255),
    last_heartbeat  TIMESTAMPTZ,
    connected_at    TIMESTAMPTZ,
    disconnected_at TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Quyền xem của USER: theo từng device hoặc theo cả room
CREATE TABLE IF NOT EXISTS user_permissions (
    id              BIGSERIAL PRIMARY KEY,
    user_id         BIGINT  NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    device_id       BIGINT  REFERENCES devices(id) ON DELETE CASCADE,
    room_id         BIGINT  REFERENCES rooms(id) ON DELETE CASCADE,
    can_view_screen BOOLEAN NOT NULL DEFAULT FALSE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK ((device_id IS NOT NULL AND room_id IS NULL) OR (device_id IS NULL AND room_id IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS auth_sessions (
    id         BIGSERIAL PRIMARY KEY,
    user_id    BIGINT       NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    jti        VARCHAR(64)  NOT NULL UNIQUE,
    ip_address VARCHAR(45),
    user_agent VARCHAR(255),
    created_at TIMESTAMPTZ  NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ  NOT NULL,
    revoked    BOOLEAN      NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS password_reset_tokens (
    id         BIGSERIAL PRIMARY KEY,
    user_id    BIGINT       NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash VARCHAR(64)  NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ  NOT NULL,
    used       BOOLEAN      NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS system_settings (
    setting_key   VARCHAR(60) PRIMARY KEY,
    setting_value VARCHAR(255) NOT NULL,
    description   VARCHAR(255),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
