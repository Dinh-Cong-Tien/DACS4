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
