UPDATE users SET username = 'gv01', email = 'gv01@lcms.local', full_name = 'Giảng viên Trần Thị Mai (GV01)', role = 'TEACHER' WHERE id = 2;

INSERT INTO users (username, email, password_hash, full_name, role)
VALUES ('teacher', 'teacher@lcms.local', '$2a$10$b4ONOiOHfWXwbUlSbZCXRePmb6rvcb7KeHP5y1mq/f/v9rst7t4o6', 'Giảng viên Phụ trách (Teacher)', 'TEACHER')
ON CONFLICT (username) DO UPDATE SET role = 'TEACHER', password_hash = EXCLUDED.password_hash;

INSERT INTO user_permissions (user_id, room_id, can_view_screen)
SELECT u.id, 1, TRUE FROM users u WHERE u.username IN ('gv01', 'teacher')
ON CONFLICT DO NOTHING;
