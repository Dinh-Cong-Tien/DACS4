BEGIN;

CREATE TABLE metrics (
    id                BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    device_id         BIGINT       NOT NULL,
    cpu_usage         NUMERIC(5,2) NOT NULL,
    memory_usage      NUMERIC(5,2) NOT NULL,
    disk_usage        NUMERIC(5,2) NOT NULL,
    network_upload    BIGINT       NOT NULL DEFAULT 0,
    network_download  BIGINT       NOT NULL DEFAULT 0,
    recorded_at       TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT fk_metrics_device FOREIGN KEY (device_id)
        REFERENCES devices (id) ON DELETE CASCADE,
    CONSTRAINT ck_metrics_cpu     CHECK (cpu_usage    BETWEEN 0 AND 100),
    CONSTRAINT ck_metrics_memory  CHECK (memory_usage BETWEEN 0 AND 100),
    CONSTRAINT ck_metrics_disk    CHECK (disk_usage   BETWEEN 0 AND 100),
    CONSTRAINT ck_metrics_network CHECK (network_upload >= 0 AND network_download >= 0)
);

COMMENT ON COLUMN metrics.cpu_usage        IS 'Phần trăm 0-100.';
COMMENT ON COLUMN metrics.network_upload   IS 'Byte/giây.';
COMMENT ON COLUMN metrics.network_download IS 'Byte/giây.';

COMMIT;
