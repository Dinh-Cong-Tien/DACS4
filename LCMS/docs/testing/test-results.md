# Kết quả kiểm thử đã thực hiện (trung thực về phạm vi)

Ngày thực hiện: 2026-10-12, trong môi trường **không có Internet, không có Maven repository, không có PostgreSQL**.

## Đã chạy thật
| Hạng mục | Cách | Kết quả |
|---|---|---|
| Agent biên dịch | `javac` JDK 21, 27 lớp, Java 17 source level | ✅ không lỗi |
| Agent ↔ server giả (Python) | Handshake HELLO/AUTH (HMAC), REGISTER, HEARTBEAT, METRIC, PROCESS_LIST | ✅ xác thực đúng; metric & 54 process được gửi |
| Lệnh từ Server | LOCK → UNLOCK → VIEW_SCREEN | ✅ ACK `RECEIVED → SUCCESS`; VIEW_SCREEN trên môi trường headless trả `FAILED/UNAVAILABLE` đúng thiết kế |
| Reconnect | Server giả đóng kết nối | ✅ `ERROR → RECONNECTING`, kết nối lại sau ~1s (backoff) và xác thực lại |
| Chế độ giả lập | `simulate.metrics=true`, `spike-after-seconds` | ✅ CPU tăng vọt ~96% đúng lịch |
| Backend: kiểm tra kiểu | Biên dịch toàn bộ 77 lớp với **stub API** của Spring/Jackson (vì không có thư viện thật) | ✅ 0 lỗi (xác nhận tính nhất quán nội bộ của mã, **không** xác nhận API Spring thật) |
| Agent: unit test | 4 test JUnit (JSON, codec, HMAC proof, backoff) chạy bằng runner + stub JUnit | ✅ 4/4 |
| Backend: logic thuần | Chạy trực tiếp `Hashes`, `Rows`, `Check`, `AlertEngine.compare` | ✅ 4/4 (test codec cần Jackson thật nên chưa chạy) |
| Frontend: bundle | esbuild bundle toàn bộ `src/` | ✅ mọi import/export hợp lệ |
| Frontend: trình duyệt | Chromium headless, API giả — xem `frontend-smoke/last-run.txt` | ✅ **64/64** |

## Lỗi thật được phát hiện nhờ kiểm thử (và đã sửa)
1. **Điều khiển từ xa không hoạt động**: payload chuột/phím mang trường `action` ghi đè `action` của giao thức WebSocket → Server sẽ từ chối mọi sự kiện. Sửa: dùng trường `op` ở cả frontend lẫn `ControlService`; client luôn để `action` giao thức thắng payload.
2. **Race trong `CommandService.dispatch`**: nhóm lệnh có thể bị chốt trạng thái trước khi tạo đủ các lệnh con. Sửa: tạo đủ lệnh (pha 1) rồi mới gửi (pha 2).
3. **`ScreenService.subscribe`** có thể báo "ACTIVE" sau khi lệnh đã thất bại ngay. Sửa: kiểm tra lại nhóm đăng ký.

## CHƯA kiểm chứng (cần chạy trên máy có đủ công cụ)
- `mvn package` của backend/agent (tải dependency), chạy Spring thật, kết nối PostgreSQL, chạy các script SQL trên PostgreSQL thật.
- Tích hợp TCP thật giữa backend và Agent (đã kiểm chứng với server giả mô phỏng đúng protocol, nhưng chưa với backend).
- `npm install && npm run build` với `react-router-dom`/`recharts`/Tailwind thật; kiểm tra giao diện hình ảnh; `tsc --noEmit`.
- Chụp màn hình/điều khiển/khóa kiosk/broadcast trên máy có màn hình thật (môi trường test là headless).
- Hiệu năng/độ trễ trên LAN thật.

Nếu bạn gặp lỗi khi chạy, hãy gửi nguyên văn thông báo lỗi để chỉnh tiếp.
