BEGIN;

-- audit_logs là bảng chỉ-ghi-thêm: chặn UPDATE / DELETE / TRUNCATE
CREATE OR REPLACE FUNCTION prevent_audit_modification()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION 'audit_logs là bảng chỉ ghi thêm, không cho phép %', TG_OP
        USING ERRCODE = 'integrity_constraint_violation';
END;
$$;

COMMIT;
