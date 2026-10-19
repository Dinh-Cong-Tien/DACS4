BEGIN;

CREATE TABLE broadcast_sessions (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id       BIGINT         NOT NULL,
    target_scope  target_scope   NOT NULL,
    room_id       BIGINT,
    command_id    UUID,
    started_at    TIMESTAMPTZ    NOT NULL DEFAULT now(),
    ended_at      TIMESTAMPTZ,
    status        session_status NOT NULL DEFAULT 'ACTIVE',
    CONSTRAINT fk_broadcast_sessions_user    FOREIGN KEY (user_id)    REFERENCES users    (id)         ON DELETE RESTRICT,
    CONSTRAINT fk_broadcast_sessions_room    FOREIGN KEY (room_id)    REFERENCES rooms    (id)         ON DELETE RESTRICT,
    CONSTRAINT fk_broadcast_sessions_command FOREIGN KEY (command_id) REFERENCES commands (command_id) ON DELETE SET NULL,
    CONSTRAINT ck_broadcast_scope CHECK (target_scope <> 'DEVICE'),
    CONSTRAINT ck_broadcast_room  CHECK ((target_scope = 'ROOM') = (room_id IS NOT NULL)),
    CONSTRAINT ck_broadcast_ended CHECK ((status = 'ACTIVE') = (ended_at IS NULL)),
    CONSTRAINT ck_broadcast_order CHECK (ended_at IS NULL OR ended_at >= started_at)
);

-- Mỗi người chỉ đang phát 1 broadcast tại một thời điểm
CREATE UNIQUE INDEX uq_broadcast_sessions_one_active_per_user
    ON broadcast_sessions (user_id) WHERE status = 'ACTIVE';

COMMENT ON COLUMN broadcast_sessions.command_id IS 'Lệnh BROADCAST_START tương ứng; danh sách máy nhận nằm ở command_results (dùng cho phạm vi SELECTED).';

COMMIT;
