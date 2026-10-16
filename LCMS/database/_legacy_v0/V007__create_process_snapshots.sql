BEGIN;

CREATE TABLE process_snapshots (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    device_id     BIGINT       NOT NULL,
    process_name  VARCHAR(255) NOT NULL,
    pid           INTEGER      NOT NULL,
    cpu_usage     NUMERIC(5,2) NOT NULL DEFAULT 0,
    memory_usage  BIGINT       NOT NULL DEFAULT 0,
    start_time    TIMESTAMPTZ,
    captured_at   TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT fk_process_snapshots_device FOREIGN KEY (device_id)
        REFERENCES devices (id) ON DELETE CASCADE,
    CONSTRAINT ck_process_snapshots_pid    CHECK (pid >= 0),
    CONSTRAINT ck_process_snapshots_cpu    CHECK (cpu_usage BETWEEN 0 AND 100),
    CONSTRAINT ck_process_snapshots_memory CHECK (memory_usage >= 0)
);

COMMENT ON COLUMN process_snapshots.cpu_usage    IS 'Phần trăm 0-100 (Agent chuẩn hóa theo số nhân CPU).';
COMMENT ON COLUMN process_snapshots.memory_usage IS 'Đơn vị byte.';

COMMIT;
