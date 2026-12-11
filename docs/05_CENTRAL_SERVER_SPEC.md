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
  evidence:
    dir: ${EVIDENCE_DIR:./data/evidence}           # v1.15 – ảnh bằng chứng gian lận <examId>/<id>.jpg (Mục 14)
  grading:                                         # v1.16 – chấm tự động bài tập Java (Mục 15); để trống = mặc định
    work-dir: ${GRADING_WORK_DIR:}                 # thư mục tạm khi chấm, mặc định <java.io.tmpdir>/labmaster-grading
    javac: ${GRADING_JAVAC:}                       # mặc định <java.home>/bin/javac(.exe) nếu có, không thì javac trong PATH
    java: ${GRADING_JAVA:}                         # mặc định <java.home>/bin/java(.exe) nếu có, không thì java trong PATH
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
- Nếu status vừa đọc là `IN_EXAM` và máy chưa nộp bài → ghi `exam_violations { AGENT_DISCONNECTED }` + đẩy alert. (Máy kết nối lại được `StateRestorer` đặt lại `IN_EXAM`, nên **mỗi** lần mất kết nối trong ca thi đều được ghi.) **v1.19:** `detected_at` của dòng "Mất kết nối" = **lúc nhận gói cuối** từ máy (`ClientSession.lastSeen`), không phải lúc phát hiện (rớt im lặng chỉ phát hiện sau 10–12 s) → "Kết nối lại sau N giây" đo đúng khoảng mất thật, so ngưỡng 15 s của Fail-safe Agent (cũng đếm từ gói cuối).
- **v1.19:** dọn trạng thái trong bộ nhớ của máy (số đo mới nhất, thumbnail, đoạn ứng dụng/IDLE, cảnh báo tài nguyên, hạn mức `APP_BLOCKED`) chạy **trong lock phòng, sau** khi kiểm `registry.get(id) == null` – máy vừa handshake lại trong khe hở không bị xóa trạng thái của phiên mới.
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
| `HandshakeHandler` | `0x0004` | Kiểm token (so sánh hằng thời gian `MessageDigest.isEqual`), upsert `computers` theo MAC (tên, IP từ socket, specs, version; `room_id` chỉ gán khi đăng ký lần đầu, phòng không tồn tại → mặc định; **v1.19:** MAC chưa biết + có máy CÙNG TÊN đang OFFLINE mà MAC cũ là card ảo (OUI VMware 00:50:56 / 00:0C:29 / 00:05:69 / 00:1C:14, VirtualBox 08:00:27 / 0A:00:27, Hyper-V 00:15:5D, Parallels 00:1C:42, QEMU 52:54:00) hoặc toàn 0 → **nhận lại máy cũ** (id nhỏ nhất), đổi MAC, giữ phòng / chỗ ngồi / lịch sử – Agent trước v1.19 báo nhầm MAC card ảo, nay báo MAC thật; không áp dụng khi MAC mới cũng là card ảo hoặc máy cũ đang online / MAC cũ là card thật), rồi **trong lock của phòng**: đăng ký session, gửi `HANDSHAKE_RESP`, gọi `StateRestorer` (để `START_EXAM` của `start()` chạy song song không đến trước `HANDSHAKE_RESP`) (`docs/01` Mục 4 – quyết định status `IN_EXAM`/`LOCKED`/`ONLINE`), đẩy status |
| `HeartbeatHandler` | `0x0001` | Gửi `PONG`, cập nhật `last_heartbeat` (ghi DB tối đa 1 lần / 10s / máy) |
| `MetricHandler` | `0x0003` | Lưu bản mới nhất vào bộ nhớ, đẩy `/topic/computers/metrics`, ghi DB mỗi 30s / máy, gọi `AlertService.onMetrics` (v1.3 – Mục 7) |
| `RemoteDesktopHandler` | `0x0012` | Base64 → `/topic/remote/{computerId}` (bỏ qua nếu không còn người xem); v1.8.7 `RemoteFrameFlow` bỏ khung khi đường đầy; v1.18 gọi `RemoteQualityController.onFrame` mỗi khung tới (Mục 17) |
| `ThumbnailHandler` | `0x0016` | (v1.2) `ThumbnailService.onFrame`: ≤ 64 KB và phòng đang có người mở lưới giám sát → giữ ảnh mới nhất của máy (bộ nhớ, 1 ảnh/máy) + Base64 → `/topic/rooms/{roomId}/thumbnails`. Người xem theo `clientId` (mỗi client 1 phòng); phòng 0→1 người xem gửi `START_THUMBNAILS`, về 0 gửi `STOP_THUMBNAILS` và xóa ảnh của phòng; STOMP ngắt → bỏ lượt xem; máy mất kết nối → xóa ảnh của máy (`docs/03` Mục 2.7) |
| `ProcessHandler` | `0x0041`, `0x0043` | Hoàn tất `CompletableFuture` trong `PendingRequests` theo `requestId` |
| `EvidenceHandler` | `0x0025` | (v1.15) `EvidenceService.onEvidence`: tách `[4B len][JSON][JPEG]`, kiểm, lưu file + dòng `exam_evidence`, đẩy `/topic/exams/{id}/evidence`. Sai → WARN + bỏ qua, **không** đóng kết nối (Mục 14) |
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
- v1.14: endpoint có ký hiệu `TEACHING` gọi `RoomAccessService.requireTeaching(user)` **trước cả** kiểm phòng (ADMIN → 403 `FORBIDDEN`) – Mục 8.1, ADR-018.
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
- **v1.9 – loại câu & ngân hàng câu hỏi (`docs/02` Mục 4):**
  - `pickCount` → máy nhận `pickCount` câu đầu tiên của hoán vị câu hỏi (cùng seed `examId`, `computerId`) – tập câu tất định, kết nối lại vẫn đúng các câu cũ; chấm điểm và phân tích dùng lại đúng tập này (`ExamShuffler.questionsFor`).
  - `TRUE_FALSE` không xáo phương án (Đúng luôn là A); `SHORT` không có phương án.
  - `MULTIPLE`: từng chữ cái hiển thị được đổi về chữ cái gốc rồi sắp xếp (`"BD"` hiển thị → `"AC"` gốc).
  - `SHORT`: chuẩn hóa (trim, gộp khoảng trắng, chữ thường) rồi so với từng đáp án chấp nhận.
- **v1.17 – khóa hạt giống `seedKey` + `sections` + mã đề (chi tiết Mục 16):** mọi phép xáo / rút câu dùng `seedKey` thay `computerId` – chế độ thường `seedKey = computerId` (đề cũ ra **y hệt** trước, test hồi quy `ExamV117RegressionTest`), chế độ MÃ ĐỀ `seedKey = -variantCode`. Một hàm duy nhất `ExamShuffler.seedKey(examData, computerId, variantCode)` được dùng ở phát đề (`ExamPayloads`), `StateRestorer` (qua `ExamService.startPayload`), chấm (`buildSubmission` + `toOriginalSelection`), phân tích (`ExamAnalyticsCalculator` nhận map mã đề), thống kê ngân hàng và xem trước (21.11). Đề có `sections` → `questionsFor` rút `pick` câu mỗi phần. `start` ở chế độ MÃ ĐỀ: `DRAFT → ACTIVE` **và** gán mã đề cho mọi máy của phòng trong **cùng một transaction** (`TransactionTemplate`, trong lock phòng), commit rồi mới gửi `START_EXAM` (tiêu đề `"<title> · Mã đề 102"`). `finish`: sau cổng `ENDING → FINISHED` (chỉ lời gọi thắng cổng) → `QuestionBankStats.onExamFinished` (transaction riêng, lỗi chỉ ghi log).
- **Phát đề:** dựng DTO `ExamQuestionPublic { id, question, options, type, points, image }` bằng **whitelist** (tạo object mới, chỉ copy các trường công khai) – KHÔNG dùng cách "xóa trường `correctAnswer`" khỏi JSON gốc. Có unit test khẳng định chuỗi JSON gửi đi không chứa `correctAnswer`.
- **Bắt đầu / kết thúc:** theo `docs/03` Mục 4.4, 4.5.
- **Tuần tự theo phòng (`RoomLocks`):** mỗi `roomId` một `ReentrantLock` (`ConcurrentHashMap.computeIfAbsent`). Các thao tác đổi trạng thái máy của một phòng đều chạy **trong lock của phòng**: `StateRestorer.restore`, `ExamService.start` (đổi trạng thái + gửi đề), `end` (cả pha `FINISHED`), xử lý `SUBMIT_EXAM` (đổi máy về `ONLINE`/`LOCKED`), lệnh khóa/mở khóa, broadcast start/stop, ghi `OFFLINE` khi mất kết nối. Lệnh nhắm nhiều phòng → nhóm theo `roomId`, lấy **lần lượt từng** lock, không bao giờ giữ 2 lock phòng cùng lúc. Trong lock: gửi TCP thất bại hoặc session đã đóng → **không** đổi `status` của máy đó (để không có máy offline mà hiện `IN_EXAM`/`LOCKED`). `socket.write` không có timeout nên một máy treo có thể giữ lock tới khi `OfflineScanner` đóng socket (≤ ~12s) – chấp nhận được nhờ quy tắc trên; không gọi việc chậm khác (HTTP, sleep) trong lock. `start` = lấy lock → gọi bean riêng `ExamStateTx` (`@Transactional`, tách bean để tránh self-invocation) đổi `DRAFT → ACTIVE` và **commit** → rồi mới gửi `START_EXAM` + đặt `IN_EXAM` → nhả lock. **Không gửi TCP bên trong transaction.** Nhờ vậy máy vừa handshake luôn rơi vào một trong hai: `StateRestorer` chạy trước (đọc `DRAFT` → `ONLINE`, sau đó `start` gửi đề) hoặc chạy sau (đọc `ACTIVE` → gửi `START_EXAM`); không bao giờ bị ghi đè `ONLINE` sau `IN_EXAM`.
- **Đẩy trạng thái ca thi:** mỗi lần đổi `ACTIVE`/`ENDING`/`FINISHED` → `/topic/exams/{id}/status` (`docs/03` Mục 6).
- **Hẹn giờ tự kết thúc (`ExamTimerService`):** `deadline = started_at + duration_minutes + 30s`; đặt bằng `TaskScheduler.schedule(task, deadline)` và giữ `ScheduledFuture` theo `examId` (hủy nếu giáo viên bấm Kết thúc sớm). Hẹn giờ nằm trong bộ nhớ nên **khi Server khởi động phải đặt lại cho mọi ca `ACTIVE`**:
  - `deadline` đã qua → gọi `end()` ngay (`ACTIVE` → `ENDING`; máy kết nối lại trong 10s nhận `END_EXAM` qua `StateRestorer` và tự nộp).
  - Ca đang `ENDING` (Server tắt giữa 10s chờ) → hẹn `FINISHED` sau 10s kể từ lúc khởi động.
  - `deadline` chưa tới → đặt lại hẹn giờ đúng `deadline` (ca thi tiếp tục, Agent kết nối lại sẽ nhận `START_EXAM` với `remainingSeconds` đúng).
- Thao tác kết thúc phải **idempotent** (bấm tay + hẹn giờ cùng lúc chỉ kết thúc 1 lần): cổng là `UPDATE exams SET status='ENDING' WHERE id=? AND status='ACTIVE'` (kiểm số dòng); sau 10s mới `ENDING` → `FINISHED` (xem `docs/03` Mục 4.5). **Không** chuyển thẳng `FINISHED` ở bước đầu – bài tự nộp do `END_EXAM` sẽ bị từ chối hết.
- Khi ca thi kết thúc, máy nào có `lock_requested = true` sẽ được khóa lại (gửi `LOCK_MACHINE`) thay vì về `ONLINE`. **v1.19:** khóa có thời hạn đặt trong lúc thi → `LOCK_MACHINE` kèm `autoUnlockSeconds` còn lại và sự kiện status kèm `autoUnlockAt` (như `StateRestorer`) – trước đây màn hình khóa / thẻ Dashboard mất đếm ngược.
- **Chấm điểm:** công thức `docs/02` Mục 5 (chấm theo câu của đề, mỗi `questionId` lấy câu trả lời đầu tiên).
- **Chống nộp trùng:** kiểm `existsByExamIdAndComputerId` **trước** khi lưu → `DUPLICATE`. Lưu trong `@Transactional`; nếu vẫn đụng ràng buộc `uq_submission_exam_computer` (2 gói nộp đồng thời) thì bắt exception **ở lớp gọi, bên ngoài** phương thức `@Transactional` (bắt bên trong sẽ gây `UnexpectedRollbackException`) và chỉ map đúng tên ràng buộc đó sang `DUPLICATE`; lỗi dữ liệu khác → log ERROR (không báo nhầm là `DUPLICATE`) **nhưng vẫn trả** `EXAM_RESULT {status: "EXAM_NOT_ACTIVE"}` để Agent không kẹt trong Kiosk. Trước khi lưu: trim và cắt `studentCode` ≤ 20, `studentName` ≤ 100 ký tự (Server không tin dữ liệu từ Agent).
- Sau khi lưu: đẩy `/topic/exams/{id}/submissions` (payload đúng `docs/03` Mục 6), đổi máy về `ONLINE` – hoặc `LOCKED` + gửi `LOCK_MACHINE` nếu `lock_requested = true`.

---

## 6. NHẬT KÝ KIỂM TOÁN
`AuditService.log(userId, computerId, action, details)` – danh sách `action` cố định: `LOGIN`, `LOCK_SCREEN`, `UNLOCK_SCREEN`, `REBOOT`, `SHUTDOWN`, `SEND_MESSAGE` (v1.2), `WAKE_ON_LAN`, `CHANGE_PASSWORD`, `UPDATE_ALERT_RULE`, `ACK_ALERT` (v1.3), `KILL_PROCESS`, `REMOTE_START`, `REMOTE_STOP`, `CREATE_EXAM`, `START_EXAM`, `END_EXAM`, `BROADCAST_START`, `BROADCAST_STOP`; quản trị (`docs/03` Mục 7): `CREATE_USER`, `UPDATE_USER`, `DELETE_USER`, `CREATE_ROOM`, `UPDATE_ROOM`, `DELETE_ROOM`, `MOVE_COMPUTER`, `DELETE_COMPUTER`; v1.5: `ASSIGN_ROOMS` (`"user=teacher rooms=[1,2]"`), `THUMBNAILS_START` / `THUMBNAILS_STOP` (`"roomId=1"` – 1 dòng khi user **bắt đầu / thôi** xem lưới, không theo frame, user mở 2 cửa sổ cùng phòng không ghi lặp), `ROOM_ACCESS_DENIED` (REST trả `403 ROOM_FORBIDDEN`; tối đa 1 dòng / user / phút, log WARN mỗi lần). `REMOTE_START` / `REMOTE_STOP` (v1.5) ghi cho **mỗi** người xem (trước đây chỉ người đầu/cuối). Thu hồi quyền dừng phiên → `REMOTE_STOP` / `THUMBNAILS_STOP` / `BROADCAST_STOP` với `details` chứa `REVOKED`. Hẹn giờ tự kết thúc ghi `END_EXAM` với `user_id = NULL`, `details = 'AUTO'`. v1.15: `REVIEW_VIOLATION` (`exam=#7, violation=#101 FOCUS_LOST: PENDING -> DISMISSED`), `EXAM_VERDICT` (`exam=#7, computer=LAB01-PC05, CHEATING, voidScore=true` / `…, CLEARED`), `CAPTURE_EVIDENCE` (`exam=#7, roomId=1, dispatched=[5], offline=1, rateLimited=0`). v1.16 (`docs/03` Mục 20): `WORKSPACE_GRADING` (`workspaceId=5, roomId=1, tests=4, maxScore=10, timeLimitMs=2000, compareMode=LINES, regrade=false` / `…, disabled`), `WORKSPACE_REGRADE` (`workspaceId=5, roomId=1, queued=20`), `WORKSPACE_GRADE_OVERRIDE` (`workspaceId=5, roomId=1, computer=LAB01-PC12, score=8.50` / `…, CLEARED`), `SIMILARITY_REVIEW` (`workspaceId=5, roomId=1, pair=LAB01-PC03/LAB01-PC07: PENDING -> NOT_COPIED`).
v1.17 (`docs/03` Mục 21): `QBANK_CREATE`, `QBANK_UPDATE`, `QBANK_DELETE` (`question=#812, topic=Mạng máy tính`), `QBANK_BULK` (`action=SHARE, n=12`), `QBANK_IMPORT` (`created=40, duplicates=3, errors=2`); `CREATE_EXAM` của đề tạo từ ngân hàng thêm `source=BANK, mode=VARIANTS, variants=4, questions=20` (`mode=PER_MACHINE` không có `variants=`).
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
- **v1.14 (ADR-018) – `static requireTeaching(AuthUser)`:** ADMIN vẫn qua mọi kiểm phòng (đọc / giám sát / hỗ trợ kỹ thuật) nhưng thao tác giảng dạy (ký hiệu `TEACHING`, danh sách ở `docs/03` Mục 0) → `ApiException.forbidden(TEACHING_FORBIDDEN_MESSAGE)` = 403 `FORBIDDEN` `"Quản trị viên chỉ giám sát – thao tác giảng dạy do giảng viên thực hiện"`. Gọi dòng đầu tiên của controller (trước kiểm phòng, trước mọi tác dụng phụ). Role lấy từ `AuthUser` do `JwtAuthFilter` nạp lại từ DB mỗi request. Hẹn giờ: `ScheduleAction.isTeaching()` (`START_EXAM`, `END_EXAM`, `START_SESSION`, `END_SESSION`, `FOCUS_ON`, `FOCUS_OFF`) – `ScheduleService` chặn ADMIN ở tạo / sửa (gồm bật-tắt) / chạy ngay, cho xóa; lúc chạy người tạo nay là ADMIN → `last_result = "Không chạy: …"`. Test: `TeachingGuardTest` (mọi endpoint ghi của controller giảng dạy phải được phân loại TEACHING / miễn).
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
- `@Scheduled(fixedDelay = 20 s)` `tick()`: lịch `enabled` → `runIfDue`. Thực thi trong `execLock` (runner và "Chạy ngay" không chạy song song), không giữ lock phòng (các service được gọi tự lấy lock phòng). Nhân danh `created_by`: đọc lại user + role từ DB, `canAccessRoom`, `SHUTDOWN` cần `ROLE_ADMIN`, hành động giảng dạy cần **không** phải `ROLE_ADMIN` (v1.14) → dựng `AuthUser` rồi gọi `CommandService.dispatch(req, actor, "schedule=#id")`, `ExamService.start/end(id, actor, tag)`, `ClassSessionService.start/endActive`, `AppPolicyService.apply/turnOff`. Mọi lỗi → câu `last_result` (không ném). Sau đó đọc lại lịch (có thể vừa bị sửa/xóa), ghi `last_run_at`/`last_result`, lịch một lần → `enabled=false`, đẩy `/topic/schedules`.

### 9.4 Buổi học & điểm danh – `ClassSessionService`
- Hook TCP: `StateRestorer` (trong lock phòng, sau handshake hoặc sau khi chuyển phòng) → `onComputerOnline(c)`: **đóng mọi interval đang mở của máy** (phiên cũ bị thay thế không đi qua đường ngắt kết nối; phòng cũ khi chuyển phòng) rồi upsert bản ghi (buổi đang mở của phòng, máy, `windows_user`) và mở interval. `ComputerService.onDisconnect` (trong lock phòng) → `onComputerOffline`. `HeartbeatHandler` → `onHeartbeat`: `last_seen` của interval đang mở, tối đa 1 lần / 60 s / phiên (`ClientSession.lastAttendanceTouchMs`).
- `start` (trong lock phòng): kiểm buổi đang mở → 409; lưu (`uq_class_sessions_active` chặn đua) rồi mở interval cho mọi phiên TCP của phòng. `end`: `markEnded` có điều kiện `ended_at IS NULL` (2 người bấm → 1 thành công) rồi đóng mọi interval của buổi tại `ended_at`. Job 60 s: buổi mở > 12h → kết thúc tại `started_at + 12h`.
- Đổi trạng thái → đẩy `/topic/rooms/{id}/session` (bắt đầu / kết thúc / máy vào–ra).
- Báo cáo: tổng hợp trong bộ nhớ từ các truy vấn có giới hạn 2000 dòng (`ResourceAlertRepository.findForComputersBetween`, `ExamViolationRepository.findInRoomBetween`, `AppBlockEventRepository.findInRoomBetween`, `AuditLogRepository.findRoomActivity` – native, regex POSIX `roomId=<id>([^0-9]|$)`).

### 9.5 Kiểm soát ứng dụng – `AppPolicyService`
- `normalizeProcesses` / `normalize` / `normalizeFocusParams` là hàm tĩnh thuần (dùng chung REST và lịch `FOCUS_ON`). `apply` lưu + gửi `APP_POLICY` tới mọi phiên của phòng **trong lock phòng** (không xen với `StateRestorer`), rồi audit + đẩy `/topic/rooms/{id}/app-policy`.
- `StateRestorer` → `sendOnRestore`: phòng có dòng `app_policies` (kể cả `OFF`) → gửi lại. `AdminService.moveComputer` → sau restore ở phòng mới, `sendOffIfUnconfigured` (phòng mới chưa từng cấu hình → `{"mode":"OFF"}`).
- `AppBlockedHandler` → `onBlocked`: validate, `PerKeyRateLimiter` (cửa sổ cố định 30 gói / máy / 60 s, quên khi máy ngắt kết nối), lưu, đẩy `/topic/app-blocks`. `MetricRetentionJob` xóa `app_block_events` > 30 ngày.

---

## 10. BÀI TẬP THỰC HÀNH – PHÁT & THU BÀI (v1.10, `docs/03` Mục 15)

- **Lưu file:** `labmaster.workspace.dir` (mặc định `./data/workspaces`, env `WORKSPACE_DIR`): `<id>/starter.zip`, `<id>/submissions/<computerId>.zip`. Ghi file tạm rồi `ATOMIC_MOVE`. Upload đề: `spring.servlet.multipart.max-file-size=50MB`, `max-request-size=60MB`. Nộp bài (Agent): đọc `InputStream` theo luồng, đếm byte, quá 50 MB → 413 và xóa file tạm.
- **Kiểm tra zip** (`WorkspaceArchives`, hàm thuần có test): mở bằng `ZipInputStream`, ≤ 5 000 mục, tổng giải nén ≤ 200 MB (đếm khi đọc – chống zip bomb), tên mục không tuyệt đối / không `..` / không `\`; tính `file_count`, `sha256`. Gom nhiều file thành zip: chuẩn hóa đường dẫn tương đối như trên.
- **Tên:** `folderName` và tên bài nộp bỏ dấu tiếng Việt (`Normalizer` NFD + bỏ dấu, `đ→d`), ký tự lạ → `_`/bỏ (Mục 15.5).
- **Token Agent:** `HMAC-SHA256(labmaster.agent-secret (AGENT_HANDSHAKE_SECRET), "ws:<id>:<computerId>")` → 32 hex đầu; so sánh `MessageDigest.isEqual`. Endpoint `/api/v1/agent/workspaces/**` `permitAll` trong Spring Security nhưng kiểm token + máy đang thuộc phòng của bài.
- **Phát / thu / kết thúc theo phòng:** chạy trong lock của phòng (`RoomLocks`) như ca thi; đổi trạng thái trong transaction **commit trước** rồi mới gửi TCP; gửi thất bại → máy vào `skippedOffline`. Mỗi máy được gửi tạo / cập nhật dòng `workspace_submissions` (`SENT` nếu chưa có trạng thái tốt hơn).
- **`StateRestorer`** (máy kết nối lại / đổi phòng): phòng có bài RUNNING → gửi `WORKSPACE_START`; COLLECTING và máy chưa `SUBMITTED` → gửi `WORKSPACE_START` với `collecting = true`.
- **Hết giờ không làm gì cả** (không hẹn giờ thu) – chỉ giảng viên bấm Thu bài. `late_seconds` tính lúc nhận bài.
- **Realtime:** mỗi thay đổi đẩy `/topic/workspaces/{id}/progress` (phạm vi phòng như `/topic/exams/**` – thêm vào danh sách trắng `StompDestinations` và kiểm phòng trong `RoomOutboundInterceptor`).

---

## 11. TIN NHẮN 2 CHIỀU & GIƠ TAY (v1.11, `docs/03` Mục 16)

- `SEND_MESSAGE` (lệnh `POST /api/v1/computers/commands` và `POST /computers/{id}/messages`) **ghi bảng `messages`** cho từng máy đã gửi được (cùng `message_id`, `session_id` = buổi đang mở của phòng máy) rồi đẩy `/topic/rooms/{roomId}/messages` `NEW`. `MESSAGE_ACK` cập nhật `read_at` + sự kiện `READ` (giữ sự kiện `MESSAGE_READ` cũ).
- `STUDENT_MESSAGE` (`0x0037`): giới hạn tốc độ theo máy (bộ đếm trong bộ nhớ, `ConcurrentHashMap`), máy `IN_EXAM` → bỏ; danh tính theo `docs/01`; ghi + đẩy sự kiện.
- `HAND_RAISE` (`0x0038`): giơ / hạ trong **lock của phòng** (thứ tự hàng chờ nhất quán); sau mỗi thay đổi gửi `HAND_STATE` (có `position`) cho mọi máy đang giơ tay của phòng và đẩy `/topic/rooms/{roomId}/hands`. Hạ tự động: máy bị đánh dấu offline (`OFFLINE`), kết thúc buổi (`SESSION_END`), máy vào thi (`SELF`). `StateRestorer` gửi `HAND_STATE` `SYNC` cho máy kết nối lại.
- Báo cáo buổi (`docs/03` Mục 11.1): thêm `communication`.
- STOMP: thêm `/topic/rooms/{id}/messages|hands` vào danh sách trắng `StompDestinations` (phạm vi phòng như `/topic/rooms/{id}/thumbnails`).

---

## 12. GIÁM SÁT CHUYÊN SÂU & ĐIỀU KHIỂN NÂNG CAO (v1.12, `docs/03` Mục 17)

- **`ActivityTracker`** (bộ nhớ, theo máy): giữ `activeApp`, `idleSeconds`, đoạn ứng dụng đang mở; nhận từ `MetricsHandler`. Đổi tiến trình → ghi `app_usage` đoạn cũ (≥ 5 s); máy offline / đổi buổi / > 10 phút không có mẫu → đóng đoạn. `idleSeconds` vượt 300 → ghi `IDLE_START` (`at = now − idleSeconds`), trở lại < 60 → `IDLE_END`. Ghi DB bất đồng bộ theo lô (không chặn luồng đọc TCP), mất tối đa vài giây dữ liệu khi Server tắt đột ngột – chấp nhận được.
- **`ActivityLog.record(computer, type, severity, detail)`** dùng chung; gọi từ: kết nối / mất kết nối, khóa / mở khóa (lệnh), Remote start/stop, phát đề / nộp bài thi, vi phạm thi, APP_BLOCKED, giơ tay, tin người dùng gửi, `USB_EVENT`. `session_id` = buổi đang mở của phòng.
- **`USB_EVENT`** (`0x00A0`): kiểm `deviceClass`/`action`, ghi sự kiện (severity theo `docs/02`), đẩy `/topic/computers/events` `USB`.
- **Remote**: chuyển tiếp 3 destination STOMP mới (kiểm như `/input`), sinh `requestId` cho `CLIPBOARD_GET`; `REMOTE_INFO`/`CLIPBOARD_DATA` từ Agent → `/topic/remote/{id}/info` (chỉ khi máy đang có phiên Remote).
- Job dọn dẹp 03:00 xóa `activity_events` / `app_usage` > 30 ngày. `ExamService.AGENT_VIOLATIONS` thêm `USB_DEVICE`.

---

## 13. HỒ SƠ CHUYÊN CẦN, THỐNG KÊ & NGOẠI LỆ ỨNG DỤNG (v1.13, `docs/03` Mục 18)

- **`RosterAttendanceCalculator`** (hàm thuần, có test): từ danh sách lớp + người vào buổi + ghi đè → trạng thái từng ô, tỉ lệ, `atRisk` (quy tắc Mục 18). Dùng chung cho 14.5 (báo cáo cuối buổi – ghi đè nay áp cả vào `roster`), 18.1, 18.3, 18.4.
- Truy vấn theo lô (1 câu cho mọi người vào buổi của các buổi của lớp, 1 câu ghi đè, 1 câu bài nộp…) – không N+1.
- **`AppUsageReport`**: gộp `app_usage` của buổi (đoạn giao với thời gian buổi, cắt theo buổi); policy theo `app_policies` hiện tại.
- **`AppPolicyService.effectiveFor(roomPolicy, exception)`** thuần, có test; mọi chỗ gửi `APP_POLICY` (đổi chính sách, đổi ngoại lệ, `StateRestorer`, chuyển phòng) dùng chính sách hiệu lực của từng máy.

---

## 14. CHỐNG GIAN LẬN: ĐIỂM RỦI RO + BẰNG CHỨNG + XEM XÉT (v1.15, `docs/03` Mục 19)

- **`IntegrityScorer`** (package `service`, hàm **thuần**, có test `IntegrityScorerTest`): `score(violations)` → `{score, level, counts, breakdown}`. Chỉ đếm `severity = WARN` và `review_status ≠ DISMISSED`; mỗi loại n lần: w × (1 + 0.5 × (min(n,3) − 1)); tổng `Math.round`, trần 100; `AGENT_DISCONNECTED`: 1 lần mất kết nối ghi 2 dòng ("Mất kết nối…" + "Kết nối lại sau N giây…") nhưng chỉ dòng "Mất kết nối" được đếm (1 sự cố = 1 lần). mức `NONE` 0 / `LOW` 1–29 / `MEDIUM` 30–59 / `HIGH` ≥ 60. `finalScore(score, verdict, voidScore)` = 0 khi `CHEATING` + `voidScore`, ngược lại `score`. Trọng số cố định `WEIGHTS` (trả ra ở 19.1). Điểm **không lưu DB** – tính khi đọc (19.1/19.2/4.6) và khi đẩy alert.
- **`ExamService.onViolation`**: đọc thêm `eventId` (regex `^[A-Za-z0-9_-]{1,40}$`, sai → `null`) và `severity` (`INFO`/`WARN`, lạ → `WARN`; thiếu → `INFO` nếu `TOOL_BLOCKED` + details bắt đầu "Khi phát đề", ngược lại `WARN`). Vi phạm `INFO` ghi dòng thời gian mức `INFO` (không phải `CRIT`). Alert `/topic/exams/{id}/alerts` thêm `violationId`, `eventId`, `severity`, `riskScore`, `riskLevel` (điểm mới của máy). `AGENT_DISCONNECTED` (Server tự ghi) luôn `WARN`, `eventId = null`.
- **`EvidenceService`** – kho ảnh trên đĩa `labmaster.evidence.dir` (env `EVIDENCE_DIR`, mặc định `./data/evidence`):
  - `onEvidence(session, payload)` (luồng đọc TCP, chỉ I/O nhỏ ≤ 2 MB): `EvidenceCodec.decode` (J 2..16384, JPEG `FF D8`, ≤ 2 MB) → JSON → `kind`, `eventId` → ca `ACTIVE`/`ENDING` của đúng phòng hoặc `FINISHED` ≤ 120 s (theo `ended_at`) → hạn mức **60 ảnh / máy / ca** (đếm DB; WARN 1 lần / (ca, máy)) → `VIOLATION`: nối `violation_id` theo (examId, computerId, eventId), chưa có → `null`; `MANUAL`: `requested_by` từ bảng `requestId → userId` → lưu dòng (lấy id) → ghi file `<examId>/<id>.jpg` (file tạm + move) → cập nhật `file_name` → đẩy `/topic/exams/{id}/evidence`. Ghi file lỗi → xóa dòng, WARN. Mọi lỗi: WARN + bỏ qua, **không đóng kết nối**.
  - `imagePath(examId, evidenceId)`: chuẩn hóa đường dẫn, phải nằm trong thư mục gốc; thiếu dòng / file → 404.
  - `capture(exam, req, user)` (19.6): ca `ACTIVE`/`ENDING` (khác 409); `PerKeyRateLimiter(1, 10 s)` theo máy; `requestId = "r-" + 8 hex` (`SecureRandom`) gửi `CAPTURE_EVIDENCE` qua `sendJson` (Single Writer – khóa của `ClientSession`); `ConcurrentHashMap requestId → {userId, examId, computerId, hết hạn 2 phút}` (dọn khi có yêu cầu mới; lấy ra 1 lần khi ảnh về).
  - `deleteExamFiles(examId)` xóa thư mục `<examId>/` – hiện **chưa có** endpoint xóa ca thi; khi thêm, gọi hàm này sau khi xóa dòng (bảng `exam_evidence` CASCADE theo `exams`).
- **`IntegrityService`**: đọc 1 lần bài nộp / vi phạm / ảnh / kết luận của ca (không N+1), nhóm theo máy → 19.1 (sắp `riskScore` giảm dần, tên máy), 19.2 (dòng thời gian + `offsetSeconds` từ `started_at`), 19.4 (`review_status`, `reviewed_by/at`), 19.5 (upsert / xóa `exam_integrity_reviews`; `voidScore` chỉ với `CHEATING`, note ≤ 500). Sau 19.4/19.5 đẩy `/topic/exams/{id}/integrity` `{examId, computerId}`. Máy "thuộc ca" = có dữ liệu trong ca hoặc đang ở phòng của ca.
- **`IntegrityController`** (`/api/v1/exams/{id}/…`): GET = `ROOM` (`access.requireExam`); PUT/POST = `RoomAccessService.requireTeaching` **dòng đầu** rồi `requireExam` (`TeachingGuardTest` phân loại `review`, `verdict`, `capture`).
- **STOMP**: `StompDestinations` cho `/topic/exams/{id}/(evidence|integrity)` cùng nhánh `EXAM` (kiểm `canAccessExam` ở SUBSCRIBE; header `lm-room-id` = phòng của ca ở chiều ra).
- `ExamService.results` (4.6) + `/submissions`: `SubmissionDto` thêm `riskScore`, `riskLevel`, `verdict`, `voidScore`, `finalScore`.

---

## 15. CHẤM TỰ ĐỘNG BÀI TẬP JAVA + PHÂN TÍCH ĐỘ GIỐNG (v1.16, `docs/03` Mục 20, ADR-019)

Package `service.grading` (hàm thuần / không phụ thuộc Spring, trừ `GradingQueue`) + `service.GradingService`, `service.SimilarityService`, `controller.GradingController`. Agent không đổi, không opcode mới.

### 15.1 Cấu hình & hàng đợi
- **Khóa cấu hình** `labmaster.grading.*` (application.yml, env tùy chọn): `work-dir` (`GRADING_WORK_DIR`, mặc định `${java.io.tmpdir}/labmaster-grading`), `javac` (`GRADING_JAVAC`), `java` (`GRADING_JAVA`). `JavaGrader.Tools.detect`: giá trị cấu hình không trống → dùng; không thì `<java.home>/bin/javac(.exe)` / `java(.exe)` nếu file tồn tại (Server chạy bằng JDK); không thì tên lệnh `javac` / `java` trong PATH. `GradingService.javaStatus()` chạy `javac -version` + `java -version` (≤ 15 s), nhớ kết quả thành công mãi, thất bại thử lại sau 60 s → `javaAvailable` / `javaVersion` của 20.1.
- **`GradingConfig.parse(JsonNode)`** kiểm + chuẩn hóa `grading_config` (thông báo tiếng Việt, test `GradingConfigTest`). Lưu bằng `WorkspaceRepository.setGradingConfig` (UPDATE riêng cột `grading_config` – không ghi đè trạng thái bài tập do lệnh phát / thu cập nhật song song).
- **`GradingQueue`** – `ThreadPoolExecutor` **đúng 2 luồng** daemon (`grading-1`, `grading-2`), hàng đợi không giới hạn (mỗi việc = 1 bài nộp / 1 lần phân tích); không bao giờ chạy trên luồng request / TCP. Dừng khi tắt Server (`@PreDestroy shutdownNow`).
- **Xếp hàng** (`GradingService.enqueue`): dòng `workspace_grades` → `QUEUED` (giữ điểm sửa tay), đẩy sự kiện, gửi việc vào hàng đợi kèm **số thế hệ**; nộp lại khi bài cũ chưa chấm xong → chỉ thế hệ mới nhất được ghi kết quả. Mọi lần ghi `workspace_grades` (máy chấm, sửa tay) chạy trong khóa theo (bài tập, máy) → không mất cập nhật. `WorkspaceService.agentSubmit` gọi `GradingService.onSubmissionSaved` **sau** khi thoát lock phòng (lỗi chỉ log WARN, việc nộp bài vẫn thành công). Khởi động (`ApplicationReadyEvent`): xếp hàng lại bài còn `QUEUED` / `RUNNING`, dọn thư mục chấm tạm còn sót.
- **Sự kiện** `/topic/workspaces/{id}/grading` (header `lm-room-id` = phòng của bài tập; `StompDestinations` nhánh `WORKSPACE` nhận `progress|grading` → kiểm `canAccessWorkspace` khi SUBSCRIBE).

### 15.2 `JavaGrader` (1 bài = 1 thư mục tạm, xóa sau khi chấm)
1. `SourceFiles.javaFromZip`: mọi `*.java` trong zip (bỏ thư mục `__MACOSX`, `.git`, `out`, `bin`, `target`, `build` ở mọi cấp); > 300 file hoặc > 2 MB mã → `COMPILE_ERROR` với thông báo; không có file → `NO_SOURCE`. Ghi vào `<tmp>/src/<đường dẫn>` (bỏ BOM UTF-8).
2. `javac -J-Dfile.encoding=UTF-8 -encoding UTF-8 -nowarn -d classes @sources.txt` (thư mục làm việc = tmp, đường dẫn tương đối dùng `/` – không vướng giới hạn độ dài dòng lệnh Windows), giới hạn 30 s. Mã thoát ≠ 0 → `COMPILE_ERROR`, `compile_output` ≤ 8 KB đã bỏ đường dẫn tạm và tiền tố `src/`, điểm 0. Không chạy được `javac` / quá 30 s → `ERROR`.
3. Lớp main (`JavaLexer`): `mainClass` cấu hình (tên ngắn khớp lớp có main → tên đầy đủ); không thì lớp có `public static void main(String…)` (FQN theo `package`, lớp lồng nối `$`), nhiều lớp → tên `Main` trước, rồi file nông nhất, rồi theo tên. Không có → `COMPILE_ERROR` "Không tìm thấy hàm main…".
4. Mỗi test: `java -Xmx256m -Xss64m -Dfile.encoding=UTF-8 -Dstdout.encoding=UTF-8 -Dstderr.encoding=UTF-8 -cp classes <FQN>` qua **`ProcessRunner`** (interface – unit test giả lập được; bản thật `LocalProcessRunner`): ghi `input` (UTF-8) vào stdin rồi đóng (luồng riêng), đọc stdout ≤ 1 MB (vượt → hủy cả cây → `OUTPUT_LIMIT`) và stderr ≤ 64 KB (phần thừa đọc bỏ) trên 2 luồng riêng; quá `timeLimitMs` → **hủy cả cây tiến trình** (`ProcessHandle.descendants()` rồi chính tiến trình, `destroyForcibly`) → `TIME_LIMIT`; thoát bình thường cũng hủy tiến trình con còn sót. Thứ tự: `TIME_LIMIT` → `OUTPUT_LIMIT` → `RUNTIME_ERROR` (mã thoát ≠ 0, stderr rút gọn ≤ 1 KB) → so đầu ra (`OutputComparator`, chuẩn hóa `\r\n`) → `PASSED` / `WRONG_ANSWER`.
5. Điểm = `maxScore × Σpoints(PASSED) / Σpoints` (`HALF_UP`, 2 số lẻ) → `DONE`. Xóa thư mục tạm (thử 2 lần; còn sót → dọn khi khởi động lại).
- `runSolution` (20.3): như trên nhưng tổng ≤ 60 s, test không có `expected` → `OK`, `actual` ≤ 64 KB; `Semaphore(2)` giới hạn số lượt chạy đồng thời.
- Không có sandbox ngoài giới hạn thời gian / bộ nhớ / đầu ra: mã sinh viên chạy dưới tài khoản của Server, trong mạng LAN phòng lab (giới hạn ghi trong báo cáo).
- Test: `JavaGraderTest` chạy **thật** javac/java của JDK đang chạy test (đúng, sai, lỗi biên dịch, vòng lặp vô hạn, ngoại lệ, `package`, Scanner, tiếng Việt UTF-8, quá đầu ra, nhiều lớp main, không có mã nguồn, BOM).

### 15.3 `SimilarityAnalyzer` (hàm thuần, test `SimilarityAnalyzerTest`)
- **Bỏ code mẫu:** dòng (đã trim) có trong file `.java` của đề → xóa trắng (giữ số dòng để tô đúng dòng); dòng chỉ gồm dấu (`}`, `{`, `);`…) **không** coi là code mẫu (bỏ sẽ làm méo cấu trúc của mọi bài); file giống hệt 1 file đề → bỏ cả file. Câu lệnh `package` / `import` không tính.
- **Lexer** (`JavaLexer`): bỏ chú thích (giữ riêng để so), tách chuỗi / ký tự / text block / số / tên / từ khóa / toán tử. Token **cấu trúc**: tên → `ID`, literal → `LIT`; token **nguyên văn**: giữ nguyên.
- Bài < 40 token cấu trúc → `skipped` "Bài quá ngắn để so sánh". **Winnowing** k = 6, cửa sổ 4 trên từng file (k-gram không vượt ranh giới file); độ giống = |F(A)∩F(B)| / min(|F(A)|, |F(B)|).
- **Mức nền:** trung vị + phân vị 90 (nội suy tuyến tính) của `structural` mọi cặp; **bất thường** khi `structural ≥ max(0.6, trung vị + 0.25)`.
- **Đặc điểm hiếm chung:** đếm số bài (mọi bài đọc được, kể cả bài ngắn – thận trọng hơn) có mỗi chú thích (chuẩn hóa: bỏ `//` `/*` `*`, gộp khoảng trắng, chữ thường; ≥ 12 ký tự, ≥ 3 chữ cái), tên (≥ 4 ký tự, không thuộc `COMMON_IDENTIFIERS` – tên thông dụng + API Java hay dùng, so không phân biệt hoa thường; không có trong đề), chuỗi (≥ 6 ký tự, không có trong đề); đặc điểm có ở **đúng 2 bài** = hiếm chung của cặp đó. Chỉ xét khi lớp có ≥ 4 bài được so.
- **Mức / lý do:** bảng ở `docs/03` Mục 20.8. Nội dung lý do lấy tối đa 3 chú thích, 8 tên, 3 chuỗi.
- **Đoạn trùng** (20.10): so dãy hash k-gram cấu trúc của từng cặp file, lấy các đoạn trùng dài nhất (tham lam, không chồng lấn), mỗi đoạn ≥ 10 token và có ≥ 3 token chữ (không chỉ dấu ngoặc); đổi sang dòng; gộp đoạn liền nhau; tối đa 300 đoạn.
- **`SimilarityService`**: chạy trên `GradingQueue`; trạng thái `RUNNING` / lỗi giữ trong bộ nhớ; thông tin lần chạy ghi `<workspace.dir>/<id>/similarity.json` (`computedAt`, `compared`, `baseline`, `skipped`); gộp cặp (`merge`, test `SimilarityServiceTest`) trong khóa theo bài tập: giữ `review_*`, cặp đã xem xét nay `NONE` vẫn giữ, cặp `NONE` chưa xem xét / cặp không còn → xóa. Màn so sánh (20.10) đọc lại 2 file zip + đề và tính đoạn trùng khi được gọi (không lưu).

## 16. NGÂN HÀNG CÂU HỎI + MA TRẬN ĐỀ + MÃ ĐỀ THEO CHỖ NGỒI (v1.17, `docs/03` Mục 21, ADR-020)
Agent **không đổi**, không opcode mới. Lớp chính: `QuestionBankService` (REST 21.1–21.9), `ExamVariantService` (gán mã đề, 21.10, 21.11), `SeatVariants` (hàm thuần: công thức tô màu, ít máy nhất, chế độ), `QuestionBankStats` (thống kê khi FINISHED), `ExamShuffler` (`seedKey`, `sections`).

### 16.1 Khóa hạt giống & rút câu theo phần
- `ExamShuffler.seedKey(examData, computerId, variantCode)` = `-variantCode` nếu đề có `variants` và máy đã có mã đề, ngược lại `computerId`. `seed(examId, seedKey)` dùng `seedKey & 0xFFFFFFFF` nên khóa âm hợp lệ và không bao giờ trùng `computerId` (luôn dương).
- `questionsFor` với `sections`: phần thứ s (0-based) → hoán vị Fisher–Yates `questionIds` bằng seed `mix(seed(examId, seedKey) ^ mix(1000 + s))`, lấy `pick` đầu; nối các phần; `shuffle` → xáo toàn bộ bằng `seed(examId, seedKey)`; không xáo → sắp theo vị trí gốc trong `questions`. Không có `sections` → giữ nguyên thuật toán v1.9 (`pickCount` / toàn bộ).
- Phương án: `optionPermutation(examId, seedKey, questionId)` như cũ → mọi máy cùng mã đề thấy cùng thứ tự phương án; khi chấm đổi chữ hiển thị về chữ gốc bằng cùng `seedKey`.

### 16.2 Gán mã đề theo chỗ ngồi (`SeatVariants`, `ExamVariantService`)
- Mã đề `101 + k`, k = 0..K−1. Máy có chỗ (r, c) 0-based: K ≥ 4 → `k = (c + 2r) mod K` (hiệu giữa 2 ô kề nhau – kể cả chéo – ∈ {±1, ±2, ±3}, không chia hết cho K ≥ 4 → 8 máy xung quanh đều khác mã); K = 3 → `(c + 2r) mod 3`; K = 2 → `(r + c) mod 2` (bàn cờ). K = 2, 3: trên/dưới/trái/phải khác mã, chéo có thể trùng. Unit test `ExamV117Test.colouring_20x20_neighboursDiffer` kiểm trên lưới 20×20 với K = 2..8.
- Máy chưa xếp chỗ: theo thứ tự `computerId`, lần lượt nhận mã đề **đang ít máy nhất** (đếm cả máy đã gán và máy có chỗ vừa gán; hòa → mã nhỏ hơn).
- **Lúc bắt đầu** (`ExamService.start`, trong lock phòng): `TransactionTemplate` bao `exams.activate(id)` + `assignAll` (mọi máy của phòng, kể cả offline) → commit → gửi đề. Lỗi `uq_exams_one_active_per_room` → rollback cả việc gán.
- **Máy vào sau** (máy mới vào phòng / kết nối lần đầu khi ca đang chạy): `ensureVariant` lúc phát đề (`StateRestorer` → `startPayload`, cũng trong lock phòng) – có chỗ → công thức, không → ít máy nhất; trùng khóa chính (gán đồng thời) → đọc lại mã đã lưu. Đã gán thì **không bao giờ đổi** (đổi chỗ / kết nối lại / chuyển phòng giữ mã cũ). `onSubmit` dùng cùng `ensureVariant`.
- `START_EXAM.title` ở chế độ MÃ ĐỀ = `"<title> · Mã đề 102"`; không gửi trường nào khác (Agent cũ hiện tiêu đề này).

### 16.3 Ngân hàng câu hỏi (`QuestionBankService`)
- Kiểm 1 câu bằng chính `ExamValidator.validateExamData` (bọc thành đề 1 câu, bỏ `id`/`bankId`/`topic`/`difficulty`) → `content` sạch không có `id`; thông báo lỗi bỏ tiền tố "Câu thứ 1: ".
- `content_hash` (`contentHash`): sha256 hex của `type` + câu hỏi + phương án (bỏ `"A. "`, gộp khoảng trắng, chữ thường) nối bằng `\u0001`. Kiểm trùng trước khi lưu (409 `DUPLICATE` kèm `#id`); va chạm `uq_qbank_owner_hash` khi lưu → cũng 409 (bắt ngoài transaction).
- Quyền: controller gọi `RoomAccessService.requireTeaching(user)` đầu tiên cho mọi endpoint ghi (`TeachingGuardTest`); service kiểm chủ câu hỏi (`owned`) → 403 `FORBIDDEN` "Chỉ người tạo được sửa câu hỏi này".
- Danh sách 21.1: lọc phạm vi bằng JPQL, lọc chủ đề / độ khó / loại / `q` / lệch độ khó và phân trang trong bộ nhớ (ngân hàng của một khoa cỡ vài nghìn câu). 21.2, 21.8, 21.9 dùng projection `Brief` (không tải `content`).
- Tạo đề từ ngân hàng (21.8): `evaluate` (hàm thuần – kiểm từng dòng, chồng phạm vi, thiếu câu) → `buildExamData` (snapshot) → `ExamService.createValidated` (đường tạo chung với 4.1: kiểm tiêu đề / thời gian / phòng + validator chung + audit `CREATE_EXAM`).

### 16.4 Thống kê độ khó thực tế (`QuestionBankStats`)
- Gọi từ `ExamService.finish` **chỉ khi** `markFinished` trả 1 dòng (cổng `ENDING → FINISHED` → đúng 1 lần / ca), sau khi nhả lock phòng, trong transaction riêng (`@Transactional`); lỗi chỉ ghi log, không ảnh hưởng việc kết thúc ca.
- Với mỗi bài nộp: tập câu máy đó nhận (`questionsFor` theo `seedKey`), câu có `bankId` → `attempts + 1`, đúng hoàn toàn (`ExamScoring.isCorrect`, cùng quy tắc chấm) → `correct_count + 1`; mỗi `bankId` có ít nhất 1 lượt nhận → `times_used + 1`. Cập nhật bằng `UPDATE … SET x = x + :n WHERE id = :id` – câu đã bị xóa → 0 dòng, bỏ qua. "Có máy nhận" tính theo **bài nộp** (máy không nộp không biết chắc đã thấy đề).
- Độ khó thực tế tính khi đọc (`actualDifficulty`): `attempts < 10` → `null`; ≥ 0.7 → `EASY`; ≥ 0.4 → `MEDIUM`; còn lại `HARD`.

### 16.5 Kiểm thử
`ExamV117RegressionTest` (ghim kết quả v1.9 trước khi sửa), `ExamV117Test` (validator, `sections`, `seedKey`, payload, tô màu 20×20, ít máy nhất, thống kê, phân tích `byVariant`/`byTopic`, ma trận, hash), `QuestionBankServiceTest` (quyền chủ câu hỏi, trùng, nhập, hàng loạt, tạo đề từ ngân hàng, kiểm ma trận, chủ đề), `ExamVariantFlowTest` (bắt đầu ca MÃ ĐỀ trong transaction, máy vào sau, thống kê 1 lần, 21.10, 21.11), `TeachingGuardTest` (endpoint ghi mới).

---

## 17. ĐIỀU KHIỂN TỪ XA THÍCH ỨNG MẠNG (v1.18, `docs/03` Mục 6 + 17.4, `docs/01` `REMOTE_QUALITY`, ADR-021)
Mạng yếu (Wi-Fi kém, VPN khác mạng) → tự giảm độ phân giải / JPEG / fps của luồng Remote để hình mượt, độ trễ thấp; mạng tốt → tự nâng lại. Không đụng Broadcast UDP và thumbnails. Không luồng / scheduler mới: mọi đánh giá do khung `SCREEN_FRAME` tới.

### 17.1 `RemoteFrameFlow` (mở rộng, giữ API cũ)
- `tryForward(id, bytes)` (bản cũ `tryForward(id)` = 0 byte): khi đã có ack, ghi `{thời điểm forward, byte}` vào hàng đợi FIFO; `ack` lấy phần tử cũ nhất → mẫu RTT. Khung đi trước ack đầu tiên được đếm nhưng **không** có thời điểm (`untimed`) → không cho mẫu sai. Mở lại do quá `STALE_MS` / `reset` → xóa hàng đợi.
- Cửa sổ in-flight `clamp(1 + ceil(deliveredFps × minRtt / 1000 − 0.25), 2, 4)` (số khung cần để lấp "ống" + 1; −0.25 chừa dao động RTT); minRtt20s = RTT nhỏ nhất trong 4 ngăn × 5 s; `deliveredFps` = số ack trong 2 s gần nhất (vòng 48 mốc, < 3 ack → 0); chưa có mẫu RTT / tốc độ → 2. **Dùng fps ĐO ĐƯỢC, không dùng fps mục tiêu 20:** mạng chậm băng thông thì minRtt chứa luôn thời gian truyền 1 khung (khung 280 KB / 1,5 MB/s ≈ 250 ms) – công thức cũ `1 + ceil(minRtt × 20 / 1000)` cho cửa sổ 4 → 4 khung xếp hàng → trễ ~1,1 s (d17); công thức mới cho deliveredFps × minRtt ≈ 1 → giữ 2. VPN 150 ms đủ băng thông: cửa sổ 2 đang giới hạn tốc độ → tích tự tăng → nới 3 → 4. `MAX_IN_FLIGHT = 2` (mặc định / tối thiểu), `MAX_WINDOW = 4`. LAN giữ đúng hành vi v1.8.7.
- `snapshot(id)` đọc rồi xóa thống kê cửa sổ: `forwarded`, `dropped`, `bytesForwarded`, `rttSum/rttCount`, `rttMin`, kèm `minRtt20s` và `window` hiện tại.

### 17.2 `RemoteQualityController` (service, đồng hồ tiêm được)
- Trạng thái / máy: `mode` (map riêng, mặc định `AUTO`, **nhớ tới khi Server khởi động lại**), `level`, `goodWindows`, `windowStart`, `failedAt[level]`, `agentLevel/width/height` (từ `REMOTE_INFO.quality`), số đo cửa sổ gần nhất.
- `onFrame(session)` (từ `RemoteDesktopHandler`, sau `tryForward`): khung đầu của phiên mở cửa sổ (bỏ số liệu cũ); đủ ≥ 2000 ms → `flow.snapshot`, đánh giá:
  - `q = avgRtt − minRtt20s` (độ trễ xếp hàng do băng thông). Không có mẫu RTT (Admin cũ / chưa ack) → **không tự đổi mức**, giữ `goodWindows`.
  - **Xấu:** `q ≥ 150 ms` hoặc (`bỏ ≥ 50%` và `q ≥ 60 ms`) → `failedAt[mức cũ] = now`, `level + 1` (≤ 4), `goodWindows = 0`.
  - **Tốt:** `q ≤ 40 ms` và `bỏ ≤ 20%` → `goodWindows + 1`; đủ **3** cửa sổ → `level − 1`, hoặc **8** nếu mức đích bị hạ trong 60 s qua (chống dao động). Còn lại → `goodWindows = 0`.
  - Chỉ áp dụng khi `AUTO`; chế độ cố định `HIGH/BALANCED/LOW` → mức 0 / 2 / 4, không tự đổi.
  - Mức đổi → `REMOTE_QUALITY {"mode","level"}` cho máy (phiên còn mở). Luôn phát `QUALITY` lên `/topic/remote/{id}/info` (header phòng hiện tại của máy, như `RemoteInfoHandler`).
- `onStartRemote(session)` – gọi ngay sau `START_REMOTE` trong `RemoteSessionManager.addViewer` và `StateRestorer` (khi máy còn người xem): gửi `REMOTE_QUALITY` trạng thái hiện tại (phiên mới: mức 0 / mức của chế độ) + phát `QUALITY`.
- `setMode(session, mode)` – từ `/app/remote/{id}/quality` (`RemoteInputController`, phân quyền `authorize` như `/input`): nhớ chế độ, `level` = 0 (`AUTO`, bắt đầu lại từ nét nhất) hoặc mức cố định, gửi `REMOTE_QUALITY`, phát `QUALITY` ngay. Không audit / activity.
- `reset(id)` – `removeViewer` gỡ người xem cuối, hoặc khung tới khi không còn ai xem: quên trạng thái **trừ chế độ** + `flow.reset`.
- `RemoteInfoHandler`: `REMOTE_INFO.quality` kiểm theo danh sách trắng (`docs/01`) rồi chuyển tiếp trong `MONITORS` + `onAgentQuality` để `QUALITY` mang `agentLevel/width/height`.
- Khóa: mỗi máy 1 khóa trạng thái; `flow` được gọi trong khóa (thứ tự controller → flow, flow không gọi ngược). Gửi TCP / STOMP **ngoài** khóa trạng thái (`ClientSession.send` tự giữ khóa ghi – Single Writer).
- Bean nối bằng setter `setV118(...)` ở `RemoteDesktopHandler`, `RemoteInfoHandler`, `RemoteInputController`, `RemoteSessionManager`, `StateRestorer` (giữ test cũ dựng tay).

### 17.3 Kiểm thử
`RemoteQualityControllerTest` (hạ khi xếp hàng, bỏ khung + q vừa, không đổi khi không có RTT, < 2 s không đánh giá, nâng sau 3 cửa sổ, 8 cửa sổ sau lần hạ gần, cửa sổ trung tính xóa chuỗi tốt, chế độ cố định, nhớ chế độ sau khi hết người xem, phiên mới mức 0, `agentLevel` trong sự kiện, `addViewer` gửi `START_REMOTE` rồi `REMOTE_QUALITY`), `RemoteFrameFlowRttTest` (mẫu RTT, công thức cửa sổ, LAN = 2, VPN = 4, minRtt hết hạn 20 s, khung trước ack đầu, mở lại xóa hàng đợi, Admin cũ), `V118RemoteQualityTest` (opcode, `REMOTE_INFO.quality` kẹp / bỏ, `/quality` phân quyền như `/input`). `RemoteFrameFlowTest` cũ giữ nguyên.
