-- =====================================================================
-- HYBRID LABMASTER - MIGRATION v1.7 (idempotent, chạy lại nhiều lần vẫn an toàn)
-- Thêm: system_settings (bộ từ hiển thị "Môi trường sử dụng": Chung / Giáo dục / Doanh nghiệp / Tùy chỉnh).
-- Áp dụng cho DB đã chạy tới v1_6.sql:
--   psql -h localhost -U labmaster -d hybrid_labmaster -f db/migrations/v1_7.sql
-- Server validate schema khi khởi động → PHẢI chạy trước khi chạy Server v1.7. Chỉ THÊM bảng.
-- =====================================================================
SET client_encoding = 'UTF8';

-- 17. SYSTEM_SETTINGS (Cấu hình hệ thống – v1.7), key/value JSON. Hiện dùng key 'terminology' = bộ từ hiển thị
-- (người quản lý / người dùng / phiên làm việc / bài kiểm tra / mã người dùng) để hệ thống dùng chung cho trường học,
-- doanh nghiệp… mà không cố định "giảng viên / sinh viên". Thiếu dòng → bộ "Chung".
CREATE TABLE IF NOT EXISTS system_settings (
    setting_key VARCHAR(50) PRIMARY KEY,
    value JSONB NOT NULL,
    updated_by INT REFERENCES users(id) ON DELETE SET NULL,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
