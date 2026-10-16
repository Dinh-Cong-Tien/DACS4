-- LCMS - V2: metrics, process, alert, notification

CREATE TABLE IF NOT EXISTS metrics (
    id               BIGSERIAL PRIMARY KEY,
    device_id        BIGINT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
    cpu_usage        NUMERIC(5,2) NOT NULL,
    memory_usage     NUMERIC(5,2) NOT NULL,
    disk_usage       NUMERIC(5,2) NOT NULL,
    network_upload   BIGINT NOT NULL DEFAULT 0,   -- bytes/giây
    network_download BIGINT NOT NULL DEFAULT 0,   -- bytes/giây
    timestamp        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS process_snapshots (
    id           BIGSERIAL PRIMARY KEY,
    device_id    BIGINT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
    process_name VARCHAR(255) NOT NULL,
    pid          BIGINT NOT NULL,
    cpu_usage    NUMERIC(6,2) NOT NULL DEFAULT 0,
    memory_usage BIGINT NOT NULL DEFAULT 0,        -- bytes
    start_time   TIMESTAMPTZ,
    captured_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS alert_rules (
    id         BIGSERIAL PRIMARY KEY,
    name       VARCHAR(100) NOT NULL UNIQUE,
    metric     VARCHAR(20)  NOT NULL CHECK (metric IN ('CPU','RAM','DISK','AGENT_OFFLINE')),
    operator   VARCHAR(4)   NOT NULL DEFAULT '>' CHECK (operator IN ('>','>=','<','<=')),
    threshold  NUMERIC(6,2) NOT NULL DEFAULT 0,
    severity   VARCHAR(10)  NOT NULL CHECK (severity IN ('INFO','LOW','MEDIUM','HIGH','CRITICAL')),
    enabled    BOOLEAN      NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS alerts (
    id              BIGSERIAL PRIMARY KEY,
    device_id       BIGINT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
    rule_id         BIGINT REFERENCES alert_rules(id) ON DELETE SET NULL,
    severity        VARCHAR(10)  NOT NULL,
    title           VARCHAR(150) NOT NULL,
    message         VARCHAR(500) NOT NULL,
    value           NUMERIC(8,2),
    status          VARCHAR(14)  NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','ACKNOWLEDGED','RESOLVED')),
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT now(),
    acknowledged_at TIMESTAMPTZ,
    resolved_at     TIMESTAMPTZ
);

-- Mỗi người nhận có một bản ghi riêng (để lưu trạng thái đã đọc)
CREATE TABLE IF NOT EXISTS notifications (
    id         BIGSERIAL PRIMARY KEY,
    user_id    BIGINT       NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type       VARCHAR(20)  NOT NULL CHECK (type IN ('DEVICE','ALERT','SYSTEM')),
    title      VARCHAR(150) NOT NULL,
    message    VARCHAR(500) NOT NULL,
    device_id  BIGINT REFERENCES devices(id) ON DELETE CASCADE,
    alert_id   BIGINT REFERENCES alerts(id) ON DELETE CASCADE,
    is_read    BOOLEAN      NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ  NOT NULL DEFAULT now()
);
