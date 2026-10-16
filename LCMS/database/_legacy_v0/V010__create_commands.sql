BEGIN;

CREATE TABLE commands (
    id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    command_id     UUID            NOT NULL DEFAULT gen_random_uuid(),
    user_id        BIGINT          NOT NULL,
    command_type   command_type    NOT NULL,
    target_scope   target_scope    NOT NULL DEFAULT 'DEVICE',
    device_id      BIGINT,
    room_id        BIGINT,
    status         command_status  NOT NULL DEFAULT 'CREATED',
    created_at     TIMESTAMPTZ     NOT NULL DEFAULT now(),
    sent_at        TIMESTAMPTZ,
    completed_at   TIMESTAMPTZ,
    CONSTRAINT uq_commands_command_id UNIQUE (command_id),
    CONSTRAINT fk_commands_user   FOREIGN KEY (user_id)   REFERENCES users   (id) ON DELETE RESTRICT,
    CONSTRAINT fk_commands_device FOREIGN KEY (device_id) REFERENCES devices (id) ON DELETE RESTRICT,
    CONSTRAINT fk_commands_room   FOREIGN KEY (room_id)   REFERENCES rooms   (id) ON DELETE RESTRICT,

    -- device_id / room_id phải khớp với target_scope
    CONSTRAINT ck_commands_scope_target CHECK (
        (target_scope = 'DEVICE' AND device_id IS NOT NULL AND room_id IS NULL)
        OR (target_scope = 'ROOM' AND room_id IS NOT NULL AND device_id IS NULL)
        OR (target_scope IN ('ALL', 'SELECTED') AND device_id IS NULL AND room_id IS NULL)
    ),
    -- Loại lệnh phải hợp với phạm vi
    CONSTRAINT ck_commands_type_scope CHECK (
        (command_type IN ('LOCK', 'UNLOCK', 'VIEW_SCREEN', 'STOP_VIEW', 'CONTROL_REQUEST')
            AND target_scope = 'DEVICE')
        OR (command_type IN ('LOCK_ALL', 'UNLOCK_ALL')
            AND target_scope IN ('ROOM', 'ALL', 'SELECTED'))
        OR command_type IN ('BROADCAST_START', 'BROADCAST_STOP')
    ),
    CONSTRAINT ck_commands_completed CHECK (
        (status IN ('SUCCESS', 'FAILED', 'TIMEOUT')) = (completed_at IS NOT NULL)
    ),
    CONSTRAINT ck_commands_sent CHECK (
        status NOT IN ('SENT', 'RECEIVED', 'EXECUTING') OR sent_at IS NOT NULL
    ),
    CONSTRAINT ck_commands_sent_order      CHECK (sent_at IS NULL OR sent_at >= created_at),
    CONSTRAINT ck_commands_completed_order CHECK (completed_at IS NULL OR completed_at >= created_at)
);

COMMENT ON TABLE  commands            IS 'Lệnh Admin/User gửi xuống Agent. Lệnh nhiều máy (LOCK_ALL...) là 1 dòng ở đây + nhiều dòng ở command_results.';
COMMENT ON COLUMN commands.command_id IS 'UUID dùng trong giao thức TCP (commandId).';

COMMIT;
