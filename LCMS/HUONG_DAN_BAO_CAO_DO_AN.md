# 🎓 HƯỚNG DẪN BẢO VỆ ĐỒ ÁN: HỆ THỐNG QUẢN LÝ PHÒNG MÁY LCMS
*Tài liệu dành cho nhóm 2 sinh viên báo cáo trước Hội đồng chấm Đồ án / Giảng viên hướng dẫn*

---

## 📌 PHẦN 1: CHUẨN BỊ TRƯỚC GIỜ BÁO CÁO (5 PHÚT)

### 1. Chuẩn bị mạng LAN (Mẹo 100% không lo lỗi mạng)
* **Bí quyết quan trọng nhất:** Một bạn dùng điện thoại di động (4G) **Bật Điểm phát sóng cá nhân (Mobile Hotspot)**.
* Cả **Máy 1 (Laptop Giáo viên)** và **Máy 2 (Laptop Sinh viên)** cùng bắt vào mạng Wi-Fi Hotspot này.
* *Lợi ích:* Mạng nội bộ riêng biệt, tốc độ cực nhanh, không bao giờ bị đứt cáp hay bị chặn cổng như Wi-Fi trường học.

### 2. Chuẩn bị file trên 2 máy:
* **Máy 1 (Giáo viên):** Để toàn bộ thư mục project `LCMS`.
* **Máy 2 (Sinh viên):** Chỉ cần copy 2 file:
  - `Client_Agent/target/lcms-agent.jar` (hoặc file `lcms-agent.jar`)
  - File `2_KHOI_DONG_MAY_SINH_VIEN.bat` (hoặc `CAI_DAT_MAY_CON_1_CLICK.bat`)

---

## 🚀 PHẦN 2: KỊCH BẢN 5 BƯỚC THUYẾT TRÌNH VÀ DEMO "ĂN ĐIỂM"

### Bước 1: Khởi động máy Giáo viên
* **Thao tác:** Trên Máy 1, nhấp đúp file [`1_KHOI_DONG_MAY_GIANG_VIEN.bat`](file:///C:/Users/Admin/Desktop/LCMS/lcms_backup/LCMS/1_KHOI_DONG_MAY_GIANG_VIEN.bat).
* **Lời thuyết minh:**  
  > *"Kính thưa thầy cô, em xin phép khởi động Hệ thống Máy chủ Quản lý của Giáo viên. Hệ thống tự động cấu hình các cổng dịch vụ: cổng Web điều hành 5173, cổng Socket kết nối máy trạm 9090 và cổng Auto-Discovery 9091."*

---

### Bước 2: Kích hoạt máy Sinh viên (Cơ chế Cắm là Chạy - Zero-Config)
* **Thao tác:** Trên Máy 2, nhấp đúp file [`2_KHOI_DONG_MAY_SINH_VIEN.bat`](file:///C:/Users/Admin/Desktop/LCMS/lcms_backup/LCMS/2_KHOI_DONG_MAY_SINH_VIEN.bat).
* **Quan sát:** Cửa sổ đen tự động biến mất trong 2 giây, Agent chạy ngầm hoàn toàn.
* **Lời thuyết minh:**  
  > *"Bên máy sinh viên, Agent được thiết kế chạy ngầm vô hình để sinh viên không thể can thiệp. Nhờ giao thức **UDP Discovery**, máy sinh viên tự động bắn tín hiệu tìm máy chủ trong mạng LAN, tự lấy Computer Name của máy và tự động đăng ký vào Database mà không cần kỹ thuật viên phải gõ IP thủ công."*
* **Chỉ tay lên màn hình Giáo viên:**  
  > *"Ngay lập tức, trên màn hình giáo viên, máy của bạn sinh viên vừa xuất hiện với trạng thái Online (chấm xanh)!"*

---

### Bước 3: Xem Lưới Màn Hình Cả Lớp (Screen Grid View)
* **Thao tác:** Trên Web giáo viên, bấm nút **"Lưới màn hình"** (`/teacher/grid`).
* **Lời thuyết minh:**  
  > *"Giáo viên có thể quan sát toàn bộ màn hình của cả lớp cùng lúc dạng lưới giống như camera an ninh. Khi phòng có 10, 20 hay 40 máy thì các ô màn hình sẽ tự động co giãn hiển thị theo thời gian thực."*

---

### Bước 4: Điều khiển từ xa 1-1 (Trải nghiệm chuẩn UltraViewer)
* **Thao tác:** 
  1. Nhấp vào máy sinh viên -> Bấm tab **"Điều khiển (UltraViewer)"**.
  2. Bấm nút **"Bắt đầu điều khiển"**.
  3. Rê chuột trên máy giáo viên -> Con trỏ chuột trên máy sinh viên di chuyển theo.
  4. Bấm thử các nút phím nhanh trên giao diện: **[Phím Windows]**, **[Esc]**, gõ bàn phím...
* **Lời thuyết minh:**  
  > *"Tính năng này hoạt động tương tự như UltraViewer nhưng tối ưu riêng cho phòng máy: Giáo viên không cần hỏi ID hay Mật khẩu của sinh viên, chỉ cần nhấp vào là có thể điều khiển trực tiếp chuột và bàn phím từ xa để hướng dẫn bài tập hoặc sửa lỗi code cho sinh viên."*

---

### Bước 5: Kiểm soát lớp học & Quét An ninh mạng LAN
* **Thao tác 1 (Khóa máy):** Bấm nút **"Khóa cả phòng"** -> Màn hình máy sinh viên bị che bởi màn hình phong tỏa màu đen, chuột phím bị vô hiệu hóa. Ấn `Ctrl + Shift + F12` (mật khẩu `Admin@123`) để mở khóa khẩn cấp.
* **Thao tác 2 (Quét thiết bị lạ):** Bấm nút **"Quét mạng LAN"** -> Hệ thống quét dải subnet và bảng ARP, hiển thị danh sách IP/MAC và gắn nhãn đỏ cảnh báo nếu phát hiện thiết bị lạ cắm vào phòng học.
* **Lời thuyết minh:**  
  > *"Hệ thống tích hợp công cụ quét tầng mạng ARP Scanner để phát hiện các thiết bị lạ như điện thoại, laptop cá nhân cắm vào dải mạng phòng học, giúp đảm bảo tính nghiêm túc tuyệt đối cho các buổi thi."*

---

## 💡 PHẦN 3: BỘ CÂU HỎI PHẢN BIỆN THƯỜNG GẶP CỦA HỘI ĐỒNG & CÁCH TRẢ LỜI

#### ❓ Câu hỏi 1: "Nếu phòng máy mất kết nối Internet thì phần mềm này có chạy được không?"
* 👉 **Trả lời:** *"Dạ thưa thầy/cô, hệ thống của nhóm em hoạt động hoàn toàn dựa trên nền tảng **Mạng LAN nội bộ** qua giao thức TCP Socket và UDP Broadcast. Vì vậy, ngay cả khi toàn bộ trường học bị đứt mạng cáp quang Internet, phòng thực hành vẫn hoạt động và điều khiển mượt mà 100% ạ."*

#### ❓ Câu hỏi 2: "Tại sao không dùng luôn TeamViewer hay UltraViewer mà phải tự xây dựng dự án này?"
* 👉 **Trả lời:** *"Dạ, UltraViewer chỉ thích hợp cho hỗ trợ kỹ thuật cá nhân 1-1 qua Internet, mỗi lần vào phải hỏi ID/Pass của từng người. Còn trong phòng học 40 máy, giáo viên không thể đi xin 40 cái ID được ạ. Hệ thống LCMS của nhóm em quản lý tập trung toàn phòng, xem được lưới 40 màn hình cùng lúc, có tính năng khóa máy, phát màn hình giáo viên (Broadcast), tắt máy hàng loạt và tự động dò IP mạng LAN mà UltraViewer không hỗ trợ ạ."*

#### ❓ Câu hỏi 3: "Nếu sinh viên bật Task Manager lên rồi tắt tiến trình Agent thì sao?"
* 👉 **Trả lời:** *"Dạ nhóm em đã xây dựng cơ chế **Watchdog Monitor** chạy song song. Nếu sinh viên cố tình bấm End Task tiến trình Agent trong Task Manager, tiến trình giám sát sẽ tự động hồi sinh và bật lại Agent ngay lập tức trong vòng 5 giây ạ."*
