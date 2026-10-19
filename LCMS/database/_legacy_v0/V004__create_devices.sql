BEGIN;

CREATE TABLE devices (
    id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    device_code    VARCHAR(50)   NOT NULL,
    hostname       VARCHAR(255)  NOT NULL,
    ip_address     INET,
    mac_address    MACADDR,
    os             VARCHAR(100),
    architecture   VARCHAR(30),
    agent_version  VARCHAR(30),
    room_id        BIGINT,
    status         device_status NOT NULL DEFAULT 'OFFLINE',
    enabled        BOOLEAN       NOT NULL DEFAULT TRUE,
    last_seen      TIMESTAMPTZ,
    created_at     TIMESTAMPTZ   NOT NULL DEFAULT now(),
    updated_at     TIMESTAMPTZ   NOT NULL DEFAULT now(),
    CONSTRAINT uq_devices_device_code UNIQUE (device_code),
    CONSTRAINT uq_devices_mac_address UNIQUE (mac_address),
    CONSTRAINT ck_devices_code_format CHECK (device_code ~ '^[A-Za-z0-9_-]{2,50}$'),
    -- Muốn xóa Room phải chuyển máy sang Room khác trước
    CONSTRAINT fk_devices_room FOREIGN KEY (room_id)
        REFERENCES rooms (id) ON DELETE RESTRICT
);

CREATE TRIGGER trg_devices_set_updated_at
    BEFORE UPDATE ON devices
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

COMMENT ON TABLE  devices           IS 'Máy trạm được quản lý. Không xóa cứng khi đã có lịch sử, dùng enabled = false.';
COMMENT ON COLUMN devices.last_seen IS 'Lần cuối Server nhận heartbeat/dữ liệu từ Agent.';

COMMIT;
