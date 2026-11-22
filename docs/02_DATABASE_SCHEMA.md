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
| `exam_violations` | Vi phạm phòng thi | `violation_type` ∈ `VM_DETECTED`, `MULTI_MONITOR`, `FOCUS_LOST`, `AGENT_DISCONNECTED` |
| `audit_logs` | Nhật ký thao tác của giáo viên/admin | `action` theo danh sách cố định ở `docs/05` Mục 6; index `idx_audit_created_at`, `idx_audit_target(target_computer_id, created_at DESC)` (v1.3 – lịch sử lệnh theo máy) |
| `alert_rules` (v1.3) | Ngưỡng cảnh báo tài nguyên, **1 dòng / chỉ số** | PK `metric` ∈ `CPU`, `RAM`, `DISK`; `threshold_percent` 50–100; `duration_seconds` 0–3600; `enabled`. Mặc định: CPU 90%/60s, RAM 90%/60s, DISK 95%/0s |
| `resource_alerts` (v1.3) | Cảnh báo CPU/RAM/Disk vượt ngưỡng | `status` ∈ `OPEN`, `RESOLVED`; **tối đa 1 cảnh báo `OPEN` / (máy, chỉ số)** (partial unique index `uq_alert_open`); `peak_percent` = đỉnh trong lúc OPEN; `acknowledged_by` → `users` (`ON DELETE SET NULL`); xóa máy → xóa cảnh báo (`CASCADE`). Index: `idx_alerts_started` (danh sách ALL), `idx_alerts_open(started_at DESC, id DESC) WHERE status='OPEN'` (danh sách OPEN – Admin App gọi mỗi lần đăng nhập; truy vấn phải dùng **hằng** `'OPEN'` để khớp partial index), `idx_alerts_computer(computer_id, started_at DESC)` (lọc theo máy + CASCADE) |

| `schedules` (v1.6) | Hẹn giờ tự động (`docs/03` Mục 12) | `room_id` → `computer_rooms` CASCADE; `action` ∈ `WAKE_ON_LAN`, `SHUTDOWN`, `LOCK_SCREEN`, `UNLOCK_SCREEN`, `START_EXAM`, `END_EXAM`, `START_SESSION`, `END_SESSION`, `FOCUS_ON`, `FOCUS_OFF`; `days_of_week` SMALLINT bitmask (T2=1, T3=2, T4=4, T5=8, T6=16, T7=32, CN=64; CHECK 1–127) **hoặc** `run_date` DATE (CHECK `ck_schedules_repeat`: đúng một trong hai); `run_time` TIME (giờ địa phương `labmaster.timezone`); `exam_id` → `exams` CASCADE; `params` JSONB; `created_by` → `users` SET NULL; `last_run_at`, `last_result` VARCHAR(255); index `idx_schedules_room` |
| `class_sessions` (v1.6) | Buổi học | `room_id` → `computer_rooms` CASCADE; `title` VARCHAR(150); `started_by`/`ended_by` → `users` SET NULL; `ended_at` NULL = đang mở; **tối đa 1 buổi mở / phòng** (partial unique `uq_class_sessions_active(room_id) WHERE ended_at IS NULL`); index `idx_class_sessions_room(room_id, started_at DESC)` |
| `attendance_records` (v1.6) | Điểm danh theo buổi | UNIQUE `uq_attendance(session_id, computer_id, windows_user)` (`windows_user` NOT NULL DEFAULT `''` – Agent cũ = `''`); `session_id` → `class_sessions` CASCADE, `computer_id` → `computers` CASCADE; `first_seen`, `last_seen`, `online_seconds` (cộng dồn các interval đã đóng), `connected_since` (≠ NULL = interval đang mở); partial index `idx_attendance_open(computer_id) WHERE connected_since IS NOT NULL` |
| `app_policies` (v1.6) | Kiểm soát ứng dụng, 1 dòng / phòng | PK `room_id` → `computer_rooms` CASCADE; `mode` ∈ `OFF`, `BLACKLIST`, `WHITELIST`; `processes` JSONB mảng tên `.exe` đã chuẩn hóa (giữ lại cả khi `OFF`); `message` VARCHAR(200); `updated_by` → `users` SET NULL |
| `app_block_events` (v1.6) | Ứng dụng bị chặn (gói `APP_BLOCKED`) | `computer_id` → `computers` CASCADE; `room_id` → `computer_rooms` SET NULL (phòng lúc chặn); `action` ∈ `KILLED`, `FAILED`; `process_name` VARCHAR(64), `window_title`/`error` VARCHAR(200); index `idx_app_block_events_room_time(room_id, created_at DESC)`, `idx_app_block_events_created(created_at)` (dọn sau 30 ngày) |
| `room_assignments` (v1.5) | Phân công phòng cho giáo viên (`docs/07` Mục 6) | PK (`user_id`, `room_id`); `user_id` → `users` và `room_id` → `computer_rooms` đều `ON DELETE CASCADE`; `assigned_by` → `users` (`ON DELETE SET NULL`); `assigned_at` NOT NULL DEFAULT `NOW()`; index `idx_room_assignments_room(room_id)`. `ROLE_TEACHER` chỉ thấy/điều khiển phòng có dòng ở đây (mặc định từ chối); dòng của `ROLE_ADMIN` không có tác dụng |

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

---

## 5. CÔNG THỨC CHẤM ĐIỂM
- Chấm **theo từng câu của đề** (duyệt danh sách câu hỏi trong `exam_data`, không duyệt danh sách `answers` gửi lên): mỗi `questionId` chỉ lấy **câu trả lời đầu tiên**, các bản trùng bị bỏ qua (chống gửi `[{1,"A"},{1,"B"},{1,"C"}...]` để "đoán hết").
- `correct_count` = số câu của đề có `selected == correctAnswer` (bỏ trống / không có trong `answers` = sai; `questionId` không thuộc đề bị bỏ qua). Luôn `0 ≤ correct_count ≤ total_questions`.
- `total_questions` = số câu trong đề.
- `score = ROUND(correct_count * 10.0 / total_questions, 2)` → lưu `NUMERIC(4,2)` (0.00 – 10.00).

---

## 6. CHÍNH SÁCH DỮ LIỆU HIỆU NĂNG
- 50 máy × 1 mẫu / 2s = 2,16 triệu dòng/ngày → **không** lưu mọi mẫu.
- Server: mỗi máy chỉ ghi `system_metrics` **mỗi 30 giây** (WebSocket vẫn đẩy realtime 2s).
- Job `@Scheduled(cron = "0 0 3 * * *")` xóa dữ liệu `recorded_at < now() - 7 days`; cùng job xóa `resource_alerts` đã `RESOLVED` có `resolved_at < now() - 30 days` (v1.3) và `app_block_events` có `created_at < now() - 30 days` (v1.6). `attendance_records` / `class_sessions` / `schedules` **không** tự xóa (là dữ liệu báo cáo).
- **Biểu đồ lịch sử (v1.3):** `GET /computers/{id}/metrics?range=` gộp mẫu bằng `date_bin` (PostgreSQL 14+) theo bucket 30s / 120s / 300s / 1800s cho 1h / 6h / 24h / 7d (`docs/03` Mục 2.8). Dùng index `idx_metrics_comp_time`.
