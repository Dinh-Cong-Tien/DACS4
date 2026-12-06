-- Migration v1.13 – Hồ sơ chuyên cần theo người + ngoại lệ kiểm soát ứng dụng theo máy.
--   psql -h localhost -U labmaster -d hybrid_labmaster -f db/migrations/v1_13_reports.sql
-- =====================================================================
-- 28. STUDENT_ATTENDANCE_OVERRIDES (Sửa tay chuyên cần theo NGƯỜI trong danh sách lớp – v1.13, docs/03 Mục 18).
-- Khác attendance_overrides (theo máy + tài khoản Windows). Không có dòng = trạng thái tự động (docs/03 Mục 14.5).
-- =====================================================================
CREATE TABLE IF NOT EXISTS student_attendance_overrides (
    session_id INT NOT NULL REFERENCES class_sessions(id) ON DELETE CASCADE,
    student_code VARCHAR(20) NOT NULL,
    status VARCHAR(10) NOT NULL CHECK (status IN ('PRESENT', 'LATE', 'ABSENT', 'EXCUSED')),
    note VARCHAR(200) NULL,
    updated_by INT NULL REFERENCES users(id) ON DELETE SET NULL,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (session_id, student_code)
);

-- 29. APP_POLICY_EXCEPTIONS (Ngoại lệ kiểm soát ứng dụng theo máy – v1.13). extra_processes rỗng = miễn hoàn toàn;
-- có mục = được dùng thêm các ứng dụng đó (BLACKLIST: bỏ khỏi danh sách chặn; WHITELIST: thêm vào danh sách cho phép).
CREATE TABLE IF NOT EXISTS app_policy_exceptions (
    room_id INT NOT NULL REFERENCES computer_rooms(id) ON DELETE CASCADE,
    computer_id INT NOT NULL REFERENCES computers(id) ON DELETE CASCADE,
    extra_processes JSONB NOT NULL DEFAULT '[]',
    note VARCHAR(100) NULL,
    updated_by INT NULL REFERENCES users(id) ON DELETE SET NULL,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (room_id, computer_id)
);

