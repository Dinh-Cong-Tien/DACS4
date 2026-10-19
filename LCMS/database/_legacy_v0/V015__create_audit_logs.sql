BEGIN;

CREATE TABLE audit_logs (
    id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id      BIGINT,
    action       VARCHAR(60)  NOT NULL,
    target_type  VARCHAR(30),
    target_id    VARCHAR(100),
    status       audit_status NOT NULL,
    ip_address   INET,
    details      JSONB        NOT NULL DEFAULT '{}'::jsonb,
    created_at   TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT fk_audit_logs_user FOREIGN KEY (user_id)
        REFERENCES users (id) ON DELETE RESTRICT,
    CONSTRAINT ck_audit_logs_action  CHECK (action ~ '^[A-Z0-9_]+$'),
    CONSTRAINT ck_audit_logs_target  CHECK ((target_type IS NULL) = (target_id IS NULL)),
    CONSTRAINT ck_audit_logs_details CHECK (jsonb_typeof(details) = 'object')
);

CREATE TRIGGER trg_audit_logs_no_update_delete
    BEFORE UPDATE OR DELETE ON audit_logs
    FOR EACH ROW EXECUTE FUNCTION prevent_audit_modification();

CREATE TRIGGER trg_audit_logs_no_truncate
    BEFORE TRUNCATE ON audit_logs
    FOR EACH STATEMENT EXECUTE FUNCTION prevent_audit_modification();

COMMENT ON TABLE  audit_logs         IS 'Nhật ký thao tác, chỉ ghi thêm. user_id NULL = hệ thống hoặc đăng nhập sai username.';
COMMENT ON COLUMN audit_logs.action  IS 'Ví dụ: LOGIN, LOCK_ALL, UNLOCK, VIEW_SCREEN, BROADCAST_START.';

COMMIT;
