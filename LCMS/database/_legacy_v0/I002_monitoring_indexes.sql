BEGIN;

-- Truy vấn chính: lịch sử / giá trị mới nhất của 1 máy
CREATE INDEX idx_metrics_device_recorded ON metrics (device_id, recorded_at DESC);
-- Phục vụ xóa dữ liệu cũ theo thời gian (bảng chỉ thêm theo thời gian nên dùng BRIN gọn nhẹ)
CREATE INDEX idx_metrics_recorded_brin   ON metrics USING BRIN (recorded_at);

CREATE INDEX idx_process_snapshots_device_captured ON process_snapshots (device_id, captured_at DESC);
CREATE INDEX idx_process_snapshots_captured_brin   ON process_snapshots USING BRIN (captured_at);

COMMIT;
