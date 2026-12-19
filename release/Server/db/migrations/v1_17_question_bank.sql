-- Migration v1.17 – Ngân hàng câu hỏi + ma trận đề + mã đề theo chỗ ngồi (docs/03 Mục 21, docs/02, ADR-020).
-- Idempotent – chạy lại nhiều lần không lỗi:
--   psql -h localhost -U labmaster -d hybrid_labmaster -f db/migrations/v1_17_question_bank.sql
-- Không đổi bảng exams: các trường mới (sections, variants, source, bankId/topic/difficulty) nằm trong exam_data JSONB.

-- 34. QUESTION_BANK – kho câu hỏi riêng từng giảng viên (shared = dùng chung). content = 1 câu v1.9 không có "id".
CREATE TABLE IF NOT EXISTS question_bank (
  id SERIAL PRIMARY KEY,
  owner_id INT REFERENCES users(id) ON DELETE SET NULL,     -- null = tài khoản đã xóa → chỉ còn đọc
  topic VARCHAR(100) NOT NULL,
  difficulty VARCHAR(6) NOT NULL CHECK (difficulty IN ('EASY','MEDIUM','HARD')),
  type VARCHAR(10) NOT NULL CHECK (type IN ('SINGLE','MULTIPLE','TRUE_FALSE','SHORT')),
  content JSONB NOT NULL,
  content_hash VARCHAR(64) NOT NULL,                        -- sha256 hex (64 ký tự)
  shared BOOLEAN NOT NULL DEFAULT FALSE,
  times_used INT NOT NULL DEFAULT 0,                        -- số ca thi ĐÃ KẾT THÚC có câu này
  attempts INT NOT NULL DEFAULT 0,                          -- số lượt thí sinh nhận câu này
  correct_count INT NOT NULL DEFAULT 0,                     -- số lượt làm đúng hoàn toàn
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS ix_qbank_owner_topic ON question_bank(owner_id, topic);
CREATE INDEX IF NOT EXISTS ix_qbank_shared ON question_bank(shared) WHERE shared;
CREATE UNIQUE INDEX IF NOT EXISTS uq_qbank_owner_hash ON question_bank(owner_id, content_hash);

-- 35. EXAM_VARIANT_ASSIGNMENTS – mã đề (101..) của từng máy, chỉ ở chế độ MÃ ĐỀ; gán rồi không đổi.
CREATE TABLE IF NOT EXISTS exam_variant_assignments (
  exam_id INT NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  computer_id INT NOT NULL REFERENCES computers(id) ON DELETE CASCADE,
  variant_code SMALLINT NOT NULL CHECK (variant_code BETWEEN 101 AND 199),
  seat_row SMALLINT,
  seat_col SMALLINT,                                        -- chỗ ngồi lúc gán (null = máy chưa xếp chỗ)
  assigned_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (exam_id, computer_id)
);
