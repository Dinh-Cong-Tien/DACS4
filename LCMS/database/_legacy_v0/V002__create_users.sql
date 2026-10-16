BEGIN;

CREATE TABLE users (
    id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    username       VARCHAR(50)  NOT NULL,
    email          VARCHAR(255) NOT NULL,
    password_hash  VARCHAR(255) NOT NULL,
    full_name      VARCHAR(100) NOT NULL,
    role           user_role    NOT NULL DEFAULT 'USER',
    status         user_status  NOT NULL DEFAULT 'ACTIVE',
    created_at     TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at     TIMESTAMPTZ  NOT NULL DEFAULT now(),
    last_login     TIMESTAMPTZ,
    CONSTRAINT ck_users_username_format CHECK (username ~ '^[A-Za-z0-9._-]{3,50}$'),
    CONSTRAINT ck_users_email_format    CHECK (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$')
);

-- Không phân biệt hoa/thường khi kiểm tra trùng
CREATE UNIQUE INDEX uq_users_username_lower ON users (lower(username));
CREATE UNIQUE INDEX uq_users_email_lower    ON users (lower(email));

CREATE TRIGGER trg_users_set_updated_at
    BEFORE UPDATE ON users
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

COMMENT ON TABLE  users               IS 'Tài khoản đăng nhập Dashboard (ADMIN / USER). Không xóa cứng, dùng status = DISABLED.';
COMMENT ON COLUMN users.password_hash IS 'BCrypt hash, tuyệt đối không lưu mật khẩu gốc.';

COMMIT;
