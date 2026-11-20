-- =====================================================================
-- HYBRID LABMASTER - MIGRATION v1.3 (idempotent, chạy lại nhiều lần vẫn an toàn)
-- Thêm: alert_rules (ngưỡng cảnh báo tài nguyên) + resource_alerts (cảnh báo CPU/RAM/Disk).
-- Áp dụng cho DB đã tạo từ db/init.sql bản cũ:
--   psql -h localhost -U labmaster -d hybrid_labmaster -f db/migrations/v1_3.sql
-- DB tạo mới từ db/init.sql (v1.3) đã có sẵn 2 bảng này.
-- =====================================================================
SET client_encoding = 'UTF8';

-- 9. ALERT_RULES (Ngưỡng cảnh báo – 1 dòng / chỉ số)
CREATE TABLE IF NOT EXISTS alert_rules (
    metric VARCHAR(10) PRIMARY KEY CHECK (metric IN ('CPU','RAM','DISK')),
    threshold_percent NUMERIC(5,2) NOT NULL CHECK (threshold_percent BETWEEN 50 AND 100),
    duration_seconds INT NOT NULL DEFAULT 60 CHECK (duration_seconds BETWEEN 0 AND 3600),
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO alert_rules (metric, threshold_percent, duration_seconds, enabled) VALUES
 ('CPU', 90, 60, TRUE), ('RAM', 90, 60, TRUE), ('DISK', 95, 0, TRUE)
ON CONFLICT (metric) DO NOTHING;

-- 10. RESOURCE_ALERTS (Cảnh báo tài nguyên – mỗi máy tối đa 1 cảnh báo OPEN / chỉ số)
CREATE TABLE IF NOT EXISTS resource_alerts (
    id BIGSERIAL PRIMARY KEY,
    computer_id INT NOT NULL REFERENCES computers(id) ON DELETE CASCADE,
    metric VARCHAR(10) NOT NULL CHECK (metric IN ('CPU','RAM','DISK')),
    threshold_percent NUMERIC(5,2) NOT NULL,
    peak_percent NUMERIC(5,2) NOT NULL,
    status VARCHAR(12) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','RESOLVED')),
    acknowledged_by INT REFERENCES users(id) ON DELETE SET NULL,
    acknowledged_at TIMESTAMP,
    started_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    resolved_at TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_alert_open ON resource_alerts(computer_id, metric) WHERE status = 'OPEN';
CREATE INDEX IF NOT EXISTS idx_alerts_started ON resource_alerts(started_at DESC);
-- GET /alerts?status=OPEN (Admin App gọi mỗi lần đăng nhập): partial index chỉ chứa dòng OPEN, sẵn thứ tự mới nhất trước
CREATE INDEX IF NOT EXISTS idx_alerts_open ON resource_alerts(started_at DESC, id DESC) WHERE status = 'OPEN';
-- GET /alerts?computerId= (trang chi tiết máy) + ON DELETE CASCADE khi xóa máy
CREATE INDEX IF NOT EXISTS idx_alerts_computer ON resource_alerts(computer_id, started_at DESC);

-- Lịch sử lệnh theo máy (GET /commands/history?computerId=) + ON DELETE SET NULL khi xóa máy
CREATE INDEX IF NOT EXISTS idx_audit_target ON audit_logs(target_computer_id, created_at DESC);
