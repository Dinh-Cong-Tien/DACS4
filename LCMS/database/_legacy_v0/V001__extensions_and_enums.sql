BEGIN;

-- Dùng cho crypt()/gen_salt() ở phần seed. Nếu báo thiếu quyền, chạy 1 lần bằng tài khoản postgres:
--   \c lcms_db   rồi   CREATE EXTENSION pgcrypto;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TYPE user_role       AS ENUM ('ADMIN', 'USER');
CREATE TYPE user_status     AS ENUM ('ACTIVE', 'DISABLED');

CREATE TYPE device_status   AS ENUM ('ONLINE', 'OFFLINE', 'LOCKED', 'WARNING');
CREATE TYPE agent_status    AS ENUM ('OFFLINE', 'CONNECTING', 'AUTHENTICATING',
                                     'REGISTERING', 'ONLINE', 'TIMEOUT', 'ERROR');

CREATE TYPE alert_severity  AS ENUM ('INFO', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL');
CREATE TYPE alert_status    AS ENUM ('OPEN', 'ACKNOWLEDGED', 'RESOLVED');
CREATE TYPE rule_metric     AS ENUM ('CPU_USAGE', 'MEMORY_USAGE', 'DISK_USAGE', 'AGENT_OFFLINE');
CREATE TYPE rule_operator   AS ENUM ('GT', 'GTE', 'LT', 'LTE', 'EQ');

CREATE TYPE command_type    AS ENUM ('LOCK', 'UNLOCK', 'LOCK_ALL', 'UNLOCK_ALL',
                                     'VIEW_SCREEN', 'STOP_VIEW', 'CONTROL_REQUEST',
                                     'BROADCAST_START', 'BROADCAST_STOP');
CREATE TYPE command_status  AS ENUM ('CREATED', 'AUTHORIZED', 'SENT', 'RECEIVED',
                                     'EXECUTING', 'SUCCESS', 'FAILED', 'TIMEOUT');
CREATE TYPE target_scope    AS ENUM ('DEVICE', 'ROOM', 'ALL', 'SELECTED');

CREATE TYPE session_status  AS ENUM ('ACTIVE', 'ENDED', 'FAILED', 'TERMINATED');
CREATE TYPE audit_status    AS ENUM ('SUCCESS', 'FAILED', 'DENIED');

COMMIT;
