# SPECIFICATION: CENTRAL SERVER (JAVA 17 + SPRING BOOT 3.x) – v1.1

> **Mục tiêu:** Quản trị tập trung, xử lý kết nối Socket đa luồng, chuyển tiếp WebSocket, bảo mật và chấm điểm thi.

---

## 0. CẤU TRÚC & CẤU HÌNH

### Package
```
vn.edu.vku.labmaster
├── config/        WebSocketConfig, SecurityConfig, JwtProperties, TcpProperties
├── controller/    AuthController, RoomController, ComputerController, ExamController, BroadcastController, AuditController,
│                  AlertController, CommandHistoryController (v1.3), RoomFeatureController, ScheduleController (v1.6)
├── service/       AuthService, ComputerService, CommandService, ExamService, ExamScoringService, ExamValidator,
│                  AuditService, MetricService, StateRestorer, RemoteSessionManager, BroadcastService, ThumbnailService,
│                  WakeOnLanService, MetricHistoryService, AlertService + AlertTracker (v1.3),
│                  ShowcaseState, LayoutService, ScheduleService + ScheduleCalc, ClassSessionService,
│                  AppPolicyService + PerKeyRateLimiter (v1.6, Mục 9)
├── repository/    *Repository (Spring Data JPA)
├── entity/        User, ComputerRoom, Computer, SystemMetric, Exam, ExamSubmission, ExamViolation, AuditLog,
│                  AlertRule, ResourceAlert (+ enum AlertMetric, AlertStatus) (v1.3),
│                  Schedule, ClassSession, AttendanceRecord, AppPolicy, AppBlockEvent (+ enum ScheduleAction,
│                  AppPolicyMode, AppBlockAction) (v1.6)
├── dto/           Request/Response DTO (không trả Entity trực tiếp ra REST)
├── security/      JwtService, JwtAuthFilter, StompAuthInterceptor
├── tcp/           TcpServerService, ClientSession, SessionRegistry, PacketDecoder, PacketEncoder, PacketDispatcher,
│                  Opcode, PendingRequests, OfflineScanner, DiscoveryResponder + DiscoveryProtocol + DiscoveryRateLimiter (v1.3, UDP)
│   └── handler/   HandshakeHandler, HeartbeatHandler, MetricHandler, RemoteDesktopHandler, ThumbnailHandler, ExamHandler, ProcessHandler,
│                  AppBlockedHandler (v1.6, 0x0061)
├── scheduler/     MetricRetentionJob, ExamTimerService
└── websocket/     RemoteInputController (@MessageMapping), WsEventListener, ComputerStatusPublisher
```

### `application.yml` (khung bắt buộc)
```yaml
spring:
  config:
    import: optional:file:../.env[.properties]   # Spring KHÔNG tự đọc .env
  datasource:
    url: jdbc:postgresql://${DB_HOST:localhost}:${DB_PORT:5432}/${DB_NAME:hybrid_labmaster}
    username: ${DB_USER:labmaster}
    password: ${DB_PASSWORD:labmaster_secret}
  jpa:
    hibernate.ddl-auto: validate
    open-in-view: false
  sql.init.mode: never
server:
  port: ${SERVER_HTTP_PORT:8080}
labmaster:
  tcp:
    port: ${SERVER_TCP_PORT:8888}
    max-clients: ${TCP_MAX_CLIENTS:100}
    max-payload-bytes: ${TCP_MAX_PAYLOAD_BYTES:8388608}
  agent-secret: ${AGENT_HANDSHAKE_SECRET}
  discovery-port: ${SERVER_DISCOVERY_PORT:8889}   # v1.3 – UDP tự tìm Server (docs/01 Mục 8)
  default-room-id: ${DEFAULT_ROOM_ID:1}
  multicast:
    group: ${MULTICAST_GROUP_IP:239.255.42.99}
    port: ${MULTICAST_PORT:5005}
  jwt:
    secret: ${JWT_SECRET}
    expiration-hours: ${JWT_EXPIRATION_HOURS:24}
  # timezone: Asia/Ho_Chi_Minh   # v1.6 – giờ của lịch hẹn giờ (tùy chọn, mặc định Asia/Ho_Chi_Minh)
```
Chạy từ thư mục `server/` (`./mvnw spring-boot:run`) để đường dẫn `../.env` đúng. Cần `@EnableScheduling` và `@EnableAsync` trên lớp chính.

---

## 1. MÁY CHỦ TCP ĐA LUỒNG
- Khởi động trong `ApplicationRunner` trên **một thread riêng** (không chặn thread khởi động Spring). Log: `TCP Server listening on port 8888`.
- `ServerSocket` bind `0.0.0.0:8888`. Vòng `accept()` chỉ nhận socket rồi giao cho worker pool.
- **Worker pool phải có giới hạn thật** (⚠️ `Executors.newFixedThreadPool` có hàng đợi KHÔNG giới hạn → kết nối thứ 101 nằm chờ im lặng, không bao giờ bị từ chối):
  ```java
  ThreadPoolExecutor pool = new ThreadPoolExecutor(
      maxClients, maxClients, 0L, TimeUnit.MILLISECONDS,
      new SynchronousQueue<>(), new ThreadPoolExecutor.AbortPolicy());
  try {
      pool.execute(() -> handleClient(socket));
  } catch (RejectedExecutionException full) {
      // chạy ngay trên thread accept, tối đa ~1s
      socket.setSoTimeout(1000);                 // chỉ giới hạn ĐỌC
      readAndDiscardOnePacket(socket);           // đọc bỏ HANDSHAKE_REQ (payload > 64KB / timeout / lỗi → bỏ qua)
      write(socket, HANDSHAKE_RESP, {"accepted":false,"reason":"SERVER_FULL"}); // ~60 byte, vừa buffer gửi của OS → không chặn
      socket.shutdownOutput();                   // FIN thay vì RST
      socket.close();
  }
  ```
  `maxClients` mặc định 100 (≥ 60 yêu cầu). Phải đọc bỏ `HANDSHAKE_REQ` trước khi đóng: đóng socket khi còn dữ liệu chưa đọc khiến TCP gửi **RST**, và trên Windows client có thể nhận `WSAECONNRESET` mà mất luôn gói `SERVER_FULL`.
- Mỗi socket: `setTcpNoDelay(true)`, `setKeepAlive(true)`, `setSoTimeout(5000)` **chỉ trong lúc chờ Handshake**, sau đó `setSoTimeout(0)` (việc phát hiện mất kết nối do `OfflineScanner` đảm nhiệm).
- `@PreDestroy`: đóng `ServerSocket`, đóng mọi session, `shutdownNow()` pool.

### `SessionRegistry`
```java
ConcurrentHashMap<String, ClientSession> byMac;      // key = MAC
ConcurrentHashMap<Integer, ClientSession> byComputerId;
```
- `ClientSession`: `socket`, `computerId`, `mac`, `roomId`, `volatile Instant lastSeen`, `send(opcode, payload)` **synchronized** (ghi header + payload trong một lần khóa, rồi `flush()`), `close()` idempotent và **không lấy khóa ghi** (đóng socket sẽ giải phóng thread đang kẹt trong `write`).
- Cùng MAC handshake lại → đánh dấu session cũ `replaced = true`, `byMac.put(mac, newSession)` / `byComputerId.put(id, newSession)`, rồi đóng session cũ.
- **Dọn session luôn dùng `remove(key, thisSession)`** (xóa có điều kiện). Chỉ khi session đang dọn **vẫn là session đã đăng ký** (không `replaced`) mới: đặt `OFFLINE`, ghi `AGENT_DISCONNECTED`, đẩy status. **Giữ** danh sách người xem remote (gắn với Admin, không gắn với kết nối Agent) để `StateRestorer` gửi lại `START_REMOTE` khi máy kết nối lại. Nếu không, worker cũ gặp EOF sau khi máy đã kết nối lại sẽ xóa nhầm session mới → máy thành "bóng ma" (Agent vẫn nhận PONG nhưng Dashboard báo OFFLINE).

### `OfflineScanner` – `@Scheduled(fixedRate = 2000)`
- Session có `now - lastSeen > 10s` → đóng socket (không cần lock), xóa khỏi registry (có điều kiện, như trên), rồi **trong lock của phòng** (`RoomLocks`, Mục 5): **đọc `status` hiện tại trước**, `computers.status = OFFLINE`, đẩy `/topic/computers/status`. Nhờ ghi OFFLINE trong lock của phòng nên không chạy xen với `start()` đang đặt `IN_EXAM`. **Trong lock, trước khi ghi:** nếu registry đã có session mới cho `computerId` này (máy vừa kết nối lại) → bỏ qua: không ghi `OFFLINE`, không ghi vi phạm, không đẩy status.
- Nếu status vừa đọc là `IN_EXAM` và máy chưa nộp bài → ghi `exam_violations { AGENT_DISCONNECTED }` + đẩy alert. (Máy kết nối lại được `StateRestorer` đặt lại `IN_EXAM`, nên **mỗi** lần mất kết nối trong ca thi đều được ghi.)
- Khi worker thread bắt `IOException`/EOF → xử lý y hệt (không đợi scanner). Dùng cờ `closed` trong `ClientSession` để chỉ xử lý 1 lần.
- **Không** xóa `lock_requested` khi máy offline.

### Khởi động Server
Chạy **tuần tự trong `TcpServerService`, TRƯỚC khi `ServerSocket.bind`** (Agent thử lại mỗi 3s nên sẽ kết nối lại chỉ vài ms sau khi cổng mở; nếu reset chạy sau thì sẽ ghi đè `IN_EXAM`/`LOCKED` vừa được `StateRestorer` đặt):
1. Đặt mọi máy về `status = OFFLINE` (trạng thái hiện tại đã cũ). **Giữ nguyên** `lock_requested` / `lock_message` (ý định của giáo viên).
2. `ExamTimerService.rescheduleActiveExams()` (xem Mục 5).
3. Bind cổng 8888, bắt đầu `accept()`.

Ngoài ra (v1.3):
- `AlertService` (`@PostConstruct`, chạy **trước** mọi `ApplicationRunner` nên trước khi TCP nhận Agent): mọi `resource_alerts` còn `OPEN` → `RESOLVED` (`resolved_at = now`) vì trạng thái theo dõi trong bộ nhớ đã mất; nạp cache `alert_rules`. Lỗi DB chỉ ghi log.
- `ClassSessionService` (v1.6, `@PostConstruct`, trước khi TCP nhận Agent): mọi interval điểm danh còn mở (`connected_since != NULL`) của lần chạy trước → đóng ở `last_seen` (không cộng thời gian Server tắt). Buổi học đang mở vẫn mở.
- `DiscoveryResponder` (`ApplicationRunner`): mở UDP `discovery-port` (mặc định 8889) trên `0.0.0.0`, 1 luồng daemon `lm-discovery`. Cổng bận, cổng ngoài 0–65535 hoặc `AGENT_HANDSHAKE_SECRET` trống → WARN, không mở discovery, Server vẫn chạy. Định dạng, HMAC `proof`, giới hạn 20 phản hồi/giây/IP: `docs/01` Mục 8. Dừng (`@PreDestroy`) → đóng socket.

---

## 2. GIẢI MÃ & ĐIỀU PHỐI GÓI
- `PacketDecoder` theo `docs/01` Mục 6 (`DataInputStream.readFully`, kiểm Magic, kiểm giới hạn length **trước** khi cấp phát mảng).
- Dispatch theo opcode → handler. Handler **không được chặn lâu** thread đọc: thao tác DB nặng / gửi STOMP chạy đồng bộ nhưng nhanh; tuyệt đối không `Thread.sleep` trong handler.
- Gói hợp lệ bất kỳ → `session.lastSeen = now`.

| Handler | Opcode nhận | Hành động |
| :--- | :--- | :--- |
| `HandshakeHandler` | `0x0004` | Kiểm token (so sánh hằng thời gian `MessageDigest.isEqual`), upsert `computers` theo MAC (tên, IP từ socket, specs, version; `room_id` chỉ gán khi đăng ký lần đầu, phòng không tồn tại → mặc định), rồi **trong lock của phòng**: đăng ký session, gửi `HANDSHAKE_RESP`, gọi `StateRestorer` (để `START_EXAM` của `start()` chạy song song không đến trước `HANDSHAKE_RESP`) (`docs/01` Mục 4 – quyết định status `IN_EXAM`/`LOCKED`/`ONLINE`), đẩy status |
| `HeartbeatHandler` | `0x0001` | Gửi `PONG`, cập nhật `last_heartbeat` (ghi DB tối đa 1 lần / 10s / máy) |
| `MetricHandler` | `0x0003` | Lưu bản mới nhất vào bộ nhớ, đẩy `/topic/computers/metrics`, ghi DB mỗi 30s / máy, gọi `AlertService.onMetrics` (v1.3 – Mục 7) |
| `RemoteDesktopHandler` | `0x0012` | Base64 → `/topic/remote/{computerId}` (bỏ qua nếu không còn người xem) |
| `ThumbnailHandler` | `0x0016` | (v1.2) `ThumbnailService.onFrame`: ≤ 64 KB và phòng đang có người mở lưới giám sát → giữ ảnh mới nhất của máy (bộ nhớ, 1 ảnh/máy) + Base64 → `/topic/rooms/{roomId}/thumbnails`. Người xem theo `clientId` (mỗi client 1 phòng); phòng 0→1 người xem gửi `START_THUMBNAILS`, về 0 gửi `STOP_THUMBNAILS` và xóa ảnh của phòng; STOMP ngắt → bỏ lượt xem; máy mất kết nối → xóa ảnh của máy (`docs/03` Mục 2.7) |
| `ProcessHandler` | `0x0041`, `0x0043` | Hoàn tất `CompletableFuture` trong `PendingRequests` theo `requestId` |
| `ExamHandler` | `0x0021`, `0x0022` | Kiểm `examId` tồn tại, `status ∈ {ACTIVE, ENDING}` và `exam.room_id == session.roomId` (sai → vi phạm: WARN + bỏ qua; bài nộp: `EXAM_NOT_ACTIVE`). Ghi vi phạm + alert; chấm điểm + trả `EXAM_RESULT`. Mọi exception được bắt trong handler, không làm chết thread đọc |

### `PendingRequests` (yêu cầu – phản hồi qua TCP)
`ConcurrentHashMap<String, CompletableFuture<JsonNode>>`; `requestId` = UUID rút gọn; REST chờ `future.get(5, SECONDS)` → hết giờ 504; luôn `remove(requestId)` trong `finally`.

---

## 3. CHUYỂN TIẾP WEBSOCKET
- `SimpMessagingTemplate.convertAndSend(...)` theo bảng topic trong `docs/03` Mục 6 – **chỉ** gọi trong `ComputerStatusPublisher` (v1.5: `send(destination, roomId, payload)` gắn header `lm-room-id`; test `SingleStompPublisherTest` quét mã nguồn, lớp khác gọi `convertAndSend` / dùng `SimpMessagingTemplate` → FAIL). Xem Mục 8.
- `WebSocketConfig`: endpoint `/ws-lab` (không SockJS), `setAllowedOriginPatterns("*")`, giới hạn kích thước như `docs/03`, `StompAuthInterceptor` kiểm JWT ở frame CONNECT.
- **Scheduler:** `@EnableWebSocketMessageBroker` tự tạo bean `messageBrokerTaskScheduler`, khiến Spring Boot **không** tạo `taskScheduler` mặc định. Định nghĩa **đúng 1** bean `@Primary ThreadPoolTaskScheduler taskScheduler` (poolSize 4, prefix `lm-sched-`) và dùng chung cho heartbeat STOMP (`setHeartbeatValue(10000,10000).setTaskScheduler(taskScheduler)`), `@Scheduled` và `ExamTimerService`. Không tạo thêm `ThreadPoolTaskScheduler` thứ hai (lỗi `NoUniqueBeanDefinitionException`).
- `RemoteInputController`: `@MessageMapping("/remote/{computerId}/input")` → (v1.5) user của session được phân công phòng hiện tại của máy **và** `clientId` của session đang mở phiên Remote với máy đó dưới cùng user (`RemoteSessionManager.viewerUser`) → gửi nguyên văn JSON qua TCP `0x0013`; sai → bỏ + WARN.
- `StompAuthInterceptor` đọc `clientId` ngay ở frame `CONNECT` (`accessor.getFirstNativeHeader("clientId")` – **không** đọc trong `SessionConnectedEvent`, vì message của sự kiện đó là CONNECT_ACK, không có header gốc), lưu vào `accessor.getSessionAttributes()`; thiếu `clientId` → từ chối CONNECT.
- `WsEventListener`: giữ `clientSessions: clientId → stompSessionId` mới nhất (ghi khi CONNECT). `SessionDisconnectEvent` chỉ dọn khi `clientSessions.remove(clientId, sessionId)` trả `true` (session đang ngắt vẫn là session mới nhất – sự kiện ngắt muộn của session cũ sau khi Admin đã nối lại không được xóa người xem vừa đăng ký lại); khi đó → xóa `clientId` đó khỏi mọi phiên remote (người xem tính theo `clientId`, đúng `docs/03` Mục 2.6) Nếu `clientId` đó là **chủ buổi phát bài giảng** → hẹn 30s; trong 30s không có STOMP `CONNECT` nào mang cùng `clientId` (Admin App bị tắt/crash) → Server tự dừng: gửi `BROADCAST_STOP`, đẩy `/topic/broadcast` `active=false`, audit `BROADCAST_STOP` (`details = 'AUTO'`), xóa chủ. Nối lại trong 30s → hủy hẹn, Admin gọi lại `start` như bình thường.

---

## 4. BẢO MẬT REST
- Spring Security stateless, `JwtAuthFilter` trước `UsernamePasswordAuthenticationFilter`, `BCryptPasswordEncoder`.
- Permit: `POST /api/v1/auth/login`, `/ws-lab/**` (WebSocket tự xác thực ở STOMP CONNECT), `/error` (nếu không, lỗi chưa bắt sẽ bị trả nhầm 401 thay vì 404/500). Còn lại: authenticated + `@PreAuthorize` theo bảng quyền `docs/03`.
- v1.5: endpoint có ký hiệu `ROOM` gọi `RoomAccessService.requireRoom / requireComputer / requireComputers / requireExam` **đầu tiên** trong controller (hoặc trong service, trước mọi tác dụng phụ) – Mục 8.
- CSRF tắt (API stateless). CORS theo `docs/03` Mục 0.
- `@RestControllerAdvice` trả định dạng lỗi chuẩn `docs/03`.

---

## 5. DỊCH VỤ THI (ZERO-KNOWLEDGE)
- **Tạo đề:** kiểm tra hợp lệ theo `docs/02` Mục 4.
- **Xáo đề theo từng máy (`ExamShuffler`, bật mặc định – `EXAM_SHUFFLE=true`):**
  - Máy ngồi cạnh nhau thấy **thứ tự câu hỏi và thứ tự phương án khác nhau**.
  - Thuật toán: **Fisher–Yates** (O(n), mọi hoán vị đồng xác suất) với `SplittableRandom`. Seed **tất định** = SplitMix64(`examId`, `computerId`) cho thứ tự câu, và trộn thêm `questionId` cho thứ tự phương án.
  - Không lưu hoán vị: Agent kết nối lại hay Server khởi động lại vẫn ra đúng thứ tự cũ, nên đáp án đang chọn trong `ExamSession` vẫn khớp.
  - Phương án được gắn lại chữ cái theo vị trí hiển thị (`"A. ..."`, `"B. ..."`), nên Agent không cần biết có xáo.
  - Khi nhận `SUBMIT_EXAM`, Server tính lại hoán vị và đổi chữ cái hiển thị về **chữ cái gốc** trước khi chấm và lưu `answers_payload`. Giáo viên luôn thấy đáp án theo đề gốc.
  - Zero-Knowledge không đổi: payload vẫn chỉ có `id`, `question`, `options`.
- **Phát đề:** dựng DTO `ExamQuestionPublic { id, question, options }` bằng **whitelist** (tạo object mới, chỉ copy 3 trường) – KHÔNG dùng cách "xóa trường `correctAnswer`" khỏi JSON gốc. Có unit test khẳng định chuỗi JSON gửi đi không chứa `correctAnswer`.
- **Bắt đầu / kết thúc:** theo `docs/03` Mục 4.4, 4.5.
- **Tuần tự theo phòng (`RoomLocks`):** mỗi `roomId` một `ReentrantLock` (`ConcurrentHashMap.computeIfAbsent`). Các thao tác đổi trạng thái máy của một phòng đều chạy **trong lock của phòng**: `StateRestorer.restore`, `ExamService.start` (đổi trạng thái + gửi đề), `end` (cả pha `FINISHED`), xử lý `SUBMIT_EXAM` (đổi máy về `ONLINE`/`LOCKED`), lệnh khóa/mở khóa, broadcast start/stop, ghi `OFFLINE` khi mất kết nối. Lệnh nhắm nhiều phòng → nhóm theo `roomId`, lấy **lần lượt từng** lock, không bao giờ giữ 2 lock phòng cùng lúc. Trong lock: gửi TCP thất bại hoặc session đã đóng → **không** đổi `status` của máy đó (để không có máy offline mà hiện `IN_EXAM`/`LOCKED`). `socket.write` không có timeout nên một máy treo có thể giữ lock tới khi `OfflineScanner` đóng socket (≤ ~12s) – chấp nhận được nhờ quy tắc trên; không gọi việc chậm khác (HTTP, sleep) trong lock. `start` = lấy lock → gọi bean riêng `ExamStateTx` (`@Transactional`, tách bean để tránh self-invocation) đổi `DRAFT → ACTIVE` và **commit** → rồi mới gửi `START_EXAM` + đặt `IN_EXAM` → nhả lock. **Không gửi TCP bên trong transaction.** Nhờ vậy máy vừa handshake luôn rơi vào một trong hai: `StateRestorer` chạy trước (đọc `DRAFT` → `ONLINE`, sau đó `start` gửi đề) hoặc chạy sau (đọc `ACTIVE` → gửi `START_EXAM`); không bao giờ bị ghi đè `ONLINE` sau `IN_EXAM`.
- **Đẩy trạng thái ca thi:** mỗi lần đổi `ACTIVE`/`ENDING`/`FINISHED` → `/topic/exams/{id}/status` (`docs/03` Mục 6).
- **Hẹn giờ tự kết thúc (`ExamTimerService`):** `deadline = started_at + duration_minutes + 30s`; đặt bằng `TaskScheduler.schedule(task, deadline)` và giữ `ScheduledFuture` theo `examId` (hủy nếu giáo viên bấm Kết thúc sớm). Hẹn giờ nằm trong bộ nhớ nên **khi Server khởi động phải đặt lại cho mọi ca `ACTIVE`**:
  - `deadline` đã qua → gọi `end()` ngay (`ACTIVE` → `ENDING`; máy kết nối lại trong 10s nhận `END_EXAM` qua `StateRestorer` và tự nộp).
  - Ca đang `ENDING` (Server tắt giữa 10s chờ) → hẹn `FINISHED` sau 10s kể từ lúc khởi động.
  - `deadline` chưa tới → đặt lại hẹn giờ đúng `deadline` (ca thi tiếp tục, Agent kết nối lại sẽ nhận `START_EXAM` với `remainingSeconds` đúng).
- Thao tác kết thúc phải **idempotent** (bấm tay + hẹn giờ cùng lúc chỉ kết thúc 1 lần): cổng là `UPDATE exams SET status='ENDING' WHERE id=? AND status='ACTIVE'` (kiểm số dòng); sau 10s mới `ENDING` → `FINISHED` (xem `docs/03` Mục 4.5). **Không** chuyển thẳng `FINISHED` ở bước đầu – bài tự nộp do `END_EXAM` sẽ bị từ chối hết.
- Khi ca thi kết thúc, máy nào có `lock_requested = true` sẽ được khóa lại (gửi `LOCK_MACHINE`) thay vì về `ONLINE`.
- **Chấm điểm:** công thức `docs/02` Mục 5 (chấm theo câu của đề, mỗi `questionId` lấy câu trả lời đầu tiên).
- **Chống nộp trùng:** kiểm `existsByExamIdAndComputerId` **trước** khi lưu → `DUPLICATE`. Lưu trong `@Transactional`; nếu vẫn đụng ràng buộc `uq_submission_exam_computer` (2 gói nộp đồng thời) thì bắt exception **ở lớp gọi, bên ngoài** phương thức `@Transactional` (bắt bên trong sẽ gây `UnexpectedRollbackException`) và chỉ map đúng tên ràng buộc đó sang `DUPLICATE`; lỗi dữ liệu khác → log ERROR (không báo nhầm là `DUPLICATE`) **nhưng vẫn trả** `EXAM_RESULT {status: "EXAM_NOT_ACTIVE"}` để Agent không kẹt trong Kiosk. Trước khi lưu: trim và cắt `studentCode` ≤ 20, `studentName` ≤ 100 ký tự (Server không tin dữ liệu từ Agent).
- Sau khi lưu: đẩy `/topic/exams/{id}/submissions` (payload đúng `docs/03` Mục 6), đổi máy về `ONLINE` – hoặc `LOCKED` + gửi `LOCK_MACHINE` nếu `lock_requested = true`.

---

## 6. NHẬT KÝ KIỂM TOÁN
`AuditService.log(userId, computerId, action, details)` – danh sách `action` cố định: `LOGIN`, `LOCK_SCREEN`, `UNLOCK_SCREEN`, `REBOOT`, `SHUTDOWN`, `SEND_MESSAGE` (v1.2), `WAKE_ON_LAN`, `CHANGE_PASSWORD`, `UPDATE_ALERT_RULE`, `ACK_ALERT` (v1.3), `KILL_PROCESS`, `REMOTE_START`, `REMOTE_STOP`, `CREATE_EXAM`, `START_EXAM`, `END_EXAM`, `BROADCAST_START`, `BROADCAST_STOP`; quản trị (`docs/03` Mục 7): `CREATE_USER`, `UPDATE_USER`, `DELETE_USER`, `CREATE_ROOM`, `UPDATE_ROOM`, `DELETE_ROOM`, `MOVE_COMPUTER`, `DELETE_COMPUTER`; v1.5: `ASSIGN_ROOMS` (`"user=teacher rooms=[1,2]"`), `THUMBNAILS_START` / `THUMBNAILS_STOP` (`"roomId=1"` – 1 dòng khi user **bắt đầu / thôi** xem lưới, không theo frame, user mở 2 cửa sổ cùng phòng không ghi lặp), `ROOM_ACCESS_DENIED` (REST trả `403 ROOM_FORBIDDEN`; tối đa 1 dòng / user / phút, log WARN mỗi lần). `REMOTE_START` / `REMOTE_STOP` (v1.5) ghi cho **mỗi** người xem (trước đây chỉ người đầu/cuối). Thu hồi quyền dừng phiên → `REMOTE_STOP` / `THUMBNAILS_STOP` / `BROADCAST_STOP` với `details` chứa `REVOKED`. Hẹn giờ tự kết thúc ghi `END_EXAM` với `user_id = NULL`, `details = 'AUTO'`.
v1.6: `UPDATE_LAYOUT` (`roomId=1, 5x8, seats=N`), `APP_POLICY` (`roomId=1, mode=BLACKLIST, n=6`), `SESSION_START` (`roomId=…, sessionId=…, title=…`), `SESSION_END` (`roomId=…, sessionId=…` – tự kết thúc sau 12h thêm `AUTO`, `user_id = NULL`), `CREATE_SCHEDULE` / `UPDATE_SCHEDULE` / `DELETE_SCHEDULE`, `SCHEDULE_RUN` (`roomId=…, schedule=#id, action=…, result=…`); lệnh do lịch chạy ghi action của lệnh như thường với `user_id = created_by` (hoặc người bấm "Chạy ngay") và details thêm `schedule=#id`. `BROADCAST_START` thêm `source=<tên máy>` khi chiếu màn hình sinh viên; `START_EXAM`/`END_EXAM` (tay) thêm `roomId=…`. Thao tác cấp phòng ghi `roomId=<id>` trong details để báo cáo buổi học lọc được (`docs/03` Mục 11.1).

---

## 7. TÍNH NĂNG "CHẠY THẬT" (v1.3)

### 7.1 Wake-on-LAN – `WakeOnLanService`
- `CommandService.dispatch` nhận `command = "WAKE_ON_LAN"` (ANY) → nhánh riêng, không lấy lock phòng (không đổi trạng thái máy).
- Máy không có phiên TCP (`SessionRegistry.isOnline == false`) → `wake(mac, room.ipSubnet)`: magic packet 102 byte (6 × `0xFF` + 16 × MAC) qua `DatagramSocket` với `setBroadcast(true)` tới `255.255.255.255`, directed broadcast của subnet phòng (`192.168.1.0/24` → `192.168.1.255`; prefix ngoài 1–30 hoặc sai định dạng → bỏ qua) và broadcast của từng card IPv4 đang bật của Server (`NetworkInterface`, cache 60s – Windows chỉ gửi `255.255.255.255` ra một card), bỏ trùng, mỗi đích cổng 9 và 7. Máy online → `skippedOnline`. Audit `WAKE_ON_LAN` / máy. REST: `docs/03` Mục 2.3.

### 7.2 Lịch sử hiệu năng – `MetricHistoryService`
- `range` (`1h|6h|24h|7d`) → bucket 30/120/300/1800 s; query native `date_bin(make_interval(secs => bucket), recorded_at, TIMESTAMP '2000-01-01')`, `GROUP BY` bucket, `ROUND(AVG/MAX, 1)`. Kiểm `range` trước (400), rồi máy (404). REST: `docs/03` Mục 2.8.

### 7.3 Cảnh báo tài nguyên – `AlertService` + `AlertTracker`
- `MetricService.record` (mỗi `METRICS_REPORT` 2s) gọi `AlertService.onMetrics(computerId, cpu, ram, disk, sessionAlive)`. Quy tắc (`alert_rules`) được cache trong bộ nhớ, nạp lại khi ADMIN `PUT`; cache được đọc **bên trong** khóa (xem Đồng bộ).
- **Gói metrics đến trễ của phiên đã chết:** `OfflineScanner` có thể dọn phiên (đóng socket → `onDisconnect`) trong lúc luồng đọc của chính phiên đó còn đang xử lý một `METRICS_REPORT`. `MetricService` bỏ qua gói của phiên đã `isClosed()`, và `AlertService` kiểm tra lại `sessionAlive` **trong khóa** – vì `onDisconnect` đóng phiên trước rồi mới lấy khóa, mẫu trễ không thể mở cảnh báo (DISK duration 0 mở ngay) cho máy đã OFFLINE (cảnh báo đó sẽ OPEN mãi).
- `AlertTracker` = máy trạng thái thuần bộ nhớ theo (máy, chỉ số), test bằng đồng hồ giả:
  - giá trị ≥ ngưỡng → ghi `exceedSince` (lần đầu); `now − exceedSince ≥ duration` và chưa có cảnh báo `OPEN` → **mở**: `INSERT resource_alerts` (`peak = giá trị hiện tại`, `threshold` = ngưỡng lúc đó), đẩy `/topic/alerts` `OPENED`.
  - đang `OPEN` → cập nhật đỉnh trong bộ nhớ.
  - giá trị < ngưỡng − **5** (hysteresis – tránh bật/tắt liên tục khi dao động quanh ngưỡng) → xóa `exceedSince`; đang `OPEN` → **đóng**: `UPDATE ... SET status='RESOLVED', resolved_at=now, peak=max(peak)` `WHERE id=? AND status='OPEN'`, đẩy `RESOLVED`.
  - chưa `OPEN` và giá trị < ngưỡng (kể cả trong dải [ngưỡng − 5, ngưỡng)) → xóa `exceedSince`: cảnh báo chỉ mở khi vượt ngưỡng **liên tục** đủ `duration`.
  - đang `OPEN` và giá trị trong dải [ngưỡng − 5, ngưỡng) → vẫn `OPEN` (hysteresis chỉ áp dụng khi đóng).
- Máy mất kết nối (`ComputerService.onDisconnect`) → đóng mọi cảnh báo `OPEN` của máy, xóa trạng thái (kết nối lại thì đếm lại từ đầu). Tắt quy tắc → đóng mọi `OPEN` của chỉ số đó (cả trong bộ nhớ lẫn DB).
- Đồng bộ: mọi thao tác tracker + ghi DB chạy trong **1 khóa** của `AlertService` (chỉ ghi DB khi chuyển trạng thái → rất ít), nên mở/đóng/ngắt kết nối/tắt quy tắc không chen nhau. Quy tắc cũng đọc trong khóa: nếu đọc trước khi lấy khóa, luồng metrics đang chờ khóa có thể dùng bản quy tắc cũ (còn bật) mở lại cảnh báo mà `PUT enabled=false` vừa đóng. Lỗi DB chỉ log, không làm chết luồng đọc TCP; INSERT lỗi → báo cáo sau thử lại.
- INSERT vi phạm `uq_alert_open` (DB còn cảnh báo `OPEN` mà bộ nhớ không biết, vd. lần đóng trước lỗi DB): Server **nhận lại** cảnh báo đó (`findOpen(máy, chỉ số)`, đỉnh = max) và theo dõi tiếp như bình thường – không INSERT lỗi lặp lại mỗi 2s, không đẩy `OPENED` trùng.
- DTO của cảnh báo còn `OPEN` (REST + STOMP) lấy `peakPercent` = max(DB, đỉnh trong bộ nhớ).
- Xác nhận (`ack`) và đóng là 2 câu `UPDATE` có điều kiện riêng → chạy song song không ghi đè nhau. Chỉ request thắng `UPDATE ... WHERE acknowledged_at IS NULL` mới đẩy `ACKED` và ghi audit `ACK_ALERT`.
- Partial unique index `uq_alert_open(computer_id, metric) WHERE status='OPEN'` bảo đảm tối đa 1 cảnh báo mở / (máy, chỉ số).
- Retention: `MetricRetentionJob` (3h sáng) xóa cảnh báo `RESOLVED` cũ hơn 30 ngày (bước độc lập với bước xóa `system_metrics` – bước này lỗi không làm bỏ qua bước kia). REST + STOMP: `docs/03` Mục 8.

### 7.4 Lịch sử lệnh & đổi mật khẩu
- `CommandHistoryController` (`GET /commands/history`): JPQL trên `audit_logs` với danh sách action là lệnh; `ROLE_TEACHER` lọc `user_id = mình`. Dùng chung hàm dựng DTO với `AuditController`.
- `AuthController.changePassword`: `LoginAttemptLimiter.tryAcquire(username, ip)` → so BCrypt mật khẩu hiện tại (sai → 400, giữ lần thử trong cửa sổ) → `recordSuccess` → kiểm mật khẩu mới (`PasswordPolicy`: 8–72 ký tự **và ≤ 72 byte UTF-8** – BCrypt bỏ qua phần sau byte 72; khác cũ) → lưu hash, audit `CHANGE_PASSWORD`. JWT cũ không bị thu hồi.

### 7.5 UDP discovery – `DiscoveryResponder`
Xem Mục 1 "Khởi động Server" và `docs/01` Mục 8.

---

## 8. PHÂN QUYỀN THEO PHÒNG (v1.5)
Quy tắc nghiệp vụ: `docs/07` Mục 6. Cài đặt:

### 8.1 `RoomAccessService` (package `security`) – nguồn sự thật duy nhất
- `access(userId)` → `Access(exists, admin, rooms)`: role đọc từ `users`, phòng từ `room_assignments` (không tin claim JWT). Cache `ConcurrentHashMap<userId, Access>` → tra O(1) cho bộ lọc STOMP chiều ra (thumbnails/remote tần số cao).
- **Xóa cache ngay** (`invalidate(userId)` / `invalidateAll()`): `PUT /users/{id}/rooms`, `PUT /users/{id}` (đổi role), `DELETE /users/{id}`, `DELETE /rooms/{id}`. Đang trong transaction → xóa thêm lần nữa **sau commit**. Chống đua "lần nạp chậm (đọc dữ liệu cũ) ghi đè sau khi xóa": bộ đếm thế hệ – lần nạp bắt đầu trước một lần xóa thì kết quả bị bỏ. TTL 60s chỉ là lưới an toàn khi sửa DB bằng tay.
- Hàm REST: `requireRoom` (404 → 403), `checkRoomIfExists` (POST /exams giữ 400 cho phòng không tồn tại), `requireComputer` (phòng **hiện tại** của máy), `requireComputers` (lệnh nhiều máy: 1 máy sai → 403 cả yêu cầu, gọi **trước** `setLockIntent` / gửi TCP / magic packet), `requireExam`, `accessibleRoomIds` (`null` = ADMIN) cho các danh sách (`/rooms`, `/exams`, `/alerts` – alerts lọc bằng sub-query `computers.room_id IN (...)` trước `LIMIT`).
- `forbidden(user, detail)` → `ApiException(403, "ROOM_FORBIDDEN", "Bạn không được phân công phòng máy này")`, log WARN, audit `ROOM_ACCESS_DENIED` tối đa 1 dòng / user / phút.
- Sau commit phát `RoomAccessChangedEvent` (cả khi chuyển máy sang phòng khác).

### 8.2 Thu hồi chủ động – `RoomAccessRevoker`
`@EventListener(RoomAccessChangedEvent)` kiểm tra lại **toàn bộ** người xem (vài chục phần tử): `RemoteSessionManager.revokeIf` (người xem nhớ `userId` sở hữu; máy online lấy phòng từ phiên TCP), `ThumbnailService.revokeIf` (`clientId → userId`), `BroadcastService.revokeIfOwnerLostAccess` (`Active.ownerUserId`). Dừng bằng đúng đường đã có (gửi `STOP_REMOTE` / `STOP_THUMBNAILS` / `BROADCAST_STOP`, đẩy `/topic/broadcast active=false`). Không opcode mới.

### 8.3 STOMP – 2 lớp
- **Inbound (`StompAuthInterceptor`):** CONNECT ghi `stompSessionId → userId` vào `StompSessionUsers` (xóa ở `SessionDisconnectEvent` trong `WsEventListener`). SUBSCRIBE: `StompDestinations.parseSubscribe` (regex neo hai đầu, id `\d{1,9}`, danh sách trắng – wildcard của SimpleBroker như `/topic/**` bị từ chối) rồi `canAccessRoom / canAccessComputer / canAccessExam`; sai → `MessagingException("FORBIDDEN: ...")` (Spring gửi `ERROR` và đóng kết nối). SEND: chỉ `/app/remote/{id}/input`.
- **Outbound (`RoomOutboundInterceptor` trên `clientOutboundChannel`, `WebSocketConfig.configureClientOutboundChannel`):** chỉ xét `SimpMessageType.MESSAGE`; header `lm-room-id` đi từ `convertAndSend(dest, payload, Map.of("lm-room-id", id))` (map thường → native header) qua `SimpleBrokerMessageHandler` (`copyHeadersIfAbsent`) tới frame gửi xuống từng session – đã kiểm bằng STOMP client thật (`RoomScopedAuthorizationTest`). `preSend` trả `null` = bỏ frame. Không có user / user đã xóa → bỏ; ADMIN → giữ; TEACHER → giữ khi `rooms.contains(lm-room-id)`; thiếu / sai / nhiều giá trị → bỏ.
- Nhãn phòng của từng topic: `status` = phòng của máy (chuyển máy → phát 2 lần: phòng cũ + mới), `metrics` / `remote` = phòng của phiên TCP (đã `bind` lại khi đổi phòng), `alerts` = `AlertDto.roomId` (phòng hiện tại của máy), `exams/*` = phòng của ca thi, `broadcast` = phòng đang phát, `rooms/{id}/thumbnails|layout|session|app-policy` = `id` (v1.6), `app-blocks` = phòng của phiên TCP lúc chặn, `schedules` = phòng của lịch (v1.6).

---

## 9. TÍNH NĂNG LỚP HỌC (v1.6)
API/JSON: `docs/03` Mục 3.1, 9–12. Bảng: `docs/02`. Mọi endpoint mới kiểm `RoomAccessService.requireRoom` (hoặc `checkRoom` theo phòng của buổi học / lịch); mọi topic mới đi qua `ComputerStatusPublisher.send(dest, roomId, …)`.

### 9.1 Chiếu màn hình sinh viên – `BroadcastService` + `ShowcaseState`
- `Active` thêm `excluded` (= {máy nguồn}) và `source` (`computerId`, `computerName`); `includes(id)` loại `excluded` trước rồi mới xét `targets` → máy nguồn không nhận `BROADCAST_START` kể cả khi kết nối lại (`StateRestorer` dùng `isActiveFor`).
- `ShowcaseState` (bean riêng để `RemoteSessionManager` và `StateRestorer` đọc được mà không phụ thuộc vòng) giữ id máy nguồn. Mọi `START_REMOTE` tới máy nguồn – `RemoteSessionManager.addViewer`, `StateRestorer` (gửi khi còn người xem **hoặc** là máy nguồn) – mang `{"showcase":true}` (1 gói, Agent coi gói lặp là idempotent). Dừng / auto-stop / thu hồi / đổi nguồn → `releaseSource`: còn người xem → `{"showcase":false}`, không → không gửi.

### 9.2 Sơ đồ phòng – `LayoutService`
`validate` thuần (test được); `put` chạy trong `TransactionTemplate`: `ComputerRepository.clearSeats(room)` rồi `setSeat(id, room, row, col)` từng máy (UPDATE có điều kiện `room_id` – máy vừa bị chuyển phòng → 400), cập nhật `computer_rooms.layout_*` (`ComputerRoom` có `@DynamicUpdate`, sửa tên phòng không ghi đè kích thước). `setRoom` (chuyển phòng) đặt luôn `seat_row/seat_col = NULL`.

### 9.3 Hẹn giờ – `ScheduleService` + `ScheduleCalc`
- `ScheduleCalc` là hàm thuần trên `LocalDateTime` (giờ `labmaster.timezone`): `lastDue`, `nextDue`, `decide(mask, runDate, time, lastRunAt, baseline, now)` → `NONE` / `RUN` (trễ ≤ 5 phút) / `MISSED` (trễ hơn). `baseline` = `created_at` (bền) hoặc thời điểm sửa gần nhất (bộ nhớ) – mốc trước đó không chạy bù.
- `@Scheduled(fixedDelay = 20 s)` `tick()`: lịch `enabled` → `runIfDue`. Thực thi trong `execLock` (runner và "Chạy ngay" không chạy song song), không giữ lock phòng (các service được gọi tự lấy lock phòng). Nhân danh `created_by`: đọc lại user + role từ DB, `canAccessRoom`, `SHUTDOWN` cần `ROLE_ADMIN` → dựng `AuthUser` rồi gọi `CommandService.dispatch(req, actor, "schedule=#id")`, `ExamService.start/end(id, actor, tag)`, `ClassSessionService.start/endActive`, `AppPolicyService.apply/turnOff`. Mọi lỗi → câu `last_result` (không ném). Sau đó đọc lại lịch (có thể vừa bị sửa/xóa), ghi `last_run_at`/`last_result`, lịch một lần → `enabled=false`, đẩy `/topic/schedules`.

### 9.4 Buổi học & điểm danh – `ClassSessionService`
- Hook TCP: `StateRestorer` (trong lock phòng, sau handshake hoặc sau khi chuyển phòng) → `onComputerOnline(c)`: **đóng mọi interval đang mở của máy** (phiên cũ bị thay thế không đi qua đường ngắt kết nối; phòng cũ khi chuyển phòng) rồi upsert bản ghi (buổi đang mở của phòng, máy, `windows_user`) và mở interval. `ComputerService.onDisconnect` (trong lock phòng) → `onComputerOffline`. `HeartbeatHandler` → `onHeartbeat`: `last_seen` của interval đang mở, tối đa 1 lần / 60 s / phiên (`ClientSession.lastAttendanceTouchMs`).
- `start` (trong lock phòng): kiểm buổi đang mở → 409; lưu (`uq_class_sessions_active` chặn đua) rồi mở interval cho mọi phiên TCP của phòng. `end`: `markEnded` có điều kiện `ended_at IS NULL` (2 người bấm → 1 thành công) rồi đóng mọi interval của buổi tại `ended_at`. Job 60 s: buổi mở > 12h → kết thúc tại `started_at + 12h`.
- Đổi trạng thái → đẩy `/topic/rooms/{id}/session` (bắt đầu / kết thúc / máy vào–ra).
- Báo cáo: tổng hợp trong bộ nhớ từ các truy vấn có giới hạn 2000 dòng (`ResourceAlertRepository.findForComputersBetween`, `ExamViolationRepository.findInRoomBetween`, `AppBlockEventRepository.findInRoomBetween`, `AuditLogRepository.findRoomActivity` – native, regex POSIX `roomId=<id>([^0-9]|$)`).

### 9.5 Kiểm soát ứng dụng – `AppPolicyService`
- `normalizeProcesses` / `normalize` / `normalizeFocusParams` là hàm tĩnh thuần (dùng chung REST và lịch `FOCUS_ON`). `apply` lưu + gửi `APP_POLICY` tới mọi phiên của phòng **trong lock phòng** (không xen với `StateRestorer`), rồi audit + đẩy `/topic/rooms/{id}/app-policy`.
- `StateRestorer` → `sendOnRestore`: phòng có dòng `app_policies` (kể cả `OFF`) → gửi lại. `AdminService.moveComputer` → sau restore ở phòng mới, `sendOffIfUnconfigured` (phòng mới chưa từng cấu hình → `{"mode":"OFF"}`).
- `AppBlockedHandler` → `onBlocked`: validate, `PerKeyRateLimiter` (cửa sổ cố định 30 gói / máy / 60 s, quên khi máy ngắt kết nối), lưu, đẩy `/topic/app-blocks`. `MetricRetentionJob` xóa `app_block_events` > 30 ngày.
