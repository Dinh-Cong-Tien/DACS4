# SPECIFICATION: DATABASE SCHEMA (POSTGRESQL 15+)

> **Cơ sở dữ liệu:** PostgreSQL 15+ — **Tên Database:** `hybrid_labmaster`
> **Chiến lược:** Chuẩn hóa 3NF kết hợp trường `JSONB` cho đề thi và thông số phần cứng (ADR-005).
> **File SQL thực thi duy nhất:** [`db/init.sql`](../db/init.sql). Tài liệu này mô tả lại schema; **khi sửa schema phải sửa cả hai nơi**.

---

## 1. CÁCH KHỞI TẠO

| Cách | Lệnh |
| :--- | :--- |
| Docker (khuyến nghị) | `copy .env.example .env` → `docker compose up -d postgres` (tự chạy `db/init.sql` khi volume trống) |
| Khởi tạo lại từ đầu | `docker compose down -v` → `docker compose up -d postgres` |
| PostgreSQL cài trực tiếp | `createdb hybrid_labmaster` → `psql -d hybrid_labmaster -f db/init.sql` |
| Nâng cấp DB cũ lên v1.6 | Sau `v1_5.sql`: `psql -h localhost -U labmaster -d hybrid_labmaster -f db/migrations/v1_6.sql` (idempotent; chỉ THÊM: cột `computer_rooms.layout_rows/layout_cols`, `computers.seat_row/seat_col/windows_user` + `ck_computers_seat` + `uq_computers_seat`, 5 bảng `schedules`, `class_sessions`, `attendance_records`, `app_policies`, `app_block_events` + index). Server v1.6 `validate` schema → **phải chạy trước**; Server bản cũ đang chạy vẫn hoạt động sau migration |
| Nâng cấp DB cũ lên v1.5 | Chạy `v1_3.sql` (nếu chưa) rồi `psql -h localhost -U labmaster -d hybrid_labmaster -f db/migrations/v1_5.sql` (idempotent; thêm `room_assignments` + index, và **lần đầu** – khi bảng còn rỗng – gán mọi `ROLE_TEACHER` hiện có cho mọi phòng hiện có để giữ hành vi cũ; admin thu hẹp sau). Server v1.5 `validate` schema → **phải chạy trước** |
| Nâng cấp DB cũ lên v1.3 | `psql -h localhost -U labmaster -d hybrid_labmaster -f db/migrations/v1_3.sql` (idempotent – chạy lại vẫn an toàn; thêm `alert_rules`, `resource_alerts` + index của chúng và `idx_audit_target`). Server `validate` schema khi khởi động nên **phải chạy trước** khi chạy Server v1.3 |

**Spring Boot không tạo bảng:** `spring.jpa.hibernate.ddl-auto=validate`, `spring.sql.init.mode=never`. Nếu Entity lệch schema, ứng dụng sẽ báo lỗi ngay lúc khởi động (phát hiện sớm).

**Tài khoản mẫu:** `admin` / `Password@123` (ROLE_ADMIN), `teacher` / `Password@123` (ROLE_TEACHER, v1.5: được phân công phòng mẫu id = 1). Hash BCrypt trong `db/init.sql` đã được kiểm chứng.

---

## 2. TỔNG QUAN 16 BẢNG

| Bảng | Mục đích | Ràng buộc quan trọng |
| :--- | :--- | :--- |
| `users` | Tài khoản Giáo viên / Quản trị | `username` UNIQUE; `role` ∈ `ROLE_ADMIN`, `ROLE_TEACHER` |
| `computer_rooms` | Phòng máy | `room_name` UNIQUE; phòng id=1 tạo sẵn; v1.6: `layout_rows`, `layout_cols` SMALLINT NOT NULL (mặc định 5 × 8, CHECK 1–20) = kích thước sơ đồ chỗ ngồi |
| `computers` | Máy trạm (tự đăng ký khi Handshake) | `mac_address` UNIQUE; `status` ∈ `ONLINE`, `OFFLINE`, `LOCKED`, `IN_EXAM` (trạng thái **hiện tại**); `lock_requested` + `lock_message` = **ý định khóa** của giáo viên, lưu bền qua lần khởi động lại Server; v1.6: `seat_row`, `seat_col` SMALLINT NULL (chỗ ngồi 0-based; CHECK `ck_computers_seat` cả hai cùng NULL hoặc cùng có; partial unique index `uq_computers_seat(room_id, seat_row, seat_col) WHERE seat_row IS NOT NULL`; đổi phòng → NULL), `windows_user` VARCHAR(100) NULL (tài khoản Windows của lần handshake gần nhất) |
| `system_metrics` | Lịch sử CPU/RAM/Disk | Lấy mẫu **30s/máy**, giữ **7 ngày** |
| `exams` | Ca thi (đề thi JSONB có đáp án) | `status`: `DRAFT` → `ACTIVE` → `ENDING` (đã gửi `END_EXAM`, chờ 10s nhận bài tự nộp) → `FINISHED`; **tối đa 1 ca `ACTIVE`/`ENDING` / phòng** (partial unique index) |
| `exam_submissions` | Bài nộp | UNIQUE(`exam_id`, `computer_id`) → mỗi máy nộp 1 lần / ca |
| `exam_violations` | Vi phạm phòng thi | `violation_type` ∈ `VM_DETECTED`, `MULTI_MONITOR`, `FOCUS_LOST`, `AGENT_DISCONNECTED` (+ `TOOL_BLOCKED` v1.8.9, `USB_DEVICE` v1.12); v1.15: `event_id` VARCHAR(40), `severity` ∈ `WARN`/`INFO` (mặc định `WARN`), `review_status` ∈ `PENDING`/`CONFIRMED`/`DISMISSED` (mặc định `PENDING`), `reviewed_by` → `users` SET NULL, `reviewed_at`; index `idx_violations_event(exam_id, computer_id, event_id)` |
| `audit_logs` | Nhật ký thao tác của giáo viên/admin | `action` theo danh sách cố định ở `docs/05` Mục 6; index `idx_audit_created_at`, `idx_audit_target(target_computer_id, created_at DESC)` (v1.3 – lịch sử lệnh theo máy) |
| `alert_rules` (v1.3) | Ngưỡng cảnh báo tài nguyên, **1 dòng / chỉ số** | PK `metric` ∈ `CPU`, `RAM`, `DISK`; `threshold_percent` 50–100; `duration_seconds` 0–3600; `enabled`. Mặc định: CPU 90%/60s, RAM 90%/60s, DISK 95%/0s |
| `resource_alerts` (v1.3) | Cảnh báo CPU/RAM/Disk vượt ngưỡng | `status` ∈ `OPEN`, `RESOLVED`; **tối đa 1 cảnh báo `OPEN` / (máy, chỉ số)** (partial unique index `uq_alert_open`); `peak_percent` = đỉnh trong lúc OPEN; `acknowledged_by` → `users` (`ON DELETE SET NULL`); xóa máy → xóa cảnh báo (`CASCADE`). Index: `idx_alerts_started` (danh sách ALL), `idx_alerts_open(started_at DESC, id DESC) WHERE status='OPEN'` (danh sách OPEN – Admin App gọi mỗi lần đăng nhập; truy vấn phải dùng **hằng** `'OPEN'` để khớp partial index), `idx_alerts_computer(computer_id, started_at DESC)` (lọc theo máy + CASCADE) |

| `schedules` (v1.6) | Hẹn giờ tự động (`docs/03` Mục 12) | `room_id` → `computer_rooms` CASCADE; `action` ∈ `WAKE_ON_LAN`, `SHUTDOWN`, `LOCK_SCREEN`, `UNLOCK_SCREEN`, `START_EXAM`, `END_EXAM`, `START_SESSION`, `END_SESSION`, `FOCUS_ON`, `FOCUS_OFF`; `days_of_week` SMALLINT bitmask (T2=1, T3=2, T4=4, T5=8, T6=16, T7=32, CN=64; CHECK 1–127) **hoặc** `run_date` DATE (CHECK `ck_schedules_repeat`: đúng một trong hai); `run_time` TIME (giờ địa phương `labmaster.timezone`); `exam_id` → `exams` CASCADE; `params` JSONB; `created_by` → `users` SET NULL; `last_run_at`, `last_result` VARCHAR(255); index `idx_schedules_room` |
| `class_sessions` (v1.6) | Buổi học | `room_id` → `computer_rooms` CASCADE; `title` VARCHAR(150); `started_by`/`ended_by` → `users` SET NULL; `ended_at` NULL = đang mở; **tối đa 1 buổi mở / phòng** (partial unique `uq_class_sessions_active(room_id) WHERE ended_at IS NULL`); index `idx_class_sessions_room(room_id, started_at DESC)` |
| `attendance_records` (v1.6) | Điểm danh theo buổi | UNIQUE `uq_attendance(session_id, computer_id, windows_user)` (`windows_user` NOT NULL DEFAULT `''` – Agent cũ = `''`); `session_id` → `class_sessions` CASCADE, `computer_id` → `computers` CASCADE; `first_seen`, `last_seen`, `online_seconds` (cộng dồn các interval đã đóng), `connected_since` (≠ NULL = interval đang mở); partial index `idx_attendance_open(computer_id) WHERE connected_since IS NOT NULL` |
| `app_policies` (v1.6) | Kiểm soát ứng dụng, 1 dòng / phòng | PK `room_id` → `computer_rooms` CASCADE; `mode` ∈ `OFF`, `BLACKLIST`, `WHITELIST`; `processes` JSONB mảng tên `.exe` đã chuẩn hóa (giữ lại cả khi `OFF`); `message` VARCHAR(200); `updated_by` → `users` SET NULL |
| `app_block_events` (v1.6) | Ứng dụng bị chặn (gói `APP_BLOCKED`) | `computer_id` → `computers` CASCADE; `room_id` → `computer_rooms` SET NULL (phòng lúc chặn); `action` ∈ `KILLED`, `FAILED`; `process_name` VARCHAR(64), `window_title`/`error` VARCHAR(200); index `idx_app_block_events_room_time(room_id, created_at DESC)`, `idx_app_block_events_created(created_at)` (dọn sau 30 ngày) |
| `room_assignments` (v1.5) | Phân công phòng cho giáo viên (`docs/07` Mục 6) | PK (`user_id`, `room_id`); `user_id` → `users` và `room_id` → `computer_rooms` đều `ON DELETE CASCADE`; `assigned_by` → `users` (`ON DELETE SET NULL`); `assigned_at` NOT NULL DEFAULT `NOW()`; index `idx_room_assignments_room(room_id)`. `ROLE_TEACHER` chỉ thấy/điều khiển phòng có dòng ở đây (mặc định từ chối); dòng của `ROLE_ADMIN` không có tác dụng |
| `workspaces` (v1.10) | Bài tập thực hành phát / thu theo phòng | `room_id` → `computer_rooms` CASCADE; `status` CHECK DRAFT/RUNNING/COLLECTING/CLOSED; unique index phần 1 bài đang chạy / phòng (Mục 4) |
| `student_attendance_overrides` (v1.13) | Sửa tay chuyên cần theo người (buổi × mã) | PK (`session_id`, `student_code`); `session_id` CASCADE; `status` CHECK PRESENT/LATE/ABSENT/EXCUSED |
| `app_policy_exceptions` (v1.13) | Ngoại lệ kiểm soát ứng dụng theo máy | PK (`room_id`, `computer_id`), cả 2 CASCADE; `extra_processes` JSONB |
| `activity_events` (v1.12) | Dòng thời gian sự kiện từng máy | `computer_id` CASCADE; `type`/`severity` CHECK; index (máy, thời gian), (phòng, loại, thời gian); giữ 30 ngày |
| `app_usage` (v1.12) | Đoạn thời gian dùng ứng dụng ở phía trước | `computer_id` CASCADE; index (máy, bắt đầu), (buổi); giữ 30 ngày |
| `messages` (v1.11) | Tin nhắn 2 chiều giảng viên ↔ máy | `room_id`, `computer_id` CASCADE; `session_id` SET NULL; `direction` CHECK TEACHER/STUDENT; index theo (phòng, thời gian), (máy, thời gian) |
| `hand_raises` (v1.11) | Giơ tay cần hỗ trợ | unique index phần: mỗi máy 1 lần giơ tay đang mở (`lowered_at IS NULL`) |
| `workspace_submissions` (v1.10) | Trạng thái nhận đề / nộp bài từng máy | `workspace_id` CASCADE, `computer_id` CASCADE; UNIQUE (`workspace_id`, `computer_id`) |
| `exam_evidence` (v1.15) | Ảnh bằng chứng vi phạm / chụp theo yêu cầu | `exam_id` → `exams` CASCADE, `computer_id` → `computers` CASCADE, `violation_id` → `exam_violations` SET NULL; `kind` CHECK `VIOLATION`/`MANUAL`; `file_name` = `<examId>/<id>.jpg` (trong `labmaster.evidence.dir`); `requested_by` → `users` SET NULL (MANUAL); index `idx_evidence_exam(exam_id, computer_id)` |
| `exam_integrity_reviews` (v1.15) | Kết luận gian lận của giảng viên | PK (`exam_id`, `computer_id`), cả 2 CASCADE; `verdict` CHECK `CLEAN`/`WARNING`/`CHEATING`; `void_score` BOOLEAN (chỉ TRUE khi CHEATING); `note` VARCHAR(500); `reviewed_by` → `users` SET NULL |
| `workspace_grades` (v1.16) | Kết quả máy chấm Java + điểm sửa tay của 1 bài nộp | PK (`workspace_id`, `computer_id`), cả 2 CASCADE; `status` VARCHAR(16) CHECK `QUEUED`/`RUNNING`/`DONE`/`COMPILE_ERROR`/`NO_SOURCE`/`ERROR`; `score`, `max_score`, `override_score` NUMERIC(6,2); `results` JSONB; `override_by` → `users` SET NULL |
| `question_bank` (v1.17, bảng 34) | Ngân hàng câu hỏi – kho riêng từng giảng viên, "Dùng chung" tùy chọn (`docs/03` Mục 21) | `owner_id` → `users` SET NULL (null = tài khoản đã xóa → chỉ còn đọc); `topic` VARCHAR(100); `difficulty` VARCHAR(6) CHECK `EASY`/`MEDIUM`/`HARD`; `type` VARCHAR(10) CHECK `SINGLE`/`MULTIPLE`/`TRUE_FALSE`/`SHORT`; `content` JSONB (1 câu v1.9 **không** có `id`); `content_hash` VARCHAR(64) (sha256 hex); `shared` BOOLEAN; `times_used`, `attempts`, `correct_count` INT (cộng khi ca thi FINISHED); index `ix_qbank_owner_topic(owner_id, topic)`, partial `ix_qbank_shared(shared) WHERE shared`, UNIQUE `uq_qbank_owner_hash(owner_id, content_hash)` |
| `exam_variant_assignments` (v1.17, bảng 35) | Mã đề của từng máy (chỉ chế độ MÃ ĐỀ) | PK (`exam_id`, `computer_id`), cả 2 CASCADE; `variant_code` SMALLINT CHECK 101–199; `seat_row`, `seat_col` SMALLINT NULL (chỗ ngồi lúc gán); `assigned_at`. Đã gán thì không đổi |
| `workspace_similarity` (v1.16) | Cặp bài giống nhau – **chỉ để giảng viên xem xét** (ADR-019) | PK (`workspace_id`, `computer_a`, `computer_b`), luôn `computer_a < computer_b`, cả 3 CASCADE; `structural`, `verbatim` NUMERIC(4,3); `level` CHECK `NONE`/`LOW`/`REVIEW`/`HIGH`; `reasons` JSONB; `review_status` CHECK `PENDING`/`NOT_COPIED`/`SUSPECTED`; `reviewed_by` → `users` SET NULL |

Xem DDL đầy đủ trong `db/init.sql`.

---

## 3. QUY TẮC ÁNH XẠ JPA (HIBERNATE 6 / SPRING BOOT 3) – TRÁNH LỖI `validate`

| Kiểu SQL | Kiểu Java | Ghi chú |
| :--- | :--- | :--- |
| `SERIAL` | `Integer` + `@GeneratedValue(strategy = IDENTITY)` | |
| `BIGSERIAL` | `Long` + `IDENTITY` | |
| `NUMERIC(5,2)`, `NUMERIC(4,2)` | **`BigDecimal`** + `@Column(precision=5, scale=2)` | Dùng `Double` sẽ lỗi validate (Hibernate mong `float8`) |
| `JSONB` | `JsonNode` hoặc `Map<String,Object>` + `@JdbcTypeCode(SqlTypes.JSON)` | Không cần thư viện ngoài |
| `TIMESTAMP` | `LocalDateTime` | Server dùng giờ hệ thống; trả JSON dạng ISO-8601 |
| `VARCHAR` + CHECK | `enum` Java + `@Enumerated(EnumType.STRING)` | Tên hằng enum phải trùng giá trị CHECK |
| `SMALLINT` (`layout_rows`, `seat_row`, `days_of_week`) | `Short` / `short` | `Integer` sẽ lỗi validate (Hibernate mong `int4`) |
| `TIME` / `DATE` (`schedules.run_time`, `run_date`) | `LocalTime` / `LocalDate` | |
| PK là khóa ngoại (`app_policies.room_id`) | `Integer` + `@Id` **không** `@GeneratedValue` | Tạo bằng `new AppPolicy(roomId)` |
| PK ghép (`room_assignments`) | `@IdClass(RoomAssignment.Key.class)` + 2 trường `@Id Integer` (`userId`, `roomId`); lớp khóa có constructor rỗng + `equals/hashCode` | Xóa/thay thế bằng JPQL `delete ... where userId = :id` trong transaction (`@Modifying(flushAutomatically, clearAutomatically)`) |
| Cột có DEFAULT (`created_at`, `submitted_at`, `detected_at`...) | Tự set trong `@PrePersist` (hoặc `@CreationTimestamp`) | Tránh ghi `null` đè DEFAULT. **Không** dùng `insertable = false`: entity sẽ giữ `null` sau `save()` → payload realtime (`submittedAt`, `detectedAt`) bị `null` |

---

## 4. ĐẶC TẢ TRƯỜNG JSONB

### `computers.specs_info` (Agent gửi trong `HANDSHAKE_REQ.specs`)
```json
{ "os": "Windows 11 Pro 64-bit", "cpu": "12th Gen Intel Core i5-12400", "ramGb": 16.0, "diskGb": 512.0 }
```

### `exams.exam_data` (CHỈ lưu trên Server – có đáp án)
```json
{
  "questions": [
    {
      "id": 1,
      "question": "Giao thức nào cung cấp kết nối tin cậy ở tầng Transport?",
      "options": ["A. UDP", "B. TCP", "C. IP", "D. ICMP"],
      "correctAnswer": "B"
    }
  ]
}
```
**Quy tắc hợp lệ (Server kiểm tra khi tạo ca thi, sai → HTTP 400):**
- `title` không rỗng, ≤ 200 ký tự; 1 ≤ `durationMinutes` ≤ 300; `roomId` phải tồn tại (kiểm tra trước khi lưu – không để ràng buộc CHECK/khóa ngoại của DB ném lỗi thành 500).
- 1 ≤ số câu ≤ 100; `id` là số nguyên dương, **không trùng**.
- `options`: 2–6 phần tử, phần tử thứ *i* bắt đầu bằng chữ cái thứ *i* (`"A. ..."`, `"B. ..."`).
- `correctAnswer`: 1 chữ cái in hoa nằm trong phạm vi `options`.

#### v1.9 – Bài kiểm tra chuyên sâu (tương thích ngược: đề cũ không có các trường mới vẫn chạy y nguyên)
```json
{
  "pickCount": 20,
  "questions": [
    { "id": 1, "type": "SINGLE",     "question": "…", "options": ["A. …", "B. …"], "correctAnswer": "B", "points": 1 },
    { "id": 2, "type": "MULTIPLE",   "question": "Chọn các giao thức tầng Transport", "options": ["A. TCP", "B. IP", "C. UDP"], "correctAnswer": "AC", "points": 2 },
    { "id": 3, "type": "TRUE_FALSE", "question": "IPv4 dài 32 bit", "correctAnswer": "A" },
    { "id": 4, "type": "SHORT",      "question": "Cổng mặc định của HTTPS?", "correctAnswer": ["443", "cổng 443"], "points": 1,
      "image": "data:image/png;base64,iVBORw0…" }
  ]
}
```
- **`type`** (tùy chọn, mặc định `SINGLE`):
  - `SINGLE` – chọn 1 (như cũ). `correctAnswer` = 1 chữ cái trong phạm vi `options`.
  - `MULTIPLE` – chọn nhiều. `options` 2–6 như `SINGLE`; `correctAnswer` = chuỗi ≥ 1 chữ cái KHÔNG trùng trong phạm vi (thứ tự tùy ý, Server lưu đã sắp xếp: `"CA"` → `"AC"`). Đúng khi chọn **đúng và đủ** tập đáp án (không có điểm từng phần).
  - `TRUE_FALSE` – Đúng/Sai. `options` bỏ qua, Server tự đặt `["A. Đúng", "B. Sai"]` (không xáo); `correctAnswer` ∈ `A` (Đúng) / `B` (Sai).
  - `SHORT` – điền đáp án ngắn. Không có `options`. `correctAnswer` = chuỗi hoặc mảng 1–10 chuỗi (mỗi chuỗi 1–200 ký tự) – các cách viết được chấp nhận. So khớp sau khi **chuẩn hóa**: (v1.19) Unicode NFC – Unikey chế độ "Unicode tổ hợp" gửi dấu tách rời, trước đây bị chấm sai –, bỏ khoảng trắng đầu/cuối, gộp khoảng trắng liên tiếp, chữ thường (giữ dấu tiếng Việt). Server lưu dạng mảng.
- **`points`** (tùy chọn, mặc định 1): số thực 0.25–100 – trọng số của câu.
- **`image`** (tùy chọn): `data:image/png;base64,…` hoặc `data:image/jpeg;base64,…`, ảnh sau giải mã ≤ 512 KB. Gửi kèm đề xuống máy (`START_EXAM`) và hiện dưới câu hỏi.
- **`pickCount`** (tùy chọn, cấp đề): 1 ≤ `pickCount` ≤ số câu – **ngân hàng câu hỏi**: mỗi máy nhận ngẫu nhiên `pickCount` câu. Tập câu TẤT ĐỊNH theo (`examId`, `computerId`) (cùng cơ chế seed với xáo đề – `docs/05` Mục 5) nên máy kết nối lại vẫn nhận đúng các câu cũ và Server chấm đúng tập đó. Thiếu = mọi máy làm toàn bộ đề.
- Tổng số câu tối đa vẫn 100; tổng kích thước `exam_data` ≤ 6 MB (ảnh).

#### v1.17 – Ngân hàng câu hỏi, ma trận đề, mã đề theo chỗ ngồi (tương thích ngược)
```json
{
  "questions": [ { "id": 1, "type": "SINGLE", "question": "…", "options": ["A. …","B. …"], "correctAnswer": "B", "points": 1,
                   "bankId": 812, "topic": "Mạng máy tính", "difficulty": "EASY" } ],
  "sections": [ { "name": "Mạng máy tính · Dễ", "pick": 3, "points": 1, "questionIds": [1,2,3,4,5,6] } ],
  "variants": { "count": 4, "assignment": "SEAT" },
  "source": { "type": "BANK", "matrix": [ { "topic": "Mạng máy tính", "difficulty": "EASY", "count": 3, "points": 1 } ] }
}
```
- **`bankId`** (nguyên dương), **`topic`** (1–100 ký tự, trim), **`difficulty`** (`EASY`/`MEDIUM`/`HARD`) – tùy chọn mỗi câu, chỉ để thống kê / hiển thị, **không bao giờ** gửi xuống máy (payload `START_EXAM` dựng bằng whitelist).
- **`sections`** (tùy chọn): mỗi máy nhận đúng `pick` câu **từ mỗi phần** (rút tất định – `docs/05` Mục 16) → mọi máy cùng số câu Dễ/TB/Khó mỗi chủ đề. 1–20 phần; `name` 1–100; `questionIds` không rỗng, không trùng (cả giữa các phần), đều là `id` có trong `questions`; 1 ≤ `pick` ≤ |`questionIds`|; Σ`pick` ≤ 100; `points` (tùy chọn, 0.25–100) chỉ để hiển thị – khi tạo đề từ ngân hàng Server đã ghi thẳng vào từng câu. Câu không thuộc phần nào → không máy nào nhận. `sections` và `pickCount` **không** dùng cùng lúc (→ 400).
- **`variants`** (tùy chọn): `count` 2–8, `assignment` = `"SEAT"` (thiếu = `SEAT`) → chế độ **MÃ ĐỀ** (mã `101 … 100+count`, gán theo sơ đồ chỗ ngồi, bảng `exam_variant_assignments`).
- **`source`** (tùy chọn): chỉ để hiển thị ma trận đã dùng (`type`, `matrix[{topic, difficulty|null, count, points|null}]`, ≤ 20 dòng).
- **Giới hạn:** khi có `sections` hoặc `pickCount`, kho câu của đề (`questions`) được tới **500** câu; số câu 1 máy nhận vẫn ≤ 100 (`pickCount` ≤ 100, Σ`pick` ≤ 100); `exam_data` ≤ 6 MB. Không có hai trường này → vẫn 1–100 câu như cũ.
- Server lưu bản sạch theo thứ tự khóa `pickCount`, `questions`, `sections`, `variants`, `source` – đề cũ cho ra **đúng** bản sạch như trước (test hồi quy `ExamV117RegressionTest`).
- **Chế độ** (`mode` trong 4.2 / 21.10): `VARIANTS` (có `variants`), `PER_MACHINE` (có `sections` hoặc `source`), còn lại `LEGACY`.

### Ngân hàng câu hỏi – `question_bank`, `exam_variant_assignments` (v1.17)
- `question_bank.content` = 1 câu đúng định dạng v1.9 đã chuẩn hóa, **không** có `id`/`bankId`/`topic`/`difficulty` (topic / độ khó là cột riêng). `type` lấy từ `content`.
- `content_hash` = sha256 (hex 64 ký tự) của `type` + câu hỏi + từng phương án nối bằng `\u0001`, sau khi chuẩn hóa: chữ thường, gộp khoảng trắng, bỏ tiền tố chữ cái `"A. "` của phương án. UNIQUE theo (`owner_id`, `content_hash`) – chống nhập trùng trong kho **của một người** (2 giảng viên có thể có cùng câu).
- Thống kê: `times_used` = số ca thi **đã FINISHED** có ít nhất 1 bài nộp nhận câu này; `attempts` = số lượt thí sinh (bài nộp) nhận câu; `correct_count` = số lượt làm đúng hoàn toàn. Cộng **đúng 1 lần** khi ca chuyển `FINISHED`. Độ khó thực tế **không lưu** – tính khi đọc (`docs/03` Mục 21).
- Tạo đề từ ngân hàng **sao chép** (snapshot) câu vào `exam_data` – sửa / xóa câu trong kho không ảnh hưởng ca thi đã tạo (ADR-020).
- `exam_variant_assignments`: 1 dòng / (ca thi, máy) ở chế độ MÃ ĐỀ, ghi lúc bắt đầu ca (cùng transaction `DRAFT → ACTIVE`) hoặc khi phát đề lần đầu cho máy vào sau. `seat_row`/`seat_col` = chỗ ngồi lúc gán (NULL = chưa xếp chỗ). **Không bao giờ** cập nhật.
- Migration `db/migrations/v1_17_question_bank.sql`. API `docs/03` Mục 21.

### `schedules.params` (v1.6)
```json
{ "message": "Vào giờ học" }                                                    // LOCK_SCREEN
{ "title": "Thực hành Mạng máy tính" }                                         // START_SESSION
{ "mode": "BLACKLIST", "processes": ["zalo.exe", "steam.exe"], "message": null }  // FOCUS_ON (đã chuẩn hóa)
```
Hành động khác → `NULL`.

### `app_policies.processes` (v1.6)
```json
["zalo.exe", "discord.exe", "notepad++.exe"]
```
Chữ thường, đuôi `.exe`, khớp `^[a-z0-9._+ -]{1,60}\.exe$`, không trùng, ≤ 200 mục (Server chuẩn hóa trước khi lưu – `docs/03` Mục 10.2).

### `attendance_overrides` (v1.7)
Sửa tay điểm danh (vd. "Vắng có phép"). Khóa duy nhất (`session_id`, `computer_id`, `windows_user`) – trùng khóa với dòng báo cáo; dòng "Vắng" tự động dùng `windows_user = ''`. `status` ∈ `PRESENT`/`LATE`/`ABSENT`/`EXCUSED` (CHECK). Xóa dòng = trở lại trạng thái tự động. Entity `AttendanceOverride` (không quan hệ JPA, chỉ cột id). Migration: `db/migrations/v1_7_attendance.sql`. API: `docs/03` Mục 11.2.

### Danh sách lớp, mã phòng, phòng chờ (v1.8)
- `student_classes` (lớp; `activation_code` 8 ký tự duy nhất, `owner_id` = người tạo), `students` (danh sách lớp; khóa `(class_id, student_code)`, `pin_hash` BCrypt của PIN 4–6 số, NULL = chưa kích hoạt), `session_participants` (người vào buổi; khóa `(session_id, student_code)`, `status` PENDING/ADMITTED/REJECTED, `left_at` NULL = đang ở máy `computer_id`).
- `class_sessions` thêm `class_id` (NULL = không gắn lớp) và `room_code` (6 ký tự, chỉ có khi buổi đang mở – kết thúc thì đặt NULL; unique index phần `WHERE room_code IS NOT NULL`).
- Entity không dùng quan hệ JPA, chỉ cột id (như các bảng v1.6+). Migration: `db/migrations/v1_8_roster.sql`. API: `docs/03` Mục 14; giao thức: `docs/01` `0x0080`–`0x0082`.

### Bài tập thực hành – `workspaces`, `workspace_submissions` (v1.10)
- `workspaces`: 1 dòng / bài tập của phòng. `status` DRAFT → RUNNING (đã phát) → COLLECTING (giảng viên bấm Thu bài) → CLOSED. Hết `deadline_at` **không** tự đổi trạng thái (giảng viên tự thu). Unique index phần `uq_workspace_active_room` → mỗi phòng tối đa 1 bài RUNNING/COLLECTING. `folder_name` = tên thư mục đã làm sạch (bỏ dấu, `[A-Za-z0-9 ._()-]`, ≤ 60). `file_*` = file đề đã chuẩn hóa thành `.zip`.
- `workspace_submissions`: 1 dòng / (bài tập, máy), khóa `uq_workspace_submission`. `state` SENT (đã gửi lệnh) / READY (máy đã giải nén) / DOWNLOAD_FAILED / SUBMITTED / SUBMIT_FAILED. `late_seconds` = `submitted_at − deadline_at` (âm = sớm). Nộp lại (Thu lại) ghi đè cùng dòng.
- **File không nằm trong CSDL:** lưu ở `labmaster.workspace.dir` (mặc định `./data/workspaces`): `<id>/starter.zip`, `<id>/submissions/<computerId>.zip`. Xóa bài tập (DRAFT / CLOSED) → xóa luôn thư mục `<id>/`.
- Entity không dùng quan hệ JPA (chỉ cột id, như các bảng v1.6+). Migration: `db/migrations/v1_10_workspaces.sql`. API: `docs/03` Mục 15; giao thức: `docs/01` `0x0090`–`0x0093`.

### Tin nhắn & giơ tay – `messages`, `hand_raises` (v1.11)
- `messages`: tin TEACHER gửi N máy = N dòng cùng `message_id` (để xem hội thoại từng máy); tin STUDENT có `reply_to` = `message_id` đang trả lời. `read_at`: TEACHER = máy bấm "Đã hiểu"; STUDENT = giảng viên đã đọc. `session_id` = buổi đang mở lúc gửi.
- `hand_raises`: `lowered_at IS NULL` = đang giơ; `uq_hand_open` đảm bảo 1 lần mở / máy; thứ tự hàng chờ = `raised_at`. `lowered_reason` SELF / TEACHER / SESSION_END / OFFLINE.
- Migration `db/migrations/v1_11_messages.sql`. API `docs/03` Mục 16; giao thức `docs/01` `0x0037`–`0x0039`.

### Giám sát chuyên sâu – `activity_events`, `app_usage` (v1.12)
- `activity_events.type`: ONLINE / OFFLINE, IDLE_START / IDLE_END (rảnh ≥ 5 phút), USB_IN / USB_OUT (`detail` = lớp · tên), LOCK / UNLOCK, REMOTE_START / REMOTE_STOP (`detail` = người xem), EXAM_START / EXAM_SUBMIT, VIOLATION, APP_BLOCKED, HAND_RAISE, MESSAGE (tin người dùng gửi). `severity` WARN cho USB STORAGE/PHONE/BLUETOOTH, CRIT cho USB NETWORK và vi phạm thi.
- `app_usage`: Server ghép từ trường `activeApp` của `METRICS_REPORT` – đổi tiến trình (hoặc máy offline / buổi đổi / > 10 phút không có mẫu) → đóng đoạn cũ, ghi nếu ≥ 5 giây. Đổi tiêu đề trong cùng tiến trình **không** tách đoạn (giữ tiêu đề cuối cùng).
- `exam_violations.violation_type` thêm `USB_DEVICE`.
- Migration `db/migrations/v1_12_activity.sql`. API `docs/03` Mục 17.

### Hồ sơ chuyên cần & ngoại lệ ứng dụng (v1.13)
- `student_attendance_overrides`: ghi đè trạng thái tự động của 1 người trong danh sách lớp ở 1 buổi (vd. "Vắng có phép"). Xóa dòng = trở lại tự động. Chỉ áp cho buổi có `class_id`.
- `app_policy_exceptions.extra_processes`: cùng quy tắc chuẩn hóa với `app_policies.processes` (≤ 50 mục). Rỗng = máy được **miễn** hoàn toàn (Server gửi `APP_POLICY {"mode":"OFF"}` cho máy đó).
- Migration `db/migrations/v1_13_reports.sql`. API `docs/03` Mục 18.

### Chống gian lận – `exam_evidence`, `exam_integrity_reviews` (v1.15)
- `exam_violations.severity`: `INFO` = ghi nhận nhưng **không tính điểm rủi ro** (lần quét lúc phát đề). Agent cũ không gửi → Server suy ra `INFO` khi `TOOL_BLOCKED` và `details` bắt đầu "Khi phát đề"; migration sửa luôn dữ liệu cũ theo quy tắc này.
- `exam_violations.review_status`: giảng viên xem xét từng vi phạm – `DISMISSED` (báo nhầm) không tính điểm; `reviewed_by`/`reviewed_at` ghi người và thời điểm (đặt lại `PENDING` → xóa cả 2).
- `exam_evidence`: 1 dòng / ảnh JPEG nhận qua `VIOLATION_EVIDENCE 0x0025`; file nằm ở `<labmaster.evidence.dir>/<examId>/<id>.jpg` (env `EVIDENCE_DIR`, mặc định `./data/evidence`). Tối đa 60 ảnh / máy / ca. Xóa ca thi → CASCADE dòng + Server xóa thư mục `<examId>/`.
- `exam_integrity_reviews`: kết luận `CLEAN` (Không vi phạm) / `WARNING` (Cảnh cáo) / `CHEATING` (Gian lận); `void_score = TRUE` → điểm sau xử lý (`finalScore`) = 0, **không** sửa `exam_submissions.score`. Xóa kết luận = xóa dòng.
- Điểm rủi ro **không lưu** – tính khi đọc (`IntegrityScorer`, `docs/05` Mục 13).
- Migration `db/migrations/v1_15_integrity.sql`. API `docs/03` Mục 19; giao thức `docs/01` `0x0025`/`0x0026`.

### Chấm tự động & độ giống – `workspaces.grading_config`, `workspace_grades`, `workspace_similarity` (v1.16)
- `workspaces.grading_config` JSONB, `NULL` = không chấm tự động. Server kiểm và chuẩn hóa trước khi lưu (`docs/03` Mục 20.2):
```json
{ "language": "JAVA", "mainClass": null, "maxScore": 10, "timeLimitMs": 2000, "compareMode": "LINES",
  "tests": [ { "name": "Ví dụ 1", "input": "3 4\n", "expected": "7\n", "points": 1, "hidden": false } ] }
```
- `workspace_grades`: 1 dòng / (bài tập, máy đã nộp), tạo khi bài được xếp hàng chấm. `score` = điểm máy chấm (thang `max_score` lúc chấm; `COMPILE_ERROR` / `NO_SOURCE` = 0; `ERROR` = `NULL`); `compile_output` ≤ 8 KB (đường dẫn tương đối; với `ERROR` = thông báo lỗi hệ thống); `results` = `[{name, status, points, earned, timeMs, actual (≤ 2 KB), stderr (≤ 1 KB)}]` theo thứ tự test; `submission_hash` = sha256 file zip đã chấm. Điểm cuối = `override_score` nếu có, ngược lại `score`. Chấm lại **không** xóa điểm sửa tay.
- `workspace_similarity`: chỉ lưu cặp `level ≠ NONE`, cộng cặp đã được giảng viên xem xét (`review_status ≠ PENDING`) dù lần phân tích sau ra `NONE`. Phân tích lại giữ nguyên `review_*`, chỉ cập nhật số liệu / mức / lý do / `computed_at`; cặp có bài không còn trong kết quả → xóa. `reasons` = `[{code, text}]` (`STRUCTURE`, `VERBATIM`, `COMMENT`, `IDENT`, `LITERAL`, `COMMON`).
- Thông tin của lần phân tích (mức nền của lớp, số bài được so, bài bị bỏ qua) **không** nằm trong CSDL: file `<labmaster.workspace.dir>/<id>/similarity.json` (xóa cùng thư mục bài tập).
- Migration `db/migrations/v1_16_grading.sql`. API `docs/03` Mục 20.

### `system_settings.value` (v1.7)
Key/value JSON cấu hình hệ thống. Key `terminology` = bộ từ hiển thị (`docs/03` Mục 13):
```json
{ "preset": "CUSTOM", "manager": "kỹ thuật viên", "user": "học viên", "session": "lớp", "exam": "bài sát hạch", "userCode": "mã học viên" }
```
Thiếu dòng hoặc dữ liệu hỏng → Server dùng bộ "Chung". Migration: `db/migrations/v1_7.sql`.

### `exam_submissions.answers_payload`
```json
[ { "questionId": 1, "selected": "B" }, { "questionId": 2, "selected": null } ]
```
v1.9: `selected` của `MULTIPLE` là chuỗi chữ cái GỐC đã sắp xếp (`"AC"`); `SHORT` lưu thêm `"text": "443"` (≤ 200 ký tự, `selected = null`). Mọi chữ cái đã được đổi từ thứ tự hiển thị về thứ tự gốc của đề trước khi lưu.

---

## 5. CÔNG THỨC CHẤM ĐIỂM
**v1.9 (điểm theo trọng số, áp cho mọi đề):** duyệt các câu của **tập câu máy đó nhận** (cả đề, hoặc `pickCount` câu của ngân hàng). Câu đúng được `points` (mặc định 1), sai / bỏ trống được 0. `correct_count` = số câu đúng hoàn toàn; `total_questions` = số câu máy đó nhận; `score = ROUND(tổng điểm đạt * 10 / tổng điểm tối đa, 2)`. Đề cũ (mọi câu `points` = 1, không `pickCount`) cho kết quả **giống hệt** công thức cũ bên dưới.

- Chấm **theo từng câu của đề** (duyệt danh sách câu hỏi trong `exam_data`, không duyệt danh sách `answers` gửi lên): mỗi `questionId` chỉ lấy **câu trả lời đầu tiên**, các bản trùng bị bỏ qua (chống gửi `[{1,"A"},{1,"B"},{1,"C"}...]` để "đoán hết").
- `correct_count` = số câu của đề có `selected == correctAnswer` (bỏ trống / không có trong `answers` = sai; `questionId` không thuộc đề bị bỏ qua). Luôn `0 ≤ correct_count ≤ total_questions`.
- `total_questions` = số câu trong đề.
- `score = ROUND(correct_count * 10.0 / total_questions, 2)` → lưu `NUMERIC(4,2)` (0.00 – 10.00).

**v1.17:** "tập câu máy đó nhận" tính bằng `ExamShuffler.questionsFor` với **`seedKey`** (`docs/05` Mục 16): chế độ thường = `computerId`, chế độ MÃ ĐỀ = `-variantCode` → mọi máy cùng mã đề được chấm trên cùng tập câu. Đề có `sections`: tập câu = `pick` câu của mỗi phần. Công thức điểm không đổi; điểm từng câu là `points` đã ghi trong câu (điểm của dòng ma trận đã được ghi đè lúc tạo đề).

---

## 6. CHÍNH SÁCH DỮ LIỆU HIỆU NĂNG
- 50 máy × 1 mẫu / 2s = 2,16 triệu dòng/ngày → **không** lưu mọi mẫu.
- Server: mỗi máy chỉ ghi `system_metrics` **mỗi 30 giây** (WebSocket vẫn đẩy realtime 2s).
- Job `@Scheduled(cron = "0 0 3 * * *")` xóa dữ liệu `recorded_at < now() - 7 days`; cùng job xóa `resource_alerts` đã `RESOLVED` có `resolved_at < now() - 30 days` (v1.3) và `app_block_events` có `created_at < now() - 30 days` (v1.6); v1.12: `activity_events.at` và `app_usage.ended_at` < now() − 30 ngày. `attendance_records` / `class_sessions` / `schedules` **không** tự xóa (là dữ liệu báo cáo).
- **Biểu đồ lịch sử (v1.3):** `GET /computers/{id}/metrics?range=` gộp mẫu bằng `date_bin` (PostgreSQL 14+) theo bucket 30s / 120s / 300s / 1800s cho 1h / 6h / 24h / 7d (`docs/03` Mục 2.8). Dùng index `idx_metrics_comp_time`.
