# SYSTEM REQUIREMENTS SPECIFICATION (REQUIREMENTS.MD) – v1.1

> **Dự án:** Hybrid LabMaster (ĐACS4)
> **Phạm vi triển khai:** Phòng máy thực hành mạng LAN có dây (30 – 60 máy trạm Windows 10/11)

---

## 1. YÊU CẦU CHỨC NĂNG (FUNCTIONAL REQUIREMENTS)

### F0: Xác thực & Phân quyền
- **F0.1:** Giáo viên/Quản trị đăng nhập Admin App bằng tài khoản, nhận JWT. *(Task 2.1, 2.4)*
- **F0.2:** Phân quyền `ROLE_ADMIN` (quản trị hạ tầng: Reboot, Shutdown, Kill process, xem audit log) và `ROLE_TEACHER` (giảng dạy, khóa máy, remote, coi thi). *(Task 2.1)*
- **F0.3:** Mọi lệnh điều khiển được ghi nhật ký kiểm toán (`audit_logs`). *(Task 2.5)*

### F1: Quản lý Hạ tầng & Kết nối
- **F1.1:** Máy chủ TCP quản lý đồng thời ≥ 50 kết nối Socket liên tục (thiết kế cho 100). *(Task 1.2)*
- **F1.2:** Agent bắt tay bằng Secret Token; Server tự đăng ký máy mới vào phòng. *(Task 1.3)*
- **F1.3:** Heartbeat Ping/Pong chu kỳ 3 giây; Server đánh dấu OFFLINE sau 10 giây không nhận gói. *(Task 1.3, 1.4)*
- **F1.4:** Tự động kết nối lại sau 3 giây khi mất kết nối, kể cả kết nối "chết im lặng" khi rút dây mạng. *(Task 1.4)*
- **F1.5:** Fail-safe Watchdog: tự mở khóa màn hình/Kiosk nếu mất tín hiệu Server ≥ 15 giây. *(Task 1.5)*
- **F1.6:** Giáo viên khóa/mở khóa màn hình máy trạm; Quản trị khởi động lại/tắt máy từ xa. *(Task 1.5, 2.5)*

### F2: Giám sát Chỉ số & Tiến trình
- **F2.1:** Agent thu thập % CPU, % RAM, % Disk gửi lên Server mỗi 2 giây; gửi thông số phần cứng khi kết nối. *(Task 2.2)*
- **F2.2:** Server đẩy số liệu và trạng thái Online/Offline qua WebSocket lên Dashboard theo thời gian thực. *(Task 2.3, 2.4)*
- **F2.3:** Xem danh sách tiến trình (Task Manager) của một máy trạm và Kill Process từ xa (chỉ ADMIN). *(Task 2.5)*

### F3: Điều khiển Từ xa 1 - 1 (Remote Desktop)
- **F3.1:** Chụp màn hình chính máy trạm nén JPEG (1280×720, tối đa 15 fps) gửi về Server khi có yêu cầu. *(Task 3.1)*
- **F3.2:** Hiển thị lên `<canvas>` của Admin App với độ trễ < 300ms. *(Task 3.2)*
- **F3.3:** Giảng viên di chuột, click, cuộn và gõ phím từ Admin App để điều khiển máy trạm. *(Task 3.3)*

### F4: Phát sóng Màn hình Bài giảng (Screen Broadcast)
- **F4.1:** Admin App chụp màn hình giảng viên và phát qua UDP Multicast (`239.255.42.99:5005`), frame được chia mảnh ≤ 1200 bytes. *(Task 4.1)*
- **F4.2:** Server báo các Agent mở/đóng cửa sổ xem bài giảng (không chuyển tiếp hình ảnh). *(Task 4.1)*
- **F4.3:** Máy trạm hiển thị bài giảng toàn màn hình với độ trễ < 250ms; băng thông máy phát không tăng theo số máy nhận. *(Task 4.2)*

### F5: Chế độ Phòng thi An toàn (Exam Kiosk Mode)
- **F5.1:** Giảng viên tải đề trắc nghiệm JSON, tạo ca thi, bắt đầu/kết thúc ca thi. *(Task 5.1, 5.5)*
- **F5.2:** Agent chuyển sang Fullscreen TopMost, che Taskbar và Start Menu; thí sinh nhập mã SV và họ tên trước khi làm bài. *(Task 5.4)*
- **F5.3:** Win32 Low-Level Hook chặn `Alt+Tab`, `Alt+Esc`, `Alt+F4`, phím `Windows`, `Ctrl+Esc`. *(Task 5.2)*
- **F5.4:** Kiểm tra môi trường gian lận *(Task 5.3, 5.4; ghi vi phạm & `AGENT_DISCONNECTED`: Task 5.1; còi báo động: Task 5.5)*:
  - Anti-VM: phát hiện máy ảo (VMware, VirtualBox, Hyper-V, QEMU/KVM) → không hiển thị đề.
  - Multi-display: phát hiện > 1 màn hình → che đề.
  - Mất focus cửa sổ thi, Agent mất kết nối trong ca thi → ghi vi phạm.
  - Mọi vi phạm phát còi báo động đỏ trên máy giáo viên.
- **F5.5:** Thí sinh nộp bài (hoặc tự nộp khi hết giờ / giáo viên kết thúc); Server chấm điểm thang 10 và hiển thị bảng điểm realtime. *(Task 5.1, 5.4, 5.5)*
- **F5.6:** Agent mất kết nối giữa ca thi → khi kết nối lại tự vào lại bài thi với đáp án cũ và thời gian còn lại đúng. *(Task 5.1, 5.4)*

---

## 2. YÊU CẦU PHI CHỨC NĂNG (NON-FUNCTIONAL REQUIREMENTS)
- **Hiệu năng Agent:** chạy ngầm CPU ≤ 2%, RAM ≤ 60MB; khi remote CPU ≤ 15%, RAM ≤ 120MB (chi tiết `docs/04` Mục 12).
- **Độ trễ:** Remote Desktop < 300ms; Broadcast < 250ms; cập nhật Dashboard ≤ 3s.
- **Độ tin cậy:** Fail-safe đảm bảo không bao giờ kẹt máy phòng lab khi gặp sự cố mạng/Server; Agent crash không để lại hook bàn phím. Server khởi động lại không làm mất ý định khóa máy và không làm ca thi đang chạy bị treo (trạng thái lưu/tính lại từ DB). Server từ chối rõ ràng (`SERVER_FULL`) khi vượt số kết nối tối đa thay vì treo.
- **Bảo mật:**
  - Đề thi gửi xuống máy trạm không chứa đáp án (Zero-Knowledge).
  - Đăng nhập bằng JWT; mật khẩu BCrypt; WebSocket yêu cầu JWT.
  - Agent phải có Secret Token mới được kết nối.
- **Khả năng chịu lỗi giao thức:** gói sai Magic / quá 8MB → ngắt kết nối; opcode lạ → bỏ qua.

---

## 3. PHÂN LOẠI PHẠM VI (MoSCoW MATRIX)

| Phân loại | Tính năng |
| :--- | :--- |
| **MUST HAVE (MVP Cốt lõi)** | Custom TCP Framing, Handshake Token, Heartbeat, Fail-safe 15s, Khóa/Mở khóa máy, Đăng nhập JWT, Giám sát CPU/RAM, Dashboard Electron, Remote Desktop 1-1. |
| **SHOULD HAVE (Điểm nhấn – đã có task)** | UDP Multicast Screen Broadcast; Exam Kiosk Mode (chặn phím tắt, Anti-VM, 2 màn hình, làm bài JSON, **chấm điểm tự động trên Server**, bảng điểm realtime, xuất CSV); Task Manager từ xa; Reboot/Shutdown từ xa; API Audit log. |
| **NICE TO HAVE (chưa có task – chỉ làm nếu dư thời gian)** | Trang xem Audit log trên UI, CRUD người dùng/phòng máy, HMAC challenge–response Handshake, Blacklist Process Watchdog *(→ Sprint 8, task 8.5 "Chế độ tập trung")*. **v1.6 (Sprint 8):** chiếu màn hình sinh viên cho cả lớp, bản đồ phòng máy, hẹn giờ tự động, điểm danh & báo cáo, chế độ tập trung. |
| **WON'T HAVE (Tương lai)** | AI Camera nhận diện mặt, truyền file P2P, quản lý nhiều phòng lab qua Cloud, chặn `Ctrl+Alt+Del` (cần driver kernel). |
