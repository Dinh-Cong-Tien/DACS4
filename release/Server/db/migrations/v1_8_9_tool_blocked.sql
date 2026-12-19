-- v1.8.9 thi nghiêm ngặt: loại vi phạm mới TOOL_BLOCKED (Agent tắt / không tắt được công cụ trong giờ thi).
-- Chạy 1 lần trên CSDL đã có (bản mới tạo từ db/init.sql đã có sẵn).
ALTER TABLE exam_violations DROP CONSTRAINT IF EXISTS exam_violations_violation_type_check;
ALTER TABLE exam_violations ADD CONSTRAINT exam_violations_violation_type_check
    CHECK (violation_type IN ('VM_DETECTED', 'MULTI_MONITOR', 'FOCUS_LOST', 'AGENT_DISCONNECTED', 'TOOL_BLOCKED'));
