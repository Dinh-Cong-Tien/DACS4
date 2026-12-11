# HYBRID LABMASTER

> **Hệ thống Quản lý, Giám sát, Điều khiển và Phòng thi An toàn trong Mạng LAN**
> Đồ án Cơ sở 4 (1TC) - Khoa Khoa học Máy tính - Trường ĐH CNTT&TT Việt - Hàn (VKU)
> **Sinh viên thực hiện:** Đinh Công Tiến (Developer) & Thái Hoài Vũ (Tester / PM)
> **Giảng viên hướng dẫn:** ThS. Nguyễn Thanh Cẩm

---

## 🌟 TỔNG QUAN HỆ THỐNG
**Hybrid LabMaster** là giải pháp quản trị toàn diện cho phòng máy tính trường học trong mạng LAN, gồm:
1. **Quản lý & Giám sát thời gian thực:** Online/Offline, % CPU, % RAM, Disk, danh sách tiến trình của 40–50 máy trạm; khóa/mở khóa, khởi động lại, tắt máy từ xa.
2. **Hỗ trợ kỹ thuật từ xa (Remote Desktop 1-1):** xem màn hình và điều khiển chuột/phím qua TCP + WebSocket, độ trễ < 300ms.
3. **Phát sóng màn hình bài giảng (Screen Broadcasting):** dùng **UDP Multicast trong LAN**, băng thông máy phát không tăng theo số máy nhận và không đi qua Central Server.
4. **Chế độ phòng thi an toàn (Safe Exam Kiosk):** lấy cảm hứng từ *SafeExamBrowser (SEB)*: khóa Windows (chặn `Alt+Tab`, phím `Windows`...), Anti-VM qua WMI, phát hiện nhiều màn hình, chấm điểm tự động trên Server (đề gửi xuống không kèm đáp án).
5. **Cơ chế an toàn (Fail-Safe Recovery):** tự mở khóa máy trạm nếu mất kết nối Server ≥ 15 giây.

---

## 🏗️ CẤU TRÚC DỰ ÁN
```text
DACS4/
├── server/          # Central Server Java 17 (Spring Boot 3.x, TCP 8888, HTTP/WebSocket 8080)
├── agent/           # Windows Agent C# .NET 8 WinForms (chạy trong phiên người dùng, Win32 Hooks, WMI)
├── admin-app/       # Admin Desktop App (Electron + React 18 + TypeScript + TailwindCSS)
├── db/init.sql      # Script khởi tạo CSDL (nguồn schema DUY NHẤT)
├── tools/mock-agent # Python Mock Agent để test Server không cần máy Windows
├── docs/            # Đặc tả kỹ thuật v1.1 (Protocol, DB, API, Agent, Server, Electron, Fail-safe, Test)
├── tasks/           # Task nguyên tử chia theo 6 Sprint
├── scripts/         # Script khởi động 1-click
├── ARCHITECTURE.md  # Bản đồ kiến trúc 1 trang
├── REQUIREMENTS.md  # Đặc tả yêu cầu hệ thống
├── DECISIONS.md     # Quyết định kiến trúc (ADR-001 → ADR-012)
├── PROGRESS.md      # Tiến độ Sprint, Bảng nghiệm thu & Nhật ký lỗi
└── CLAUDE.md        # Chỉ dẫn cho AI Coding Agent (Claude Code)
```

---

## 🚀 HƯỚNG DẪN KHỞI CHẠY NHANH (QUICK START)

### 0. Chuẩn bị
- Docker Desktop, JDK 17, .NET 8 SDK, Node.js 20 LTS, Python 3.
- Tạo file cấu hình ở thư mục gốc:
  ```bat
  copy .env.example .env
  ```

### 1. Khởi động CSDL PostgreSQL
```bash
docker compose up -d postgres
```
- Docker tự chạy `db/init.sql` **khi volume còn trống**. Cần khởi tạo lại từ đầu: `docker compose down -v` rồi chạy lại lệnh trên.
- Không dùng Docker (PostgreSQL cài trực tiếp): chạy `scripts\setup_db_local.bat`. Script hỏi mật khẩu tài khoản `postgres`, tạo user `labmaster`, tạo database `hybrid_labmaster` rồi chạy `db/init.sql`.
- Tài khoản mẫu: `admin` / `Password@123` (ROLE_ADMIN), `teacher` / `Password@123` (ROLE_TEACHER).

### 2. Khởi chạy Central Server (Java)
```bash
cd server
./mvnw spring-boot:run
```
Phải chạy từ thư mục `server/` để Spring đọc được `../.env`.

> **Windows, đường dẫn có dấu tiếng Việt** (vd `D:\Dữ liệu ổ C\...`): `spring-boot:run` báo `ClassNotFoundException: ...LabMasterApplication` do file classpath tạm bị sai mã hóa. Dùng `scripts\run_server.bat`: script đóng gói JAR (`mvnw package`) rồi chạy `java -jar` ngay tại thư mục project. Hai lệnh này không bị lỗi đường dẫn có dấu và **không tạo ổ đĩa ảo**. Thêm `--no-build` để chạy lại JAR đã đóng gói.

Server lắng nghe:
- TCP Socket: `0.0.0.0:8888`
- HTTP REST & WebSocket: `http://localhost:8080` (STOMP endpoint `ws://localhost:8080/ws-lab`)

### 3. Khởi chạy Admin Desktop App
```bash
cd admin-app
npm install
npm run electron:dev
```

### 4. Khởi chạy Workstation Agent (Windows)
```bat
scripts\run_agent.bat
```
- Script tự tìm .NET 8 SDK, build Agent rồi chạy `LabAgent.exe`. Máy chạy Agent sẽ **nhận lệnh thật** từ giáo viên: khóa màn hình, tắt máy, chế độ thi. Nếu mất kết nối Server quá 15 giây, Agent tự mở khóa.
- **Tự tìm Server (v1.3):** mặc định `"ServerHost": "auto"`. Agent phát gói UDP 8889 trong mạng LAN, Server trả lời kèm mã chứng thực HMAC. Vì vậy không cần sửa IP trong cấu hình.
- Server ở khác subnet/VLAN: chạy `scripts\run_agent.bat --server 192.168.1.10 --room 1`, hoặc ghi IP vào `appsettings.json`.
- `SecretToken` phải trùng với `AGENT_HANDSHAKE_SECRET` trong `.env`.

### 5. Mở tường lửa khi chạy trên nhiều máy (bắt buộc)
Xem `docs/07_FAILSAFE_AND_SECURITY.md` Mục 5: mở TCP 8888/8080 và UDP 8889 (dò tìm Server) trên máy chủ, UDP 5005 trên máy trạm, mạng đặt **Private**, dùng **mạng dây** khi demo Multicast.

### 5b. Chạy khi hai máy KHÁC MẠNG (v1.4 – `docs/09`)
- **Khác subnet trong cùng hệ thống mạng:** chạy `scripts\run_agent.bat --server <IP Server>`.
- **Qua Internet (2 nhà khác nhau):**
  1. Cả 2 máy cài **ZeroTier** và join cùng một Network ID. Chủ mạng tick **Auth** cho cả hai.
  2. Card ZeroTier đặt profile **Private**.
  3. Máy Agent kiểm tra đường mạng: `scripts\check_connection.bat <IP ZeroTier của Server>`.
  4. Chạy `run_agent.bat` (tự tìm Server) hoặc `run_agent.bat --server <IP ZeroTier>`.
  5. Admin App → Cài đặt → card phát bài giảng = IP ZeroTier.
- **Không mở port router (port forwarding) ra Internet:** kênh TCP không mã hóa.
- Không tự tìm Server, phát bài giảng và Wake-on-LAN khi khác mạng: xem ma trận ở `docs/09` §3.

### 6. Đóng gói & cài đặt phòng lab (Task 6.1)
`scripts\build_release.bat` (cần .NET 8 SDK, JDK 17+, Node.js 18+) sinh thư mục `release\`; mỗi thư mục con có `HUONG_DAN.txt`. Đóng gói riêng 1 phần: `build_release.bat agent | server | admin`.

| Thư mục | Nội dung | Cài ở |
| :--- | :--- | :--- |
| `release\Server\` | `labmaster-server.jar`, `start_server.bat`, `.env.example`, `setup_db_local.bat`, `db\init.sql` + `db\migrations\`, `setup_server_firewall.bat` | Máy chủ (cần Java 17+, PostgreSQL 15+) |
| `release\Agent\` | `LabAgent.exe` (self-contained, không cần .NET), `appsettings.json`, `install_agent.bat`, `uninstall_agent.bat`, `check_connection.bat` | Mọi máy trạm trong phòng lab |
| `release\AgentApp\` | Agent "chế độ ứng dụng" cho máy ở mạng khác (không cần Administrator) | Máy ở nhà / khác mạng |
| `release\AdminApp\` | `AdminApp-Setup.exe` (NSIS, kèm âm thanh cảnh báo và đề mẫu) | Máy giảng viên / quản trị |

- **Máy chủ** (chép cả thư mục `release\Server\`, không cần mã nguồn):
  1. `setup_db_local.bat` – tạo user `labmaster` + database `hybrid_labmaster` rồi chạy `db\init.sql` (hỏi mật khẩu `postgres`). Dùng Docker thì `docker compose up -d postgres` như Mục 1.
  2. `setup_server_firewall.bat` (Run as administrator) – mở TCP 8888, 8080, UDP 8889.
  3. `start_server.bat` – lần đầu tự tạo `.env` từ `.env.example` (nên đổi `JWT_SECRET`, `AGENT_HANDSHAKE_SECRET`). `.env` được đọc **cạnh file jar**; dữ liệu lưu ở `data\` cạnh jar. File `.env` thật không bao giờ được chép vào gói.
- **Máy trạm:** chép `release\Agent\`, sửa `appsettings.json` nếu cần (`RoomId`; `SecretToken` trùng `AGENT_HANDSHAKE_SECRET`; `ServerHost` để `"auto"`), rồi chạy `install_agent.bat` (Run as administrator). Script sẽ:
  - copy Agent vào `C:\Program Files\HybridLabMaster\Agent`;
  - mở UDP 5005 và UDP cho `LabAgent.exe` (dò tìm Server);
  - cho Agent tự chạy với mọi tài khoản (HKLM Run);
  - tắt Fast User Switching.

  Đăng xuất rồi đăng nhập lại là Agent tự chạy. Gỡ bằng `uninstall_agent.bat`.
- **Máy giảng viên:** cài `AdminApp-Setup.exe` (chưa ký số → "More info → Run anyway"). Ở màn đăng nhập bấm **Thay đổi** để nhập địa chỉ Server (vd `http://192.168.1.10:8080`), rồi vào *Cài đặt* chọn card mạng LAN để phát bài giảng.
- Ghi chú đóng gói:
  - `admin-app/package.json` đặt `win.signAndEditExecutable = false`: trên Windows chưa bật Developer Mode, công cụ ký của electron-builder (winCodeSign) không giải nén được. Ký số nằm ngoài phạm vi Task 6.1.
  - Bước Server dùng `mvnw package` (không `clean`) để không lỗi khi file jar đang bị Server giữ; vẫn nên tắt Server trước khi đóng gói.

---

## 🧪 CHẠY TEST GIẢ LẬP (MOCK AGENT)
```bash
cd tools/mock-agent
python mock_agent.py --count 5 --server 127.0.0.1 --port 8888
```
Dashboard Admin sẽ hiển thị 5 máy Online với CPU/RAM thay đổi theo thời gian thực. Dùng `--count 50` để kiểm thử tải (TC17).
- Có thư viện Pillow (`pip install pillow`) thì mock vẽ màn hình giả: lưới giám sát màn hình trên Dashboard và cửa sổ Điều khiển từ xa đều có hình.
- `--discover`: tự tìm Server qua UDP giống Agent thật.
- `--exam`: tự làm bài và nộp khi bắt đầu ca thi. `--start-id 101`: chạy thêm một bộ giả lập song song mà không trùng MAC.
