# MOCK AGENT SIMULATOR (protocol v1.1)

Công cụ giả lập máy trạm Windows để phát triển và kiểm thử Central Server Java mà không cần máy Windows thật. Tuân thủ `docs/01_CUSTOM_TCP_PROTOCOL.md` (đọc đủ 8 + N bytes, một khóa ghi cho mỗi socket).

## Cách sử dụng
Yêu cầu Python 3.8+, không cần thư viện ngoài.

```bash
# 5 máy trạm giả lập
python mock_agent.py --count 5 --server 127.0.0.1 --port 8888

# Kiểm thử tải 50 máy (TC17)
python mock_agent.py --count 50 --server 127.0.0.1 --port 8888

# Tự trả lời ngẫu nhiên và nộp bài khi nhận đề thi (test chấm điểm hàng loạt)
python mock_agent.py --count 10 --exam

# Kiểm tra Server từ chối token sai
python mock_agent.py --count 1 --token WRONG_TOKEN
```

| Tham số | Mặc định | Ý nghĩa |
| :--- | :--- | :--- |
| `--count` | 5 | Số máy giả lập (MAC `00:1A:2B:3C:00:01`…, tên `LAB01-PC01`…) |
| `--server` / `--port` | `127.0.0.1` / `8888` | Địa chỉ Central Server |
| `--token` | `VKU_DACS4_LABMASTER_SECRET_2026` | Secret token trong Handshake |
| `--room` | 1 | `roomId` gửi trong Handshake |
| `--exam` | tắt | Tự làm bài và nộp sau 2–10 giây |
| `--discover` | tắt | (v1.3) Tìm máy chủ bằng UDP discovery (`LM_DISCOVER` tới broadcast + 127.0.0.1, cổng `--discovery-port` mặc định 8889), kiểm tra `proof` HMAC rồi dùng IP nguồn thay cho `--server`/`--port` |
| `--windows-user-prefix` | `sv` | (v1.6) `HANDSHAKE_REQ.windowsUser` = tiền tố + số thứ tự máy (`sv1`, `sv2`…) cho điểm danh; `''` = không gửi trường này. Mock cũng log payload `START_REMOTE` (`{"showcase":true}`), log `APP_POLICY` và với BLACKLIST/WHITELIST gửi **1 lần** `APP_BLOCKED` (tên đầu tiên của BLACKLIST, hoặc `game.exe` với WHITELIST) |

## Chức năng mô phỏng
- `HANDSHAKE_REQ` (`0x0004`) kèm specs, **chờ** `HANDSHAKE_RESP` (`0x0005`); bị từ chối thì đợi 30 giây rồi thử lại.
- `PING` (`0x0001`) mỗi 3 giây, `METRICS_REPORT` (`0x0003`) ngẫu nhiên mỗi 2 giây.
- Quá 9 giây không nhận gói nào từ Server → coi như mất kết nối, kết nối lại sau 3 giây.
- In log khi nhận `LOCK/UNLOCK/REBOOT/SHUTDOWN/START_REMOTE/STOP_REMOTE/BROADCAST_START/BROADCAST_STOP`.
- Trả `PROCESS_LIST` giả (chrome.exe, Code.exe, notepad.exe) và `KILL_RESULT`.
- Nhận `START_EXAM`: **cảnh báo nếu payload chứa `correctAnswer`** (kiểm tra Zero-Knowledge); với `--exam` thì tự nộp; nhận `END_EXAM` thì tự nộp (`autoSubmitted = true`).
