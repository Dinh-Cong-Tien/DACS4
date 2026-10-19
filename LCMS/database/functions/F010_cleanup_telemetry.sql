BEGIN;

-- Dọn metrics cũ. Gọi: SELECT cleanup_old_metrics(7);
CREATE OR REPLACE FUNCTION cleanup_old_metrics(p_retention_days INTEGER DEFAULT 7)
RETURNS BIGINT
LANGUAGE plpgsql
AS $$
DECLARE
    v_deleted BIGINT;
BEGIN
    IF p_retention_days < 1 THEN
        RAISE EXCEPTION 'p_retention_days phải >= 1 (nhận được %)', p_retention_days;
    END IF;

    DELETE FROM metrics
     WHERE recorded_at < now() - make_interval(days => p_retention_days);
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
    RETURN v_deleted;
END;
$$;

-- Dọn process_snapshots cũ. Gọi: SELECT cleanup_old_process_snapshots(1);
CREATE OR REPLACE FUNCTION cleanup_old_process_snapshots(p_retention_days INTEGER DEFAULT 1)
RETURNS BIGINT
LANGUAGE plpgsql
AS $$
DECLARE
    v_deleted BIGINT;
BEGIN
    IF p_retention_days < 1 THEN
        RAISE EXCEPTION 'p_retention_days phải >= 1 (nhận được %)', p_retention_days;
    END IF;

    DELETE FROM process_snapshots
     WHERE captured_at < now() - make_interval(days => p_retention_days);
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
    RETURN v_deleted;
END;
$$;

COMMIT;
