BEGIN;

-- CHỈ DÙNG KHI PHÁT TRIỂN. Đổi mật khẩu trước khi triển khai thật.
INSERT INTO users (username, email, password_hash, full_name, role) VALUES
    ('admin',  'admin@lcms.local',  crypt('Admin@123', gen_salt('bf', 10)), 'System Administrator', 'ADMIN'),
    ('user01', 'user01@lcms.local', crypt('User@123',  gen_salt('bf', 10)), 'Demo User',            'USER')
ON CONFLICT DO NOTHING;

COMMIT;
