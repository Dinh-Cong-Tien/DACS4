# Message format

## Framing
Mỗi message là **một dòng JSON UTF-8** kết thúc bằng `\n` (NDJSON). Không được chứa ký tự xuống dòng thô bên trong JSON (đã được escape thành `\n`).
Kích thước tối đa mỗi dòng: **8 MiB** (đủ cho 1 frame JPEG base64). Vượt quá → Server đóng kết nối.

## Envelope
```json
{
  "type": "HEARTBEAT",
  "messageId": "b6f0c9a2-...",
  "timestamp": "2026-10-06T08:15:30.123Z",
  "deviceId": "PC-01",
  "commandId": null,
  "payload": { }
}
```
| Field | Bắt buộc | Mô tả |
|---|---|---|
| `type` | ✔ | Một trong các type ở `message-types.md` |
| `messageId` | ✔ | UUID duy nhất cho mỗi message |
| `timestamp` | ✔ | ISO-8601 UTC. Server từ chối message lệch giờ quá 5 phút (chống replay) |
| `deviceId` | ✔ | `device_code` của máy (ví dụ `PC-01`) |
| `commandId` | khi liên quan command | Server → Agent: định danh command. Agent → Server: ACK trả lời command đó |
| `payload` | ✔ | Object, có thể rỗng |

## Xác thực Agent (challenge–response)
Secret không bao giờ đi qua mạng.
```
credentialHash = SHA-256(secret)               (hex thường; Server lưu giá trị này trong agents.credential_hash)
proof          = HMAC-SHA256(key = credentialHash, data = nonce)   (hex thường)
```
`nonce` do Server sinh ngẫu nhiên cho mỗi kết nối (HELLO của Server).
Sai proof → `AUTH_RESPONSE{success:false}` rồi đóng kết nối.

## Quy ước dữ liệu
* Phần trăm: số thực 0–100. Dung lượng: bytes. Tốc độ mạng: bytes/giây.
* Tọa độ chuột: chuẩn hóa `0.0–1.0` theo kích thước màn hình Agent.
* Ảnh: JPEG base64 (không có tiền tố `data:`).
