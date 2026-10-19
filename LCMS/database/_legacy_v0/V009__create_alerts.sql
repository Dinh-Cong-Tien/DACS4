BEGIN;

CREATE TABLE alerts (
    id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    device_id        BIGINT         NOT NULL,
    rule_id          BIGINT,
    severity         alert_severity NOT NULL,
    title            VARCHAR(200)   NOT NULL,
    message          TEXT,
    value            NUMERIC(10,2),
    status           alert_status   NOT NULL DEFAULT 'OPEN',
    created_at       TIMESTAMPTZ    NOT NULL DEFAULT now(),
    acknowledged_at  TIMESTAMPTZ,
    acknowledged_by  BIGINT,
    resolved_at      TIMESTAMPTZ,
    CONSTRAINT fk_alerts_device FOREIGN KEY (device_id)
        REFERENCES devices (id) ON DELETE CASCADE,
    CONSTRAINT fk_alerts_rule FOREIGN KEY (rule_id)
        REFERENCES alert_rules (id) ON DELETE SET NULL,
    CONSTRAINT fk_alerts_acknowledged_by FOREIGN KEY (acknowledged_by)
        REFERENCES users (id) ON DELETE RESTRICT,
    CONSTRAINT ck_alerts_status_timestamps CHECK (
        (status = 'OPEN'         AND acknowledged_at IS NULL     AND resolved_at IS NULL)
        OR (status = 'ACKNOWLEDGED' AND acknowledged_at IS NOT NULL AND resolved_at IS NULL)
        OR (status = 'RESOLVED'     AND resolved_at IS NOT NULL)
    ),
    CONSTRAINT ck_alerts_ack_order      CHECK (acknowledged_at IS NULL OR acknowledged_at >= created_at),
    CONSTRAINT ck_alerts_resolved_order CHECK (resolved_at IS NULL OR resolved_at >= created_at),
    CONSTRAINT ck_alerts_ack_by         CHECK (acknowledged_by IS NULL OR acknowledged_at IS NOT NULL)
);

COMMENT ON COLUMN alerts.value IS 'Giá trị đo được tại thời điểm sinh alert (ví dụ CPU = 95.30).';

COMMIT;
