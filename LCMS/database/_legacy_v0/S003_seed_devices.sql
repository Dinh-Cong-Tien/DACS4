BEGIN;

-- Dữ liệu demo (PC01-PC05). Thực tế Agent sẽ tự đăng ký (REGISTER) khi kết nối.
INSERT INTO devices (device_code, hostname, ip_address, os, architecture, room_id)
SELECT v.code, v.host, v.ip::inet, 'Windows 11', 'x64', r.id
  FROM (VALUES
        ('PC01', 'LAB-PC01', '192.168.1.101', 'ROOM-A'),
        ('PC02', 'LAB-PC02', '192.168.1.102', 'ROOM-A'),
        ('PC03', 'LAB-PC03', '192.168.1.103', 'ROOM-A'),
        ('PC04', 'LAB-PC04', '192.168.1.104', 'ROOM-B'),
        ('PC05', 'LAB-PC05', '192.168.1.105', 'ROOM-B')
       ) AS v(code, host, ip, room_code)
  JOIN rooms r ON r.room_code = v.room_code
ON CONFLICT (device_code) DO NOTHING;

COMMIT;
