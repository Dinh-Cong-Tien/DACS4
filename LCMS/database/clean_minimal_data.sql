-- ==============================================================================
-- LCMS: DỮ LIỆU TỐI GIẢN (MINIMAL REAL-TIME TESTING DATA)
-- Xóa toàn bộ dữ liệu giả lập, chỉ giữ lại DUY NHẤT 1 phòng và 1 máy PC-01
-- Mọi thông số (Online, CPU, RAM, Màn hình, Log) sẽ lấy THỰC TẾ khi kết nối.
-- ==============================================================================

-- 1. Xóa toàn bộ dữ liệu phụ thuộc và lịch sử
TRUNCATE TABLE metrics CASCADE;
TRUNCATE TABLE process_snapshots CASCADE;
TRUNCATE TABLE alerts CASCADE;
TRUNCATE TABLE command_results CASCADE;
TRUNCATE TABLE commands CASCADE;
TRUNCATE TABLE command_groups CASCADE;
TRUNCATE TABLE control_sessions CASCADE;
TRUNCATE TABLE view_sessions CASCADE;
TRUNCATE TABLE broadcast_sessions CASCADE;
TRUNCATE TABLE audit_logs CASCADE;
TRUNCATE TABLE auth_sessions CASCADE;
TRUNCATE TABLE password_reset_tokens CASCADE;
TRUNCATE TABLE user_permissions CASCADE;
TRUNCATE TABLE agents CASCADE;
TRUNCATE TABLE devices CASCADE;
TRUNCATE TABLE rooms CASCADE;
TRUNCATE TABLE users CASCADE;

-- 2. Thêm DUY NHẤT 1 phòng máy
INSERT INTO rooms (id, name, description) VALUES
(1, 'Phòng Lab 01 - Mạng máy tính', 'Phòng thực hành kết nối mạng LAN');

-- 3. Thêm tài khoản đại diện:
--    - Admin (Quản trị viên): 'admin' / 'Admin@123'
--    - Giáo viên (Quản lý phòng): 'user' / 'User@123'
--    - Sinh viên (Học sinh): 'sv01' / 'User@123'
INSERT INTO users (id, username, email, password_hash, full_name, role, status) VALUES
(1, 'admin', 'admin@lcms.local', '$2a$10$U82tOYoqxl5nek9SagKMV.8S1PYE1SusbPkfaSTkFNm02Sb6pp0HS', 'Quản trị viên Hệ thống', 'ADMIN', 'ACTIVE'),
(2, 'user', 'user@lcms.local', '$2a$10$b4ONOiOHfWXwbUlSbZCXRePmb6rvcb7KeHP5y1mq/f/v9rst7t4o6', 'Giáo viên Phụ trách Lab 01', 'USER', 'ACTIVE'),
(3, 'sv01', 'sv01@lcms.local', '$2a$10$b4ONOiOHfWXwbUlSbZCXRePmb6rvcb7KeHP5y1mq/f/v9rst7t4o6', 'Sinh viên Nguyễn Văn An (SV01)', 'USER', 'ACTIVE');

-- Phân quyền cho Giáo viên (user) quản lý Phòng Lab 01
INSERT INTO user_permissions (user_id, room_id, can_view_screen) VALUES
(2, 1, TRUE);

-- 4. Thêm DUY NHẤT 1 máy con (PC-01), ban đầu ở trạng thái OFFLINE
INSERT INTO devices (id, device_code, hostname, ip_address, room_id, status, locked, enabled) VALUES
(1, 'PC-01', 'PC-01', '127.0.0.1', 1, 'OFFLINE', FALSE, TRUE);

-- 5. Đăng ký Agent cho máy PC-01 (secret: lcms-secret-PC-01)
INSERT INTO agents (id, device_id, agent_id, credential_hash, status) VALUES
(1, 1, 'agent-PC-01', 'da13f8f508a08644e17b3f839ce3819efa4594c271ece91f88ae0810f1ecd4a7', 'OFFLINE');

-- Cập nhật sequence id
SELECT setval('rooms_id_seq', 2);
SELECT setval('users_id_seq', 4);
SELECT setval('devices_id_seq', 2);
SELECT setval('agents_id_seq', 2);
