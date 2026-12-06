-- Migration v1.10 – Bài tập thực hành (Phát & thu bài). Chạy trên CSDL đang có:
--   psql -h localhost -U labmaster -d hybrid_labmaster -f db/migrations/v1_10_workspaces.sql
-- (Cài mới bằng db/init.sql thì không cần.)
-- =====================================================================
-- 22. WORKSPACES (Bài tập thực hành – v1.10, docs/03 Mục 15). File đề / bài nộp lưu trên ĐĨA của Server
-- (labmaster.workspace.dir, mặc định ./data/workspaces/<id>/), bảng chỉ giữ thông tin.
-- status: DRAFT (chưa phát) → RUNNING (đã phát, đang làm) → COLLECTING (giảng viên đã bấm Thu bài) → CLOSED.
-- Hết giờ KHÔNG tự thu – chỉ giảng viên bấm. Mỗi phòng tối đa 1 bài RUNNING/COLLECTING.
-- =====================================================================
CREATE TABLE IF NOT EXISTS workspaces (
    id SERIAL PRIMARY KEY,
    room_id INT NOT NULL REFERENCES computer_rooms(id) ON DELETE CASCADE,
    title VARCHAR(100) NOT NULL,
    folder_name VARCHAR(60) NOT NULL,
    duration_minutes INT NOT NULL CHECK (duration_minutes BETWEEN 1 AND 600),
    status VARCHAR(12) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'RUNNING', 'COLLECTING', 'CLOSED')),
    file_name VARCHAR(255) NOT NULL,
    file_size BIGINT NOT NULL,
    file_count INT NOT NULL,
    file_sha256 CHAR(64) NOT NULL,
    created_by INT NULL REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    started_at TIMESTAMP NULL,
    deadline_at TIMESTAMP NULL,
    collect_requested_at TIMESTAMP NULL,
    closed_at TIMESTAMP NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_workspace_active_room ON workspaces(room_id) WHERE status IN ('RUNNING', 'COLLECTING');

-- 23. WORKSPACE_SUBMISSIONS (v1.10). 1 dòng / (bài tập, máy): tạo khi phát đề tới máy; cập nhật khi máy tải đề,
-- báo trạng thái, nộp bài. late_seconds = submitted_at − deadline_at (âm = nộp trước hạn).
CREATE TABLE IF NOT EXISTS workspace_submissions (
    id SERIAL PRIMARY KEY,
    workspace_id INT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    computer_id INT NOT NULL REFERENCES computers(id) ON DELETE CASCADE,
    state VARCHAR(16) NOT NULL DEFAULT 'SENT'
        CHECK (state IN ('SENT', 'READY', 'DOWNLOAD_FAILED', 'SUBMITTED', 'SUBMIT_FAILED')),
    detail VARCHAR(200) NULL,
    student_code VARCHAR(20) NULL,
    student_name VARCHAR(100) NULL,
    downloaded_at TIMESTAMP NULL,
    submitted_at TIMESTAMP NULL,
    late_seconds INT NULL,
    file_size BIGINT NULL,
    file_count INT NULL,
    file_sha256 CHAR(64) NULL,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_workspace_submission UNIQUE (workspace_id, computer_id)
);

