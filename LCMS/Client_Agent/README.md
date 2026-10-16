# Agent

Java 17 thuần (không thư viện ngoài). Kết nối **chủ động** tới Server qua TCP (NDJSON), xác thực challenge–response, gửi heartbeat/metric/process,
thực thi LOCK/UNLOCK, VIEW_SCREEN, CONTROL, BROADCAST. Giao thức: `../protocol`.

```bash
mvn package                                   # → target/lcms-agent.jar
java -Dlcms.server.host=192.168.1.10 -Dlcms.agent.device-code=PC-01 \
     -Dlcms.agent.agent-id=agent-PC-01 -Dlcms.agent.secret=lcms-secret-PC-01 -jar target/lcms-agent.jar
```
Cấu hình qua `application.yml`, `-Dlcms.*` hoặc biến `LCMS_*` (vd. `LCMS_SERVER_HOST`, `LCMS_AGENT_SECRET`).
`ui.mode=window` cho demo trên cùng máy Dashboard; `simulate.metrics=true` để giả lập số liệu.
Thử Agent độc lập (không cần backend): `python3 ../scripts/setup/mock_server.py` rồi chạy Agent.
Fail-safe: máy tự mở khóa nếu mất Server quá `failsafeSeconds` hoặc khóa quá `maxLockMinutes` (do Server cấu hình).
