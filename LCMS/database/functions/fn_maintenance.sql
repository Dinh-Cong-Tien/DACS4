-- LCMS - hàm bảo trì (TÙY CHỌN). Chạy bằng psql / pgAdmin 4
-- (không nằm trong script khởi tạo tự động của backend vì dùng $$).
CREATE OR REPLACE FUNCTION fn_cleanup_old_data(retention_hours INT DEFAULT 24)
RETURNS INT AS $$
DECLARE removed INT;
BEGIN
    DELETE FROM metrics WHERE timestamp < now() - make_interval(hours => retention_hours);
    GET DIAGNOSTICS removed = ROW_COUNT;
    DELETE FROM notifications WHERE is_read AND created_at < now() - interval '30 days';
    DELETE FROM auth_sessions WHERE expires_at < now() - interval '7 days';
    RETURN removed;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION fn_device_status_summary()
RETURNS TABLE(total BIGINT, online BIGINT, offline BIGINT, locked BIGINT) AS $$
    SELECT COUNT(*), COUNT(*) FILTER (WHERE status = 'ONLINE'),
           COUNT(*) FILTER (WHERE status <> 'ONLINE'), COUNT(*) FILTER (WHERE locked)
    FROM devices WHERE enabled;
$$ LANGUAGE sql;
