-- Thêm các phòng thực hành thực tế
INSERT INTO rooms (name, description) VALUES
  ('Phòng Lab 01 - Mạng máy tính & Hệ thống', 'Tầng 2, Tòa nhà A - 30 máy trạm chuyên dụng'),
  ('Phòng Lab 02 - Lập trình Web & Phần mềm', 'Tầng 3, Tòa nhà A - 35 máy cấu hình cao'),
  ('Phòng Lab 03 - Trí tuệ nhân tạo & Đồ họa', 'Tầng 4, Tòa nhà B - 25 máy trạm GPU')
ON CONFLICT (name) DO UPDATE SET description = EXCLUDED.description;

-- Thêm các thiết bị máy trạm vào Phòng Lab 01
INSERT INTO devices (device_code, hostname, room_id, ip_address, status)
SELECT 'PC-02', 'WS-LAB01-PC02', r.id, '192.168.1.102', 'OFFLINE'
FROM rooms r WHERE r.name LIKE 'Phòng Lab 01%'
ON CONFLICT (device_code) DO NOTHING;

INSERT INTO devices (device_code, hostname, room_id, ip_address, status)
SELECT 'PC-03', 'WS-LAB01-PC03', r.id, '192.168.1.103', 'OFFLINE'
FROM rooms r WHERE r.name LIKE 'Phòng Lab 01%'
ON CONFLICT (device_code) DO NOTHING;

INSERT INTO devices (device_code, hostname, room_id, ip_address, status)
SELECT 'PC-04', 'WS-LAB01-PC04', r.id, '192.168.1.104', 'OFFLINE'
FROM rooms r WHERE r.name LIKE 'Phòng Lab 01%'
ON CONFLICT (device_code) DO NOTHING;

INSERT INTO devices (device_code, hostname, room_id, ip_address, status)
SELECT 'PC-05', 'WS-LAB01-PC05', r.id, '192.168.1.105', 'OFFLINE'
FROM rooms r WHERE r.name LIKE 'Phòng Lab 01%'
ON CONFLICT (device_code) DO NOTHING;

-- Thêm thiết bị vào Phòng Lab 02
INSERT INTO devices (device_code, hostname, room_id, ip_address, status)
SELECT 'PC-LAB2-01', 'WS-LAB02-PC01', r.id, '192.168.2.101', 'OFFLINE'
FROM rooms r WHERE r.name LIKE 'Phòng Lab 02%'
ON CONFLICT (device_code) DO NOTHING;

INSERT INTO devices (device_code, hostname, room_id, ip_address, status)
SELECT 'PC-LAB2-02', 'WS-LAB02-PC02', r.id, '192.168.2.102', 'OFFLINE'
FROM rooms r WHERE r.name LIKE 'Phòng Lab 02%'
ON CONFLICT (device_code) DO NOTHING;

-- Phân quyền cho Giảng viên (gv01 và teacher) được quản lý cả Phòng Lab 01 và Phòng Lab 02
INSERT INTO user_permissions (user_id, room_id, can_view_screen)
SELECT u.id, r.id, TRUE
FROM users u, rooms r
WHERE u.username IN ('gv01', 'teacher')
ON CONFLICT DO NOTHING;
