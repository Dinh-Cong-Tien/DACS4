# ARCHITECTURAL DECISION RECORDS (DECISIONS.MD)

Tài liệu này ghi lại các quyết định kiến trúc cốt lõi đã được thống nhất giữa Giảng viên hướng dẫn (ThS. Nguyễn Thanh Cẩm), Architect và Nhóm phát triển.  
**Lưu ý cho Claude Code:** TUYỆT ĐỐI KHÔNG tự ý đề xuất thay đổi hoặc refactor các quyết định dưới đây.

---

### ADR-001: Không dùng WebRTC cho Screen Broadcasting trong LAN
- **Quyết định:** Sử dụng **UDP Multicast Socket** (`239.255.42.99:5005`) thay vì WebRTC.
- **Lý do:** WebRTC đòi hỏi máy chủ Media Server (SFU/MCU như Kurento/Janus) rất phức tạp và ngốn CPU. Trong mạng LAN phòng lab, UDP Multicast tận dụng trực tiếp switch mạng, gửi 1 gói tin phát tới toàn bộ 50 máy mà băng thông của máy phát vẫn giữ cố định (≤ 5 Mbps, thường ≈ 4,3 Mbps – con số cập nhật ở ADR-009).

### ADR-002: Đóng gói Admin UI bằng Electron Desktop thay vì Web thuần
- **Quyết định:** Sử dụng **Electron + React + TypeScript** cho Admin App.
- **Lý do:** Trình duyệt web thông thường (Chrome/Edge) chạy trong sandbox và bị chặn không thể mở cổng UDP Socket để phát multicast. Electron vừa cho phép giữ code React/TS đúng đề cương, vừa mở được UDP Socket (`dgram`) và lấy luồng màn hình (`desktopCapturer`) qua Node.js/Electron runtime.

### ADR-003: Sử dụng C# .NET cho Workstation Agent thay vì Java
- **Quyết định:** Agent chạy ngầm trên máy trạm viết bằng **C# .NET**.
- **Lý do:** C# tương tác tự nhiên với Windows API (`user32.dll`) qua P/Invoke để cài đặt Low-Level Keyboard Hook (`WH_KEYBOARD_LL`), truy vấn WMI chống máy ảo và gọi `SendInput`. Java chạy JVM sẽ chiếm quá nhiều RAM (150MB+) và rất dễ crash khi gọi JNI/C++.

### ADR-004: Giao thức Socket TCP có Header cố định 8 bytes
- **Quyết định:** Toàn bộ gói tin TCP giữa Agent và Server phải có Header định dạng:  
  `[Magic: 2B (0x4C4D)] [Opcode: 2B] [PayloadLength: 4B]`.
- **Lý do:** Ngăn chặn triệt để hiện tượng "dính gói" (TCP Packet Sticking) và phân mảnh gói tin khi gửi các frame hình ảnh màn hình lớn. Không bao giờ gửi chuỗi text trần hay dùng `readLine()`.

### ADR-005: Lưu trữ đề thi dưới dạng JSONB trong PostgreSQL
- **Quyết định:** Lưu nội dung câu hỏi trắc nghiệm dưới dạng `JSONB` trong bảng `exams` thay vì tạo 5-6 bảng quan hệ (`questions`, `options`, `answers`...).
- **Lý do:** Tiết kiệm thời gian code CRUD trong lịch 24 ngày (07/11 – 30/11/2026); tận dụng thế mạnh xử lý JSON nhị phân siêu tốc của PostgreSQL 15+.

### ADR-006: Nguyên tắc Zero-Knowledge Exam Payload
- **Quyết định:** Gói tin đề thi gửi từ Server xuống máy trạm tuyệt đối KHÔNG chứa trường `correctAnswer` (hay bất kỳ dạng nào của đáp án đúng).
- **Lý do:** Đảm bảo an toàn phòng thi. Thí sinh dù có bắt gói tin mạng qua Wireshark cũng không thể đọc được đáp án đúng. Mọi thao tác chấm điểm thực hiện trên Central Server.

### ADR-007: Cơ chế an toàn bắt buộc (Fail-Safe Watchdog 15s)
- **Quyết định:** Agent bắt buộc phải có Timer đếm ngược 15 giây tự mở khóa nếu mất kết nối tới Central Server.
- **Lý do:** Ngăn ngừa việc máy tính phòng lab trường học bị khóa cứng vĩnh viễn khi Server sập hoặc đứt cáp mạng.

---

## BỔ SUNG v1.1 (07/11/2026) – Chốt các điểm còn mở để tránh lỗi khi triển khai
> Các ADR dưới đây **không thay đổi** ADR-001 → ADR-007, chỉ làm rõ chi tiết hiện thực.

### ADR-008: Agent là ứng dụng WinForms chạy trong phiên người dùng, KHÔNG phải Windows Service
- **Quyết định:** Agent là ứng dụng WinForms ẩn (icon khay), tự khởi động cho mọi tài khoản qua khóa registry `HKLM\Software\Microsoft\Windows\CurrentVersion\Run`, chạy với quyền của người đăng nhập (không dùng Scheduled Task "At log on" vì nếu không khai báo `/RU`, task chỉ chạy cho đúng tài khoản đã cài). Chấp nhận giới hạn: không điều khiển/kill được tiến trình chạy quyền admin.
- **Lý do:** Windows Service chạy ở Session 0 (cô lập) nên không thể hiển thị Kiosk/Lock form, không hook được bàn phím và không chụp được màn hình của người dùng. Low-level keyboard hook còn cần thread có message loop, mà WinForms có sẵn.

### ADR-009: Datagram Multicast chia mảnh ≤ 1200 bytes; tiêu chí băng thông là "không đổi theo số máy nhận"
- **Quyết định:** Mỗi frame JPEG được chia thành các mảnh ≤ 1200 bytes với header 12 bytes (`docs/01` Mục 7). Phát 1280×720, 10 fps, JPEG chất lượng thích ứng; mục tiêu ≤ 5 Mbps.
- **Lý do:** Frame JPEG 720p thường vượt giới hạn ~64KB của 1 gói UDP, gửi nguyên frame sẽ lỗi. Mảnh nhỏ hơn MTU tránh phân mảnh IP (mất 1 mảnh IP = mất cả datagram). Băng thông phụ thuộc nội dung màn hình (trường hợp thường ≈ 4,3 Mbps); để luôn ≤ 5 Mbps, bên phát dùng ngân sách byte 560 KB/s (`docs/06` Mục 1) – màn hình nhiều chi tiết chỉ làm giảm fps. Luận điểm khoa học của ADR-001 là băng thông máy phát **O(1)** theo số máy nhận, và đó là điều được đo trong Benchmark 1.

### ADR-010: Frame Remote qua STOMP dạng Base64 trong JSON; WebSocket thuần, không SockJS
- **Quyết định:** `/topic/remote/{id}` mang `{computerId, seq, jpegBase64}`. Admin kết nối `ws://.../ws-lab` trực tiếp bằng `@stomp/stompjs`.
- **Lý do:** Binary frame qua STOMP/SockJS dễ lỗi encoding và khó debug. Base64 tăng ~33% kích thước, chấp nhận được trong LAN. Electron hỗ trợ WebSocket native nên không cần SockJS fallback. Bắt buộc nới `sendBufferSizeLimit` (chiều Server → Admin) lên 4MB, nếu không Server sẽ đóng WebSocket khi Admin nhận frame chậm. (`messageSizeLimit` chỉ áp dụng cho chiều Admin → Server, giữ mặc định.)

### ADR-011: `db/init.sql` là nguồn schema duy nhất; Hibernate chỉ `validate`
- **Quyết định:** Docker chạy `db/init.sql`; Spring Boot đặt `ddl-auto=validate`, `sql.init.mode=never`.
- **Lý do:** Tránh 2 nguồn schema lệch nhau (Hibernate tự tạo bảng khác DDL). Mount file `.md` làm script SQL sẽ làm Postgres khởi tạo thất bại.

### ADR-012: Chốt Agent dùng .NET 8 (`net8.0-windows`)
- **Quyết định:** Không dùng .NET Framework 4.8.
- **Lý do:** Cần `Stream.ReadExactly`, `BinaryPrimitives`, `System.Text.Json`, publish single-file self-contained (không cần cài runtime trên máy lab). Chỉ dùng một nền tảng thì code và tài liệu không bị lệch API.

### ADR-013: Thuật toán bổ sung (10/11/2026) – không thêm opcode, không thêm hạ tầng
- **Quyết định:** Áp dụng 5 thuật toán có chi phí thấp, đều có unit test:
  1. Fisher–Yates tất định để xáo đề theo máy (`docs/05` Mục 5).
  2. XOR parity FEC cho Multicast (`docs/01` Mục 7.1).
  3. Phát hiện thay đổi frame bằng lưới luma 160×90, có keyframe 1s, cho Remote và bài giảng (`docs/04` Mục 5, `docs/06` Mục 1).
  4. Sliding Window Log chống dò mật khẩu (`docs/07` Mục 4).
  5. Jitter khi Agent kết nối lại (`docs/04` Mục 1).
- **Lý do:** Mỗi thuật toán giải một vấn đề đo được:
  - Gian lận nhìn bài máy bên cạnh.
  - ~35% frame bị bỏ khi mạng mất 1% gói.
  - Băng thông/CPU phí khi màn hình đứng yên.
  - Dò mật khẩu.
  - 50 Agent dồn kết nối khi Server bật lại.
- **Tuân thủ No Over-Engineering:**
  - Không thêm thư viện, dịch vụ hay opcode nào.
  - Parity dùng `ChunkIndex ≥ ChunkCount`, nên bên nhận cũ tự bỏ qua.
  - Xáo đề không cần cột DB mới.

### ADR-014: Triển khai khác mạng bằng mạng LAN ảo (ZeroTier), không sửa giao thức (12/11/2026, v1.4)
- **Bối cảnh:** Cần thử và demo khi máy giáo viên và máy sinh viên không cùng LAN, ví dụ ở hai nhà khác nhau. Ba chức năng dựa vào broadcast/multicast (tự tìm Server, phát bài giảng, Wake-on-LAN) không đi qua router. NAT/CGNAT chặn kết nối đi vào.
- **Quyết định:**
  1. Giải quyết **ở tầng mạng**: hai máy tham gia một mạng ZeroTier (VPN overlay **tầng 2**). Hệ thống giữ nguyên giao thức, opcode, cổng.
  2. Phương án dự phòng: mạng định tuyến hoặc VPN tầng 3 (Tailscale), kèm `--server <IP>` (có từ v1.3).
  3. **Cấm port forwarding** cổng 8888/8080 ra Internet.
  4. Thêm công cụ chỉ đọc `scripts\check_connection.bat`.
- **Lý do:**
  - ZeroTier chuyển được broadcast/multicast nên giữ được tự tìm Server và phát bài giảng. Tailscale/WireGuard là tầng 3, mất cả hai chức năng này.
  - Kênh TCP/HTTP của LabMaster không mã hóa. VPN mã hóa đầu cuối bảo vệ kênh này khi đi qua Internet; port forwarding thì phơi `SecretToken` và JWT ra Internet.
  - Không thêm dịch vụ đám mây vào **hệ thống** (Luật No Over-Engineering): ZeroTier chỉ là công cụ mạng cài ngoài, gỡ ra thì hệ thống vẫn chạy trong LAN như cũ.
- **Hệ quả:**
  - Qua Internet, multicast được ZeroTier nhân bản tới từng máy nhận, nên mất ưu điểm O(1). Benchmark 1 chỉ đo trong LAN thật.
  - Wake-on-LAN không chạy khác mạng.
  - Chỉ tiêu độ trễ/fps của TC06/TC07 chỉ cam kết trong LAN.
  - Chi tiết: `docs/09`, task `tasks/sprint_7_remote_network/`, TC18–TC21.

### ADR-015: Chiếu màn hình sinh viên tái dùng luồng Remote + kênh Multicast (13/11/2026, v1.6)
- **Bối cảnh:** Giáo viên muốn cả lớp xem bài làm của một sinh viên (Student Showcase).
- **Quyết định:** Admin App lấy frame JPEG của luồng Remote sẵn có (Agent → Server → `/topic/remote/{id}`), vẽ lên canvas rồi đưa vào **đúng pipeline phát bài giảng** (frame diff, ngân sách 560 KB/s, JPEG thích ứng, UDP Multicast). Server chỉ thêm `sourceComputerId` vào `broadcast/start` và luôn loại máy nguồn khỏi danh sách nhận. `START_REMOTE` có payload tùy chọn `{showcase}` để Agent đổi chữ nhãn minh bạch.
- **Lý do:** Không thêm opcode, không cho Agent tự phát Multicast (Agent không cần socket gửi UDP, không phải đổi tường lửa máy sinh viên); một chỗ kiểm soát băng thông duy nhất ở Admin App.
- **Hệ quả:** Hình đi 2 chặng (Agent → Server → Admin → Multicast), trễ thêm ~100–200 ms so với Remote; Admin App phải đang chạy suốt buổi chiếu (như phát bài giảng).

### ADR-016: Hẹn giờ chạy trong Server, bỏ lỡ thì không chạy bù (13/11/2026, v1.6)
- **Quyết định:** `ScheduleRunner` (Spring `@Scheduled`, 20 s) trong chính Server; lịch lưu ở bảng `schedules`; giờ theo `labmaster.timezone` (mặc định `Asia/Ho_Chi_Minh`). Lịch đến hạn mà Server không chạy quá 5 phút → ghi "Bỏ lỡ", **không** chạy bù. Quyền của người tạo được kiểm lại tại thời điểm chạy.
- **Lý do:** Không thêm Quartz/cron ngoài (Luật No Over-Engineering). Chạy bù một lệnh Tắt máy/Khóa máy vài giờ sau là nguy hiểm hơn bỏ lỡ.
- **Hệ quả:** Server phải chạy liên tục để lịch hoạt động; độ chính xác ±20 s.

### ADR-017: Kiểm soát ứng dụng chặn ứng dụng ở Agent, có danh sách bảo vệ cứng (13/11/2026, v1.6)
- **Quyết định:** Thêm 2 opcode `APP_POLICY 0x0060` / `APP_BLOCKED 0x0061` (`docs/01`). Agent tự kiểm tra tiến trình 2 s/lần trên luồng nền (không chờ lệnh từ Server từng lần), chỉ trong phiên Windows của sinh viên. Có **danh sách bảo vệ cứng** (tiến trình hệ thống, `explorer.exe`, chính Agent) không bao giờ bị tắt. Chế độ "Chỉ cho phép" chỉ đụng ứng dụng có cửa sổ. Fail-safe 15 s → tạm ngưng chặn.
- **Lý do:** Gửi lệnh `KILL_PROCESS` từ Server cho từng ứng dụng là chậm và phụ thuộc mạng; chặn ở Agent tức thời. Danh sách bảo vệ ngăn giáo viên vô tình làm sập máy sinh viên. Tạm ngưng khi mất Server cùng tinh thần Luật Fail-Safe (máy không bị kẹt khi hệ thống lỗi).
- **Hệ quả:** Sinh viên đổi tên file `.exe` có thể né chế độ "Chặn danh sách" – chế độ "Chỉ cho phép" chặt hơn; ghi rõ trong giới hạn của báo cáo. Đây là phần "Blacklist Process Watchdog" (NICE TO HAVE) trước đây.

### ADR-018: Tách nghiệp vụ Admin (quản trị hệ thống, giám sát đào tạo chỉ đọc) và Giảng viên (điều hành giảng dạy) (03/12/2026, v1.14)
- **Bối cảnh:** Từ v1.5 `RoomAccessService` cho `ROLE_ADMIN` qua mọi kiểm tra, nên quản trị viên làm được mọi việc của giảng viên (mở ca thi, bắt đầu buổi, điểm danh, phát bài, thu bài…). Hai vai trò bị trộn: nhật ký không phân biệt "ai dạy", và một thao tác nhầm của quản trị viên có thể cắt ngang buổi học đang chạy.
- **Quyết định:**
  1. `ROLE_ADMIN` = quản trị hệ thống: tài khoản, phòng, máy, cảnh báo, lịch vận hành (`WAKE_ON_LAN`, `SHUTDOWN`, `LOCK_SCREEN`, `UNLOCK_SCREEN`), nhật ký, hỗ trợ kỹ thuật (Remote, tiến trình, nguồn, khóa / mở máy, `SEND_MESSAGE` làm thông báo toàn hệ thống), dừng phát khẩn cấp (`broadcast/stop`, kể cả `force`), sơ đồ phòng. **Đọc được mọi dữ liệu đào tạo** (giám sát).
  2. `ROLE_TEACHER` = điều hành giảng dạy ở phòng được phân công. Thêm ký hiệu quyền `TEACHING` (`docs/03` Mục 0); `RoomAccessService.requireTeaching(user)` (static) gọi **đầu tiên** trong controller → ADMIN nhận 403 `FORBIDDEN` `"Quản trị viên chỉ giám sát – thao tác giảng dạy do giảng viên thực hiện"`.
  3. Hẹn giờ: hành động giảng dạy (`START_EXAM`, `END_EXAM`, `START_SESSION`, `END_SESSION`, `FOCUS_ON`, `FOCUS_OFF`) – ADMIN không tạo / sửa / bật-tắt / chạy ngay được; lúc chạy, người tạo nay là ADMIN → không chạy, ghi `last_result`. ADMIN **vẫn xóa được** lịch này (dọn dẹp lịch mồ côi, vd. của giảng viên đã được nâng thành ADMIN – không có cách nào khác để gỡ).
  4. Không có lệnh `POST /computers/commands` nào là thao tác giảng dạy; STOMP `/app/remote/**` là hỗ trợ kỹ thuật → giữ nguyên. Trả lời 1 máy (`POST /computers/{id}/messages`) và hạ tay là giảng dạy → chặn.
- **Lý do:** Chặn ở một hàm duy nhất, không thêm role / bảng / cột (Luật No Over-Engineering). Dùng 403 `FORBIDDEN` (lỗi role) thay vì `ROOM_FORBIDDEN` để Admin App không hiểu nhầm là mất phân công phòng và tải lại danh sách phòng.
- **Hệ quả:** Muốn dạy, quản trị viên dùng một tài khoản `ROLE_TEACHER` riêng. Admin App phải ẩn / vô hiệu nút giảng dạy với ADMIN. `TeachingGuardTest` bắt buộc mọi endpoint ghi mới của các controller giảng dạy được phân loại TEACHING hoặc miễn.

### ADR-019: Độ giống bài lập trình chỉ là gợi ý "cần xem", so với mức chung của lớp – không bao giờ tự kết luận chép bài (05/12/2026, v1.16)
- **Bối cảnh:** Bài tập Java được chấm tự động và so độ giống giữa các bài nộp. Nhưng bài thực hành đơn giản thường có lời giải gần như giống hệt nhau; đề có code mẫu; cả lớp học cùng một cách viết. Một ngưỡng tuyệt đối ("giống ≥ 80% = chép") sẽ gắn cờ gần hết lớp và đổ oan sinh viên.
- **Quyết định:**
  1. Hệ thống **không** kết luận chép bài và **không** tự trừ điểm. Mỗi cặp chỉ có mức `HIGH` ("Nghi vấn cao – cần xem") / `REVIEW` ("Cần xem") / `LOW` ("Giống ở mức thường gặp") kèm **lý do cụ thể**; giảng viên xem 2 bài cạnh nhau (tô đoạn trùng) rồi tự chọn "Không chép – giống do đề" hoặc "Nghi chép" + ghi chú.
  2. Bỏ code mẫu của đề trước khi so; bài < 40 token không xếp mức.
  3. So **tương đối với lớp**: cặp chỉ "bất thường" khi `structural ≥ max(0.6, trung vị + 0.25)`. Cả lớp giống nhau → trung vị cao → không cặp nào bị đẩy lên.
  4. Dấu hiệu mạnh là **đặc điểm hiếm chung** – chú thích, tên biến / hàm lạ, chuỗi chỉ đúng 2 bài này có (tên phổ biến không tính; lớp < 4 bài được so thì không xét vì "chỉ 2 bài có" không mang thông tin). `HIGH` cần **cả** bất thường **và** (giống nguyên văn ≥ 80% hoặc ≥ 3 đặc điểm hiếm).
  5. Thuật toán tự viết, chạy trong Server (lexer Java đơn giản + winnowing k = 6, w = 4) – không dùng dịch vụ ngoài (Luật No Over-Engineering, dữ liệu bài làm không rời LAN).
- **Lý do:** Tránh đổ oan là ưu tiên số một; một chỉ số độ giống không phân biệt được "chép" với "lời giải tự nhiên duy nhất". Mức nền của lớp và đặc điểm hiếm là những tín hiệu giảng viên vẫn dùng khi tự chấm tay.
- **Hệ quả:** Có thể bỏ sót cặp chép khéo (đổi tên + đổi cấu trúc) hoặc cặp chép trong một lớp mà ai cũng giống nhau – chấp nhận được vì công cụ chỉ hỗ trợ, không thay giảng viên. Admin App luôn hiện câu nhắc nguyên tắc ở tab "Độ giống".

### ADR-020: Ngân hàng câu hỏi được SAO CHÉP vào đề; mã đề tô màu theo chỗ ngồi; một khóa hạt giống `seedKey`; thống kê khi FINISHED (05/12/2026, v1.17)
- **Bối cảnh:** Giảng viên cần soạn câu hỏi một lần rồi dùng lại cho nhiều ca thi, tạo đề theo ma trận (chủ đề × độ khó), và chọn giữa "mỗi máy một đề ngẫu nhiên" hoặc "K mã đề xếp theo chỗ ngồi để máy cạnh nhau khác mã". Agent không được đổi; đề cũ phải chạy y hệt.
- **Quyết định:**
  1. **Snapshot:** tạo ca thi từ ngân hàng sao chép nguyên câu (kèm `bankId`, `topic`, `difficulty`) vào `exams.exam_data` (mỗi dòng ma trận → 1 `section` gồm mọi câu ứng viên, `pick = count`), rồi đi đúng đường tạo ca thi thường + validator chung. Ca thi không tham chiếu sống tới `question_bank`.
  2. **Một khóa hạt giống:** mọi phép xáo / rút câu dùng `seedKey` – `computerId` (chế độ thường) hoặc `-variantCode` (chế độ MÃ ĐỀ), qua **một** hàm `ExamShuffler.seedKey`. Không lưu đề đã xáo; tính lại được ở phát đề, khôi phục, chấm, phân tích, xem trước. Chỉ lưu bảng nhỏ `exam_variant_assignments` (mã đề của từng máy, gán 1 lần, không đổi).
  3. **Tô màu chỗ ngồi:** `k = (c + 2r) mod K` với K ≥ 4 (8 máy xung quanh khác mã, vì hiệu 2 ô kề ∈ {±1, ±2, ±3}); K = 3 cùng công thức, K = 2 bàn cờ `(r + c) mod 2` (chỉ đảm bảo trên/dưới/trái/phải); máy chưa xếp chỗ → mã ít máy nhất. Gán ở `start` trong cùng transaction `DRAFT → ACTIVE` (trong lock phòng), máy vào sau gán lười khi phát đề.
  4. **Thống kê độ khó thực tế** cộng dồn vào `question_bank` **một lần** khi ca chuyển `FINISHED` (sau cổng `ENDING → FINISHED`), dùng đúng quy tắc chấm từng câu; độ khó thực tế tính khi đọc, cần ≥ 10 lượt.
- **Lý do:**
  - Snapshot giữ đề đã thi **bất biến** (sửa / xóa câu trong kho không làm sai điểm, phân tích, khiếu nại của ca cũ), và tái dùng toàn bộ cơ chế v1.9 (validator, chấm, Zero-Knowledge, phân tích) thay vì viết đường thứ hai. Kho câu của đề (≤ 500 câu, ≤ 6 MB) đủ cho ma trận thực tế.
  - `seedKey` âm biến "mã đề" thành "một máy ảo": cùng thuật toán tất định, không cần lưu hoán vị, không đổi đề cũ (`seedKey = computerId` → kết quả từng byte như trước, có test hồi quy).
  - Công thức tô màu là hàm thuần O(1), không cần thuật toán tô đồ thị, Admin App tính lại được để vẽ sơ đồ dự kiến; gán một lần để đổi chỗ / kết nối lại không làm thí sinh đổi đề giữa giờ.
  - Cập nhật thống kê ở FINISHED (không phải mỗi lần nộp) tránh ghi CSDL trong lock phòng lúc cả lớp nộp, không đếm hai lần khi nộp lại / ca bị kết thúc hai lần, và chỉ tính bài đã chấm xong.
- **Hệ quả:** Đề lưu lớn hơn (cả kho câu ứng viên). Thống kê chỉ có sau khi ca kết thúc; ca bị xóa trước khi FINISHED không đóng góp. "Có máy nhận" tính theo bài nộp. Với K = 2, 3 máy ngồi chéo có thể cùng mã (Admin App ghi chú "Từ 4 mã đề trở lên, cả máy ngồi chéo cũng khác mã đề"). ADMIN chỉ đọc ngân hàng (ADR-018).


### ADR-021: Điều khiển từ xa thích ứng mạng – Server đo RTT / độ trễ xếp hàng, Agent tự hạn chiều lên, cửa sổ theo BDP, bảng mức cố định (06/12/2026, v1.18)
- **Bối cảnh:** Điều khiển từ xa qua Wi-Fi kém hoặc VPN (ZeroTier, khác mạng) bị trễ / giật. v1.8.7 chỉ **bỏ khung** khi đường tới Admin đầy (tối đa 2 khung đang đi): độ trễ thấp nhưng fps tụt mạnh trên VPN (RTT 150 ms → 2 khung / 150 ms ≈ 13 fps lý thuyết, thực tế thấp hơn) và mỗi khung vẫn là JPEG 1920×1080 nặng. Giảng viên cũng không thấy độ trễ / mức chất lượng.
- **Quyết định:**
  1. **Server là nơi đo và quyết định mức** (`RemoteQualityController`): RTT = forward khung → ack của chính khung đó (FIFO thời điểm trong `RemoteFrameFlow`); tín hiệu điều khiển là **độ trễ xếp hàng** `q = RTT trung bình − RTT nhỏ nhất 20 s`, không phải RTT tuyệt đối. Hạ 1 mức khi `q ≥ 150 ms` (hoặc bỏ ≥ 50% khung và `q ≥ 60 ms`), nâng 1 mức sau 3 cửa sổ 2 s tốt (8 cửa sổ nếu mức đích vừa bị hạ trong 60 s). Gửi `REMOTE_QUALITY {"mode","level"}` (opcode mới `0x001C`).
  2. **Agent có bộ tự hạn chiều lên** (`RemoteQualityGovernor`): đo thời gian `stream.Write` và tỉ lệ khung bỏ; mức hiệu lực (AUTO) = max(mức Server, mức Agent).
  3. **Cửa sổ in-flight theo tích băng thông × độ trễ** `clamp(1 + ceil(deliveredFps × minRtt / 1000 − 0.25), 2, 4)` thay cho hằng số 2 (dùng fps đo được – bản đầu dùng fps mục tiêu 20 làm mạng chậm băng thông bị nới cửa sổ 4 và trễ ~1,1 s, phát hiện bằng test d17).
  4. **Bảng 5 mức cố định** (khung tối đa, JPEG min–max, fps, ngân sách byte/s – `docs/01`), chế độ `AUTO / HIGH / BALANCED / LOW` do giảng viên chọn, nhớ theo máy tới khi Server khởi động lại.
- **Lý do:**
  - RTT tuyệt đối không phân biệt "đường xa" (VPN 150 ms nhưng băng thông đủ – không cần giảm nét) với "đường nghẽn"; `q` chỉ tăng khi khung xếp hàng vì thiếu băng thông → giảm đúng lúc, không giảm oan trên VPN tốt. Admin cũ không ack → không có mẫu → giữ nguyên mức (hành vi v1.17).
  - Server chỉ thấy đoạn Server → Admin; khi **chiều lên của máy trạm** chậm, khung tới Server ít đi nhưng RTT vẫn đẹp → cần Agent tự hạn (đo ngay chỗ bị chặn: `Write`). Hai vòng độc lập, lấy max, không cần trao đổi thêm gói.
  - Cửa sổ cố định 2 giới hạn fps ≈ 2 / RTT; cửa sổ theo BDP giữ ~20 fps khi RTT cao mà băng thông đủ, nhưng LAN (< 50 ms) vẫn đúng 2 như v1.8.7 (không làm tăng trễ ở phòng máy). Trần 4 chặn hàng đợi dài.
  - Bảng mức cố định dễ kiểm thử, dễ giải thích cho giảng viên ("Cân bằng 1280×720"), đổi mức là bước rời rạc có chống dao động; mức 0 = đúng v1.17. Tránh vòng điều khiển liên tục (bitrate tùy ý) khó dự đoán và khó test.
  - Đánh giá do khung tới (không luồng / scheduler mới), gửi gói ngoài khóa trạng thái (Luật Single Writer giữ nguyên). Không Redis / dịch vụ ngoài (Luật No Over-Engineering).
- **Hệ quả:** Tương thích ngược: Agent cũ bỏ qua opcode lạ (chỉ giảm fps như v1.8.7), Server cũ không gửi `REMOTE_QUALITY` (Agent mới ở mức 0 / chỉ tự hạn chiều lên), Admin cũ không ack (không đổi mức). RTT đo gồm cả thời gian Admin giải mã khung – Admin chậm cũng được coi là "mạng chậm" (chấp nhận: giảm nét vẫn giúp hình mượt). Không áp dụng cho Broadcast UDP và thumbnails.
