-- Migration v1.15 – Chống gian lận: điểm rủi ro + ảnh bằng chứng + xem xét (docs/03 Mục 19, docs/02).
-- Idempotent – chạy lại nhiều lần không lỗi:
--   psql -h localhost -U labmaster -d hybrid_labmaster -f db/migrations/v1_15_integrity.sql

-- exam_violations: event_id (nối ảnh bằng chứng), severity (INFO = không tính điểm), trạng thái xem xét
ALTER TABLE exam_violations
  ADD COLUMN IF NOT EXISTS event_id VARCHAR(40),
  ADD COLUMN IF NOT EXISTS severity VARCHAR(8) NOT NULL DEFAULT 'WARN' CHECK (severity IN ('WARN','INFO')),
  ADD COLUMN IF NOT EXISTS review_status VARCHAR(12) NOT NULL DEFAULT 'PENDING' CHECK (review_status IN ('PENDING','CONFIRMED','DISMISSED')),
  ADD COLUMN IF NOT EXISTS reviewed_by INT REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMP;
CREATE INDEX IF NOT EXISTS idx_violations_event ON exam_violations(exam_id, computer_id, event_id);

-- 30. EXAM_EVIDENCE – file JPEG: labmaster.evidence.dir/<examId>/<id>.jpg
CREATE TABLE IF NOT EXISTS exam_evidence (
  id BIGSERIAL PRIMARY KEY,
  exam_id INT NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  computer_id INT NOT NULL REFERENCES computers(id) ON DELETE CASCADE,
  violation_id BIGINT REFERENCES exam_violations(id) ON DELETE SET NULL,
  event_id VARCHAR(40),
  kind VARCHAR(10) NOT NULL CHECK (kind IN ('VIOLATION','MANUAL')),
  violation_type VARCHAR(50),
  file_name VARCHAR(120) NOT NULL,          -- <examId>/<id>.jpg trong labmaster.evidence.dir
  size_bytes INT NOT NULL,
  foreground_process VARCHAR(120),
  foreground_title VARCHAR(200),
  screens INT,
  requested_by INT REFERENCES users(id) ON DELETE SET NULL,   -- MANUAL
  captured_at TIMESTAMP,
  received_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_evidence_exam ON exam_evidence(exam_id, computer_id);

-- 31. EXAM_INTEGRITY_REVIEWS – kết luận của giảng viên, 1 dòng / (ca thi, máy)
CREATE TABLE IF NOT EXISTS exam_integrity_reviews (
  exam_id INT NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  computer_id INT NOT NULL REFERENCES computers(id) ON DELETE CASCADE,
  verdict VARCHAR(10) NOT NULL CHECK (verdict IN ('CLEAN','WARNING','CHEATING')),
  void_score BOOLEAN NOT NULL DEFAULT FALSE,           -- chỉ TRUE khi CHEATING
  note VARCHAR(500),
  reviewed_by INT REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (exam_id, computer_id)
);

-- Dữ liệu cũ: lần quét lúc phát đề ("Khi phát đề đã tắt N chương trình…") chỉ là ghi nhận → INFO (không tính điểm).
UPDATE exam_violations SET severity = 'INFO'
 WHERE violation_type = 'TOOL_BLOCKED' AND details LIKE 'Khi phát đề%' AND severity <> 'INFO';
