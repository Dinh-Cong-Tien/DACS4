-- ==============================================================================
-- LCMS: DỮ LIỆU TỐI GIẢN (MINIMAL 1 ROOM & 1 DEVICE FOR REAL-TIME LAN TESTING)
-- ==============================================================================

INSERT INTO rooms (id, name, description) VALUES
(1, 'Phòng Lab 01 - Mạng máy tính', 'Phòng thực hành kết nối mạng LAN')
ON CONFLICT (id) DO NOTHING;

INSERT INTO users (id, username, email, password_hash, full_name, role, status) VALUES
(1, 'admin', 'admin@lcms.local', '$2a$10$U82tOYoqxl5nek9SagKMV.8S1PYE1SusbPkfaSTkFNm02Sb6pp0HS', 'Quản trị viên Hệ thống', 'ADMIN', 'ACTIVE'),
(2, 'user', 'user@lcms.local', '$2a$10$b4ONOiOHfWXwbUlSbZCXRePmb6rvcb7KeHP5y1mq/f/v9rst7t4o6', 'Giáo viên Phụ trách Lab 01', 'USER', 'ACTIVE'),
(3, 'sv01', 'sv01@lcms.local', '$2a$10$b4ONOiOHfWXwbUlSbZCXRePmb6rvcb7KeHP5y1mq/f/v9rst7t4o6', 'Sinh viên Nguyễn Văn An (SV01)', 'USER', 'ACTIVE')
ON CONFLICT (username) DO NOTHING;

INSERT INTO user_permissions (user_id, room_id, can_view_screen) VALUES
(2, 1, TRUE)
ON CONFLICT DO NOTHING;

INSERT INTO devices (id, device_code, hostname, ip_address, room_id, status, locked, enabled) VALUES
(1, 'PC-01', 'PC-01', '127.0.0.1', 1, 'OFFLINE', FALSE, TRUE)
ON CONFLICT (device_code) DO NOTHING;

INSERT INTO agents (id, device_id, agent_id, credential_hash, status) VALUES
(1, 1, 'agent-PC-01', 'da13f8f508a08644e17b3f839ce3819efa4594c271ece91f88ae0810f1ecd4a7', 'OFFLINE')
ON CONFLICT (agent_id) DO NOTHING;
