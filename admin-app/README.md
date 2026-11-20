# Hybrid LabMaster – Admin App

Ứng dụng desktop (Electron + React 18 + TypeScript + Tailwind) cho giảng viên và quản trị viên. Đặc tả: `../docs/06_ADMIN_ELECTRON_SPEC.md`, API: `../docs/03_REST_AND_WEBSOCKET_SPEC.md`.

## Chạy

```bash
npm install
npm run electron:dev     # Vite + Electron
npm run test             # Vitest: chunk UDP, validator đề thi, biểu đồ, cảnh báo, WoL...
npm run typecheck
npm run electron:build   # → release/AdminApp-Setup.exe
```

App luôn làm việc với Server thật (v1.3 đã bỏ Chế độ trình diễn). Chưa có máy sinh viên? Chạy `tools/mock-agent` hoặc `scripts\run_agent.bat` ngay trên máy chủ – Agent tự dò tìm máy chủ trong LAN (UDP 8889).

## Màn hình

| Màn hình | File | Task |
| :--- | :--- | :--- |
| Đăng nhập (đổi địa chỉ Server ngay tại form) | `src/pages/Login.tsx` | 2.4 |
| Giám sát phòng máy – lưới thẻ, lọc theo trạng thái, chọn nhiều (Shift+click), thanh hành động | `src/pages/Dashboard.tsx`, `src/components/ComputerCard.tsx` | 2.4, 2.5 |
| Hộp lệnh Khóa / Mở khóa / Khởi động lại / Tắt máy | `src/components/CommandDialogs.tsx` | 2.5 |
| Tiến trình từ xa | `src/components/ProcessModal.tsx` | 2.5 |
| Điều khiển từ xa (canvas, chế độ chỉ xem, chụp ảnh) | `src/components/RemoteDesktopModal.tsx` | 3.2, 3.3 |
| Phát bài giảng – nút trên header + thanh trạng thái khi đang phát | `src/components/BroadcastControl.tsx`, `src/store/broadcastStore.ts` | 4.1 |
| Danh sách ca thi, tạo ca thi từ file JSON | `src/pages/Exams.tsx`, `src/components/CreateExamModal.tsx` | 5.5 |
| Chi tiết ca thi – đồng hồ, bảng điểm realtime, vi phạm, chưa nộp, xuất CSV | `src/pages/ExamDetail.tsx` | 5.5 |
| Popup + còi cảnh báo vi phạm (mọi trang) | `src/components/AlertPopup.tsx`, `src/store/alertStore.ts` | 5.5 |
| Nhật ký hoạt động (chỉ ADMIN) | `src/pages/AuditLog.tsx` | 2.5 |
| Chi tiết máy – thông tin, chỉ số realtime, biểu đồ SVG 1h/6h/24h/7d, cảnh báo, lịch sử lệnh | `src/pages/ComputerDetail.tsx`, `src/components/MetricChart.tsx` | v1.3 |
| Cảnh báo tài nguyên + chỉnh ngưỡng (ADMIN) | `src/pages/Alerts.tsx`, `src/components/AlertTable.tsx` | v1.3 |
| Lịch sử lệnh | `src/pages/CommandHistory.tsx` | v1.3 |
| Wake-on-LAN, đổi mật khẩu, hướng dẫn kết nối Agent khi phòng trống | `CommandDialogs.tsx`, `ChangePasswordDialog.tsx`, `EmptyRoomGuide.tsx` | v1.3 |
| Cài đặt – Server, card mạng phát Multicast, thông tin phiên | `src/pages/Settings.tsx` | 2.4, 4.1 |

## Cấu trúc

```
electron/   main.ts · preload.ts (CommonJS, sandbox) · MulticastBroadcaster.ts · chunker.ts
src/api/    http.ts (Axios + JWT + X-Client-Id) · realtime.ts (STOMP, tự subscribe lại) · endpoints.ts · types.ts
src/store/  authStore · computerStore (gom cập nhật theo requestAnimationFrame) · alertStore · broadcastStore
src/hooks/  useRoomFeed.ts (lưới máy + theo dõi ca thi đang diễn ra để báo động ở mọi trang)
src/lib/    chart (biểu đồ) · alerts · commandSummary · format · settings · theme · ...
samples/    exam_sample_5q.json
```
