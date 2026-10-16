BEGIN;

CREATE TABLE alert_rules (
    id                BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name              VARCHAR(100)   NOT NULL,
    description       TEXT,
    metric            rule_metric    NOT NULL,
    operator          rule_operator  NOT NULL DEFAULT 'GT',
    threshold         NUMERIC(10,2)  NOT NULL,
    duration_seconds  INTEGER        NOT NULL DEFAULT 0,
    severity          alert_severity NOT NULL,
    enabled           BOOLEAN        NOT NULL DEFAULT TRUE,
    created_by        BIGINT,
    created_at        TIMESTAMPTZ    NOT NULL DEFAULT now(),
    updated_at        TIMESTAMPTZ    NOT NULL DEFAULT now(),
    CONSTRAINT uq_alert_rules_name UNIQUE (name),
    CONSTRAINT fk_alert_rules_created_by FOREIGN KEY (created_by)
        REFERENCES users (id) ON DELETE RESTRICT,
    CONSTRAINT ck_alert_rules_duration CHECK (duration_seconds >= 0),
    -- CPU/RAM/Disk là phần trăm 0-100; AGENT_OFFLINE là số giây mất kết nối (> 0)
    CONSTRAINT ck_alert_rules_threshold CHECK (
        (metric = 'AGENT_OFFLINE' AND threshold > 0)
        OR (metric <> 'AGENT_OFFLINE' AND threshold BETWEEN 0 AND 100)
    )
);

CREATE TRIGGER trg_alert_rules_set_updated_at
    BEFORE UPDATE ON alert_rules
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

COMMENT ON COLUMN alert_rules.threshold        IS 'Phần trăm với CPU/RAM/DISK; số giây với AGENT_OFFLINE.';
COMMENT ON COLUMN alert_rules.duration_seconds IS 'Điều kiện phải đúng liên tục bao lâu mới sinh alert (0 = ngay lập tức).';

COMMIT;
