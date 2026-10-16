# Kiến trúc hệ thống

```mermaid
flowchart LR
  subgraph Browser["Trình duyệt (React Dashboard)"]
    UI[Pages / Components]
    WSC[WebSocket client]
    REST[REST client]
  end
  subgraph Server["Central Server (Spring Boot)"]
    API[REST API<br/>AuthInterceptor + RBAC]
    WS[WebSocket handler<br/>JWT lúc bắt tay]
    SVC[Services: command · screen · control<br/>lockdown · broadcast · alert · monitoring]
    TCP[TCP Server :9090<br/>NDJSON protocol]
    DB[(PostgreSQL)]
  end
  subgraph PC["Managed PC"]
    AG[Agent Java<br/>monitor · screen · control<br/>lockdown · broadcast]
  end
  REST -->|/api| API --> SVC
  WSC <-->|/ws| WS --> SVC
  SVC <--> DB
  SVC <--> TCP
  TCP <-->|Agent chủ động kết nối| AG
```

## Các quyết định chính
| Chủ đề | Quyết định | Lý do |
|---|---|---|
| Hướng kết nối | **Agent → Server** (Agent chủ động) | Đi qua NAT/tường lửa của máy trạm, Server không cần biết IP máy |
| Giao thức Agent | TCP, **NDJSON** (một dòng JSON/message), giới hạn 8 MiB/dòng | Đơn giản, dễ gỡ lỗi, đủ cho frame JPEG base64 |
| Xác thực Agent | Challenge–response: `HMAC-SHA256(SHA-256(secret), nonce)` | Secret không đi qua mạng; chống replay nhờ nonce mỗi kết nối + kiểm tra timestamp |
| Dashboard realtime | WebSocket, sự kiện lọc theo quyền thiết bị | Đẩy trạng thái/metric/frame không cần polling |
| Dữ liệu | PostgreSQL + `JdbcTemplate` | Truy vấn rõ ràng, ít "ma thuật" ORM |
| Command | Mọi lệnh thuộc một `command_group`; ACK từ Agent quyết định kết quả | Báo cáo chính xác SUCCESS/PARTIAL_SUCCESS/FAILED/TIMEOUT |
| Decoupling | Spring `ApplicationEvent` (`CommandCompleted`, `DeviceOnline/Offline`) | `lockdown`, `control`, `screen`, `alert` không phụ thuộc vòng vào nhau |
| Lockdown | Agent tự hiển thị màn hình khóa kiểu kiosk (Swing), **fail-safe** | Không can thiệp cơ chế bảo mật OS; không "khóa vĩnh viễn" khi mất mạng |

## Luồng: xem màn hình (Remote View)
```mermaid
sequenceDiagram
  participant B as Browser
  participant S as Server
  participant A as Agent
  B->>S: WS SUBSCRIBE_SCREEN {deviceId, mode}
  S->>S: kiểm tra can_view_screen (PermissionService)
  S->>A: VIEW_SCREEN {mode, fps, width} (command có commandId)
  A-->>S: ACK RECEIVED → SUCCESS
  loop mỗi frame
    A->>S: SCREEN_FRAME (JPEG base64)
    S->>B: WS SCREEN_FRAME (chỉ người đang xem; bỏ frame nếu client chậm)
  end
  B->>S: UNSUBSCRIBE_SCREEN (hoặc đóng WebSocket)
  S->>A: STOP_VIEW (khi không còn ai xem)
```

## Luồng: Lock All
```mermaid
sequenceDiagram
  participant B as Admin Browser
  participant S as Server
  participant A as Agents (N máy)
  B->>S: POST /api/admin/lockdown/lock {scope:ALL}
  S->>S: tạo command_group + N commands (CREATED→AUTHORIZED)
  par từng máy
    S->>A: LOCK {commandId}
    A-->>S: ACK RECEIVED → SUCCESS|FAILED
  end
  S->>S: máy offline → FAILED(DEVICE_OFFLINE); quá hạn → TIMEOUT
  S->>S: chốt trạng thái nhóm (SUCCESS | PARTIAL_SUCCESS | FAILED | TIMEOUT) + audit
  S-->>B: WS COMMAND_RESULT (nhóm) · DEVICE_UPDATED (locked=true)
```

## Triển khai
- **Cục bộ**: PostgreSQL + `java -jar lcms-server.jar` + `npm run dev` (hoặc `dist/` qua nginx) + Agent trên các máy.
- **Docker Compose**: `postgres` + `backend` + `frontend(nginx, proxy /api & /ws)`; profile `agents` thêm 5 Agent demo headless.
- Cổng: Dashboard 8081 (compose) hoặc 5173 (dev) · REST/WS 8080 · **TCP Agent 9090** (mở trên tường lửa máy chủ).
