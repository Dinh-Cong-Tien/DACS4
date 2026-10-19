-- LCMS seed: phòng, thiết bị demo, rule cảnh báo, cấu hình hệ thống.
-- Tài khoản ADMIN/USER demo được backend (DataSeeder) tạo khi khởi động vì cần BCrypt.
-- Agent demo: device_code PC-01..PC-05, secret = lcms-secret-<device_code>

INSERT INTO rooms (name, description) VALUES
 ('Room A', 'Phòng máy A - tầng 1'),
 ('Room B', 'Phòng máy B - tầng 2')
ON CONFLICT (name) DO NOTHING;

INSERT INTO devices (device_code, hostname, room_id)
SELECT 'PC-01', 'PC-01', r.id FROM rooms r WHERE r.name = 'Room A'
ON CONFLICT (device_code) DO NOTHING;
INSERT INTO agents (device_id, agent_id, credential_hash)
SELECT d.id, 'agent-PC-01', 'da13f8f508a08644e17b3f839ce3819efa4594c271ece91f88ae0810f1ecd4a7' FROM devices d WHERE d.device_code = 'PC-01'
ON CONFLICT (agent_id) DO NOTHING;

INSERT INTO devices (device_code, hostname, room_id)
SELECT 'PC-02', 'PC-02', r.id FROM rooms r WHERE r.name = 'Room A'
ON CONFLICT (device_code) DO NOTHING;
INSERT INTO agents (device_id, agent_id, credential_hash)
SELECT d.id, 'agent-PC-02', '390fe3fe61c599d703db2f06398b36b9590199e249182549736dc2a939d23173' FROM devices d WHERE d.device_code = 'PC-02'
ON CONFLICT (agent_id) DO NOTHING;

INSERT INTO devices (device_code, hostname, room_id)
SELECT 'PC-03', 'PC-03', r.id FROM rooms r WHERE r.name = 'Room A'
ON CONFLICT (device_code) DO NOTHING;
INSERT INTO agents (device_id, agent_id, credential_hash)
SELECT d.id, 'agent-PC-03', 'e4a055ee0efd39e151ccccca287620fe2cb0fe25abefb6b8081dbc03784a5f74' FROM devices d WHERE d.device_code = 'PC-03'
ON CONFLICT (agent_id) DO NOTHING;

INSERT INTO devices (device_code, hostname, room_id)
SELECT 'PC-04', 'PC-04', r.id FROM rooms r WHERE r.name = 'Room B'
ON CONFLICT (device_code) DO NOTHING;
INSERT INTO agents (device_id, agent_id, credential_hash)
SELECT d.id, 'agent-PC-04', '96600e3a2d1eed0faf98927335e2d4aceb64ad040904b4e261a681a83775397a' FROM devices d WHERE d.device_code = 'PC-04'
ON CONFLICT (agent_id) DO NOTHING;

INSERT INTO devices (device_code, hostname, room_id)
SELECT 'PC-05', 'PC-05', r.id FROM rooms r WHERE r.name = 'Room B'
ON CONFLICT (device_code) DO NOTHING;
INSERT INTO agents (device_id, agent_id, credential_hash)
SELECT d.id, 'agent-PC-05', '65a4110b63b0da3fce592aed822f5b2790d15e2582ae77da4a2179a7a6f4b57f' FROM devices d WHERE d.device_code = 'PC-05'
ON CONFLICT (agent_id) DO NOTHING;

INSERT INTO alert_rules (name, metric, operator, threshold, severity) VALUES
 ('CPU vượt 90%',   'CPU',  '>', 90, 'HIGH'),
 ('RAM vượt 90%',   'RAM',  '>', 90, 'HIGH'),
 ('Disk vượt 95%',  'DISK', '>', 95, 'CRITICAL'),
 ('Agent offline',  'AGENT_OFFLINE', '>', 0, 'MEDIUM')
ON CONFLICT (name) DO NOTHING;

INSERT INTO system_settings (setting_key, setting_value, description) VALUES
 ('heartbeat.interval.seconds',   '5',   'Chu kỳ Agent gửi heartbeat'),
 ('heartbeat.timeout.seconds',    '15',  'Quá thời gian này không có heartbeat => OFFLINE'),
 ('metric.interval.seconds',      '5',   'Chu kỳ Agent gửi metric'),
 ('process.interval.seconds',     '15',  'Chu kỳ Agent gửi danh sách process'),
 ('command.timeout.seconds',      '15',  'Command quá thời gian này chưa có kết quả => TIMEOUT'),
 ('screen.grid.fps',              '1',   'FPS khi xem dạng lưới (Grid View)'),
 ('screen.grid.width',            '320', 'Độ rộng ảnh Grid View'),
 ('screen.focus.fps',             '8',   'FPS khi xem Focus View'),
 ('screen.focus.width',           '1280','Độ rộng ảnh Focus View'),
 ('lockdown.failsafe.seconds',    '60',  'Agent tự mở khóa nếu mất kết nối Server quá thời gian này'),
 ('lockdown.max.minutes',         '240', 'Thời gian khóa tối đa trước khi Agent tự mở khóa'),
 ('metrics.retention.hours',      '24',  'Số giờ lưu metric')
ON CONFLICT (setting_key) DO NOTHING;
