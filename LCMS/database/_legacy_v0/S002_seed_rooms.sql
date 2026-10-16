BEGIN;

INSERT INTO rooms (room_code, name, description) VALUES
    ('ROOM-A', 'Room A', 'Phòng máy A'),
    ('ROOM-B', 'Room B', 'Phòng máy B')
ON CONFLICT DO NOTHING;

COMMIT;
