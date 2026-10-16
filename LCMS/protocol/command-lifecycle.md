# Command lifecycle

```
CREATED → AUTHORIZED → SENT → RECEIVED → EXECUTING → SUCCESS | FAILED | TIMEOUT
```
1. Admin tạo yêu cầu qua REST → backend tạo `commands` (CREATED).
2. Backend kiểm tra RBAC (ADMIN) và thiết bị (enabled, ONLINE) → AUTHORIZED. Không đạt → FAILED ngay (ví dụ `DEVICE_OFFLINE`).
3. TCP gửi tới Agent → SENT.
4. Agent trả `ACK{RECEIVED}` → `ACK{EXECUTING}` (tùy chọn) → `ACK{SUCCESS|FAILED}`.
5. Không có kết quả trong `command.timeout.seconds` → TIMEOUT.
6. Backend ghi `command_results`, đẩy sự kiện `COMMAND_RESULT` qua WebSocket, ghi audit.

## Group command
Một thao tác (ví dụ Lock Room A) tạo 1 `command_groups` và N `commands`. Trạng thái nhóm:

| Điều kiện | Group status |
|---|---|
| tất cả SUCCESS | `SUCCESS` |
| có SUCCESS và có FAILED/TIMEOUT | `PARTIAL_SUCCESS` |
| không có SUCCESS, có FAILED | `FAILED` |
| không có SUCCESS, chỉ TIMEOUT | `TIMEOUT` |

Không bao giờ báo `LOCK_ALL SUCCESS` nếu còn target thất bại.
