BEGIN;

CREATE TABLE command_results (
    id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    command_id      UUID            NOT NULL,
    device_id       BIGINT          NOT NULL,
    status          command_status  NOT NULL DEFAULT 'CREATED',
    result_message  TEXT,
    error_code      VARCHAR(50),
    completed_at    TIMESTAMPTZ,
    CONSTRAINT uq_command_results_command_device UNIQUE (command_id, device_id),
    CONSTRAINT fk_command_results_command FOREIGN KEY (command_id)
        REFERENCES commands (command_id) ON DELETE CASCADE,
    CONSTRAINT fk_command_results_device FOREIGN KEY (device_id)
        REFERENCES devices (id) ON DELETE RESTRICT,
    CONSTRAINT ck_command_results_completed CHECK (
        (status IN ('SUCCESS', 'FAILED', 'TIMEOUT')) = (completed_at IS NOT NULL)
    ),
    CONSTRAINT ck_command_results_error CHECK (
        error_code IS NULL OR status IN ('FAILED', 'TIMEOUT')
    )
);

COMMENT ON TABLE command_results IS 'Kết quả theo từng máy của một command. Dùng để hiển thị kết quả một phần (partial result) của LOCK_ALL.';

COMMIT;
