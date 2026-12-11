# LabMaster Mobile – app điện thoại (React Native / Expo)

App điện thoại cho **giảng viên / quản trị viên** của Hybrid LabMaster. App gọi đúng REST + STOMP của `server/` (docs/03), **không cần sửa Server, Agent hay Admin App**.

## Chức năng

| Màn hình | Làm được gì |
| :--- | :--- |
| Đăng nhập | Nhập địa chỉ Server (vd `192.168.1.10:8080`, thiếu cổng → 8080), tài khoản. JWT lưu mã hóa (SecureStore) → mở lại app không phải đăng nhập |
| Phòng máy | Danh sách phòng được phân công, số máy trực tuyến cập nhật realtime |
| 1 phòng | Lưới máy realtime (trạng thái, CPU/RAM, ứng dụng đang dùng, đếm ngược lệnh nguồn), lọc theo trạng thái, tìm kiếm (không phân biệt dấu tiếng Việt), "Chọn tất cả" theo các máy đang hiện (giữ máy đã chọn bị ẩn bởi bộ lọc); tab **Màn hình** (ảnh thu nhỏ trực tiếp); tab **Giơ tay** (hàng chờ, "Đã hỗ trợ", hạ tất cả) |
| Ra lệnh (chọn nhiều máy hoặc "Cả phòng") | Khóa / mở khóa, nhắn tin (3 mức, thời gian hiện), đăng xuất Windows có đếm ngược, hủy lệnh đang đếm ngược, bật máy (Wake-on-LAN), mở web / chạy chương trình (kết quả từng máy), gửi file từ điện thoại (≤ 10 file, ≤ 50 MB/file, kết quả từng máy). Quản trị viên thêm: khởi động lại, tắt máy |
| Chi tiết máy | Thông tin máy, tài nguyên realtime, **xem và điều khiển máy trực tiếp** – 2 chế độ: *Di chuột* (rê 1 ngón như touchpad laptop, chạm = click, chạm 2 ngón = chuột phải) và *Chạm thẳng* (chạm đâu click đó); nhấn giữ rồi kéo = bôi chữ / kéo thả, 2 ngón vuốt = cuộn; phóng to 1x/2x/3x, xoay ngang, tốc độ chuột Chậm/Vừa/Nhanh, bàn phím điện thoại (gõ được tiếng Việt), thanh phím tắt; chất lượng hình Cân bằng (mặc định, 1280×720) / Nhẹ / Nét / Tự động, hiện độ trễ ms; hình chỉ nhận khung mới khi đã vẽ xong khung cũ nên không dồn trễ, tiến trình (quản trị viên kết thúc được), lịch sử lệnh |
| Tin nhắn | Hội thoại với sinh viên (cả phòng / 1 máy), trả lời riêng, số máy "Đã hiểu" |
| Ca thi | Ca đang diễn ra / chưa bắt đầu / đã xong; bắt đầu, kết thúc (giảng viên); bảng điểm, vi phạm (rung + thông báo), máy chưa nộp – realtime |
| Cảnh báo | Cảnh báo CPU/RAM/ổ đĩa (badge trên tab), đánh dấu đã xem |
| Tài khoản | Thông tin, trạng thái kết nối, đổi mật khẩu, đăng xuất |

Phân quyền giống Admin App: giảng viên chỉ thấy phòng được phân công; Server vẫn là nơi kiểm quyền cuối cùng (lỗi 403 hiện nguyên câu báo của Server).

## Chạy trên điện thoại (nhanh nhất – Expo Go)

Cần: Node.js 18+ trên máy tính; điện thoại cài **Expo Go** (CH Play / App Store); điện thoại và máy tính **cùng mạng Wi-Fi**, và cùng mạng với máy chạy Server.

```bash
cd mobile
npm install
npm start          # hiện mã QR
```

Quét mã QR bằng Expo Go (Android) hoặc Camera (iPhone) → app mở. Ở màn đăng nhập nhập IP máy chạy `start_server.bat` (vd `192.168.1.10:8080`).

> Không kết nối được: kiểm tra tường lửa máy chủ đã mở TCP 8080 (`setup_server_firewall.bat`), điện thoại không dùng 4G, Wi-Fi không bật "cách ly thiết bị" (AP isolation).

> Expo Go chạy ở chế độ phát triển nên chậm hơn bản cài đặt thật; muốn mượt nhất hãy build app (mục dưới).

## Build file cài đặt (APK)

- Trên đám mây (không cần Android Studio): `npx eas-cli@latest build -p android --profile preview` (cần tài khoản Expo miễn phí).
- Trên máy có Android Studio: `npx expo run:android --variant release`.

`app.json` đã bật `usesCleartextTraffic` (Android) và `NSAllowsArbitraryLoads` (iOS) vì Server trong LAN dùng `http://` / `ws://`.

## Cấu trúc

```
src/app/            màn hình (Expo Router – mỗi file là 1 route)
  (tabs)/           Phòng máy · Ca thi · Cảnh báo · Tài khoản
  room/[id].tsx     1 phòng máy        computer/[id].tsx  chi tiết máy
  exam/[id].tsx     1 ca thi           chat/[roomId].tsx  tin nhắn
  login.tsx
src/api/            http.ts (REST + JWT + X-Client-Id), endpoints.ts, realtime.ts (STOMP /ws-lab), types.ts
src/components/     giao diện dùng chung, CommandSheet (bảng lệnh), ComputerTile, Toast
src/lib/            logic thuần (có unit test): gộp sự kiện realtime, định dạng, kiểm tra URL / lệnh, UTF-8 cho STOMP
src/store/auth.ts   phiên đăng nhập
```

## Kiểm tra

```bash
npm run typecheck   # TypeScript
npm run lint        # ESLint (expo lint)
npm test            # unit test src/lib (vitest)
```

Đã kiểm thử đầu-cuối với Server thật + 6 máy giả lập (`tools/mock-agent`): đăng nhập, realtime khóa/mở, chọn nhiều máy, nhắn tin, mở web (6/6 máy báo kết quả), đăng xuất đếm ngược + hủy, chặn giảng viên đè lệnh của quản trị, ảnh thu nhỏ, xem màn hình trực tiếp, điều khiển máy (click/chuột phải/kéo/cuộn/gõ tiếng Việt/phím tắt – máy trạm nhận đúng tọa độ), tiến trình, gửi file (máy tải về thật), tin nhắn + "Đã hiểu", bắt đầu / kết thúc ca thi + bảng điểm realtime, cảnh báo, đổi mật khẩu, đăng xuất, quyền quản trị viên.
