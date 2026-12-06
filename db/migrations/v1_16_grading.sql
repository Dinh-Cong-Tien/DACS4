-- Migration v1.16 – Bài tập lập trình Java: chấm tự động + phân tích độ giống (docs/03 Mục 20, docs/02).
-- Idempotent – chạy lại nhiều lần không lỗi:
--   psql -h localhost -U labmaster -d hybrid_labmaster -f db/migrations/v1_16_grading.sql

-- workspaces: cấu hình chấm tự động (NULL = không chấm)
ALTER TABLE workspaces ADD COLUMN IF NOT EXISTS grading_config JSONB;

-- 32. WORKSPACE_GRADES – kết quả máy chấm + điểm sửa tay, 1 dòng / (bài tập, máy)
CREATE TABLE IF NOT EXISTS workspace_grades (
  workspace_id INT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  computer_id INT NOT NULL REFERENCES computers(id) ON DELETE CASCADE,
  status VARCHAR(16) NOT NULL CHECK (status IN ('QUEUED','RUNNING','DONE','COMPILE_ERROR','NO_SOURCE','ERROR')),
  score NUMERIC(6,2),              -- điểm máy chấm (thang max_score), null khi chưa xong
  max_score NUMERIC(6,2),
  passed INT,
  total INT,
  compile_output TEXT,             -- ≤ 8 KB
  results JSONB,                   -- [{name, status, points, earned, timeMs, actual(≤2KB), stderr(≤1KB)}]
  main_class VARCHAR(200),
  submission_hash VARCHAR(64),     -- sha256 file zip đã chấm
  graded_at TIMESTAMP,
  override_score NUMERIC(6,2),
  override_note VARCHAR(500),
  override_by INT REFERENCES users(id) ON DELETE SET NULL,
  override_at TIMESTAMP,
  PRIMARY KEY (workspace_id, computer_id)
);

-- 33. WORKSPACE_SIMILARITY – cặp bài giống nhau (chỉ để giảng viên xem xét), luôn computer_a < computer_b
-- 'COMPILE_ERROR' dài 13 ký tự: CSDL đã chạy bản đầu (VARCHAR(12)) được nới cột (idempotent)
ALTER TABLE workspace_grades ALTER COLUMN status TYPE VARCHAR(16);

CREATE TABLE IF NOT EXISTS workspace_similarity (
  workspace_id INT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  computer_a INT NOT NULL REFERENCES computers(id) ON DELETE CASCADE,
  computer_b INT NOT NULL REFERENCES computers(id) ON DELETE CASCADE,
  structural NUMERIC(4,3) NOT NULL,     -- 0..1 độ giống cấu trúc (đã bỏ code mẫu)
  verbatim NUMERIC(4,3) NOT NULL,       -- 0..1 độ giống nguyên văn (giữ tên biến)
  level VARCHAR(8) NOT NULL CHECK (level IN ('NONE','LOW','REVIEW','HIGH')),
  reasons JSONB NOT NULL,               -- [{code, text}]
  review_status VARCHAR(12) NOT NULL DEFAULT 'PENDING' CHECK (review_status IN ('PENDING','NOT_COPIED','SUSPECTED')),
  review_note VARCHAR(500),
  reviewed_by INT REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMP,
  computed_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (workspace_id, computer_a, computer_b)
);
