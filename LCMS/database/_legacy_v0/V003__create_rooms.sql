BEGIN;

CREATE TABLE rooms (
    id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    room_code    VARCHAR(30)  NOT NULL,
    name         VARCHAR(100) NOT NULL,
    description  TEXT,
    created_at   TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at   TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT uq_rooms_room_code   UNIQUE (room_code),
    CONSTRAINT uq_rooms_name        UNIQUE (name),
    CONSTRAINT ck_rooms_code_format CHECK (room_code ~ '^[A-Z0-9_-]{2,30}$')
);

CREATE TRIGGER trg_rooms_set_updated_at
    BEFORE UPDATE ON rooms
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

COMMENT ON TABLE  rooms           IS 'Room / Group dùng để thao tác hàng loạt (Lock/Unlock/Broadcast theo nhóm).';
COMMENT ON COLUMN rooms.room_code IS 'Mã ngắn dùng trong audit/command, ví dụ ROOM-A.';

COMMIT;
