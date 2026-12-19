# SPECIFICATION: ADMIN DESKTOP APPLICATION (ELECTRON + REACT/TS) – v1.1 (giao diện v1.2, bổ sung v1.3, phân quyền theo phòng v1.5, tính năng lớp học v1.6)

> **Mục tiêu:** Ứng dụng Desktop cho Giáo viên và Quản trị viên: đăng nhập, giám sát phòng máy, điều khiển từ xa, phát bài giảng UDP Multicast, quản lý ca thi.
>
> **v1.6:** chiếu màn hình sinh viên cho cả lớp (Mục 1.1), sơ đồ phòng (3.2), buổi học & điểm danh + báo cáo Excel/PDF (3.3, 6.13), chế độ tập trung (3.4), hẹn giờ tự động (6.12).
>
> **v1.3 "Chạy thật":** bỏ hẳn Chế độ trình diễn (dữ liệu giả) – app chỉ làm việc với Server thật; thêm trang chi tiết máy + biểu đồ lịch sử chỉ số, cảnh báo tài nguyên, lịch sử lệnh, Wake-on-LAN, đổi mật khẩu, hướng dẫn kết nối Agent khi phòng trống (Mục 3, 5, 6.6 – 6.11).

---

## 0. KHUNG DỰ ÁN & BẢO MẬT ELECTRON

| Hạng mục | Quyết định |
| :--- | :--- |
| Build | Vite + React 18 + TS + TailwindCSS, `vite-plugin-electron` (main + preload), đóng gói `electron-builder` (NSIS) |
| Scripts | `npm run electron:dev` (Vite dev server + Electron), `npm run electron:build` (ra `AdminApp-Setup.exe`) |
| State | Zustand: `authStore`, `computerStore`, `alertStore` (popup đang hiện + lịch sử vi phạm ca thi và cảnh báo tài nguyên trong phiên cho chuông thông báo), `broadcastStore`, `thumbnailStore` (ảnh màn hình thu nhỏ, v1.2), `useTheme` (`lib/theme.ts`); ca thi đang diễn ra của phòng: `useExamWatch` (`hooks/useRoomFeed.ts`) |
| Mạng | Axios (REST, interceptor gắn JWT; nhận 401 → logout, **trừ** request `POST /auth/login` – sai mật khẩu phải hiện lỗi ở form), `@stomp/stompjs` (WebSocket **thuần**, không SockJS). URL WebSocket **suy ra từ `serverUrl`**: `http://host:port` → `ws://host:port/ws-lab` (không hard-code 8080) |
| Bảo mật | `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`. Renderer **chỉ** gọi Node qua `window.labmaster` do `preload.ts` expose bằng `contextBridge`. Preload sandbox **phải build ra 1 file CommonJS** (cấu hình `vite-plugin-electron` cho preload: `format: 'cjs'`) – preload ESM không chạy khi `sandbox: true` |
| Chạy nền | `webPreferences.backgroundThrottling: false` – giáo viên luôn thu nhỏ Admin App để trình chiếu khi phát bài giảng; nếu để mặc định, Chromium hạ timer của cửa sổ ẩn xuống ≤ 1 lần/giây → broadcast tụt từ 10 fps xuống ~1 fps |
| Định danh máy giáo viên | `clientId` = `crypto.randomUUID()` mỗi lần mở app; gửi header `X-Client-Id` cho mọi REST và header `clientId` trong STOMP `CONNECT` (`docs/03` Mục 2.6, 3) |
| Hết hạn JWT | STOMP nhận frame `ERROR` / bị từ chối `CONNECT` → logout về màn hình Login (không thử lại vô hạn); app cũng tự logout khi tới `exp` của token |
| Cấu hình | v1.21: `serverUrl` **không sửa được trong app** (tránh người dùng sửa nhầm làm hỏng kết nối) – lấy theo thứ tự: biến môi trường `LABMASTER_SERVER_URL` → `C:ProgramDataLabMasterlabmaster.env` → `labmaster.env` cạnh file .exe (đi kèm bộ cài) → `VITE_SERVER_URL` lúc build → `http://localhost:8080`; Settings chỉ hiển thị (Thông tin → Máy chủ). Màn hình Settings lưu IP card mạng phát Multicast vào `localStorage`; cùng helper `lib/settings.ts` nhớ lựa chọn Dashboard "Màn hình / Chỉ số" (`showThumbnails`, mặc định bật), giao diện `theme` (`dark` mặc định / `light` / `system`) và thanh bên thu gọn (`sidebarCollapsed`) – Mục 6 |

```
admin-app/
├── electron/
│   ├── main.ts                 # Tạo cửa sổ, đăng ký IPC
│   ├── preload.ts              # contextBridge → window.labmaster
│   └── MulticastBroadcaster.ts # dgram + chia chunk
└── src/
    ├── api/ (http.ts, realtime.ts – STOMP, endpoints.ts, types.ts)   ├── store/ (… thumbnailStore.ts)   ├── hooks/ (useRoomFeed.ts, useThumbnailFeed.ts)
    ├── pages/ (Login, Overview – Tổng quan, Dashboard – Giám sát phòng máy, ComputerDetail, Alerts, CommandHistory, Exams, ExamDetail, Settings, AuditLog*, Admin*)   (* chỉ ROLE_ADMIN)
    ├── lib/ (settings, theme, format, csv, examValidator, frameDiff, chart – thang đo/bucket biểu đồ, alerts, commandSummary;
    │        v1.6: frameSource, remoteSession, seatLayout, schedule, attendance, appPolicy, reportXlsx)
    └── components/
        ├── ui.tsx              # bộ thành phần dùng chung: Button, Badge, Card, StatCard, PageHeader, Tabs, Segmented, Modal, ConfirmDialog, Callout, Toast...
        ├── layout/ (nav.tsx – danh sách mục điều hướng, Sidebar.tsx, Header.tsx)
        └── AppShell, ComputerCard, ScreenThumb – ô ảnh màn hình trên thẻ, RemoteDesktopModal, ProcessModal, AlertPopup,
            BroadcastControl – nút Phát bài giảng + thanh trạng thái, CreateExamModal, CommandDialogs – CommandDialog + MessageDialog + wakeComputers, StatusPill, Logo,
            MetricChart – biểu đồ SVG vẽ tay, AlertTable, CommandHistoryTable, ChangePasswordDialog, EmptyRoomGuide (v1.3)
public/theme-init.js            # đặt data-theme lên <html> trước lần vẽ đầu (script ngoài – CSP không cho inline)
```

### API preload (`window.labmaster`)
```ts
interface LabmasterBridge {
  listNetworkInterfaces(): Promise<{ name: string; address: string }[]>; // IPv4, không internal
  getPrimaryScreenSourceId(): Promise<string>;                            // desktopCapturer ở main
  broadcastStart(nicAddress: string, group: string, port: number): Promise<void>;
  broadcastFrame(jpeg: ArrayBuffer): void;                                // ipcRenderer.send (không chờ)
  broadcastStop(): Promise<void>;
  appVersion(): Promise<string>;                                          // hiển thị ở Cài đặt
  onBeforeQuit(cb: () => void): () => void;                               // main báo sắp thoát → renderer gọi REST broadcast/stop (tối đa 1,5s)
  saveReportPdf?(defaultFileName: string): Promise<{ saved: boolean; path?: string }>; // v1.6: IPC `report:pdf` – printToPDF trang hiện tại + hộp thoại lưu
}
```

---

## 1. PHÁT SÓNG BÀI GIẢNG QUA UDP MULTICAST

> ⚠️ Từ Electron 17+, `desktopCapturer.getSources` chỉ gọi được ở **main process** và chỉ trả **ID nguồn + thumbnail**, không trả luồng video. Luồng video phải lấy ở **renderer** bằng `getUserMedia`.

**Pipeline:**
1. Renderer: `id = await window.labmaster.getPrimaryScreenSourceId()`.
2. Renderer lấy luồng màn hình:
   ```ts
   const stream = await navigator.mediaDevices.getUserMedia({
     audio: false,
     video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: id,
                           maxWidth: 1920, maxHeight: 1080, maxFrameRate: 30 } } as any,   // v1.22: 30 fps (v1.8.3: 20; trước 1280×720, 10)
   });
   ```
3. Lấy luồng thành công **mới** gọi REST `POST /api/v1/rooms/{roomId}/broadcast/start` → nhận `{group, port}` → `broadcastStart(nicAddress, group, port)`. Lỗi ở bất kỳ bước nào → báo lỗi, dừng track, **không** gọi REST (tránh 40 máy mở cửa sổ đen).
   Gắn luồng vào `<video>` ẩn; `setInterval` 33ms (**30 fps**, v1.22; v1.8.3: 50ms/20 fps; trước 100ms/10 fps) vẽ lên `OffscreenCanvas(1920, 1080)` (trước 1280×720) → chụp `createImageBitmap` → **pool 2–4 Web Worker** (v1.22: tối đa 4, trước 3) (`lib/jpegEncoderPool.ts`, worker dựng từ Blob URL, CSP bản đóng gói có `worker-src 'self' blob:`) nén `convertToBlob({ type: 'image/jpeg', quality })` song song (nén 1 khung 1080p ~70 ms nên nén lần lượt chỉ được ~10–13 fps) → khung xong được gửi **đúng thứ tự** (khung cũ xong sau khung mới thì bỏ) → `window.labmaster.broadcastFrame(buf)`. Mọi worker bận → bỏ tick. Không tạo được worker → nén trên luồng chính như cũ.
4. Main (`MulticastBroadcaster.ts`):
   ```ts
   const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
   socket.bind(0, nicAddress, () => {          // PHẢI bind xong mới set option, nếu không ném EBADF
     socket.setMulticastInterface(nicAddress); // chọn đúng card LAN (tránh card VirtualBox/VPN)
     socket.setMulticastTTL(2);
     socket.setMulticastLoopback(false);
   });
   ```
   Mỗi frame: tăng `frameId`, cắt JPEG thành chunk ≤ 1200B, thêm header 12B theo `docs/01` Mục 7, `socket.send(chunk, port, group)` (group/port do REST `broadcast/start` trả về, mặc định `239.255.42.99:5005`).
5. Dừng: dừng track của stream, `socket.close()`, gọi REST `.../broadcast/stop`. Dừng (hoặc đăng xuất) khi còn đang ở bước 1–3 → hủy lần bắt đầu đó: sau mỗi `await` kiểm tra đã bị hủy chưa; nếu rồi thì dừng track, đóng socket nếu đã mở, gọi REST stop nếu REST start đã thành công, và **không** chuyển sang trạng thái đang phát.
6. Subscribe `/topic/broadcast`: nhận `active=false` khi chính mình đang phát (giáo viên khác dừng có xác nhận) → dừng như bước 5 nhưng không gọi REST stop. REST start trả 409 → dừng track, hiện hộp "Đang có giáo viên {ownerUsername} phát ở phòng {roomId}. Dừng bài giảng đó?" → đồng ý thì gọi `stop?force=true` rồi bắt đầu lại từ bước 1.
7. **STOMP kết nối lại khi đang phát** (Server khởi động lại làm mất trạng thái "phòng đang phát") → gọi lại REST `broadcast/start` (idempotent), **không** xin lại `getUserMedia`, vòng frame vẫn chạy. Group/port trả về khác cái đang dùng → gọi lại `broadcastStart(nicAddress, group, port)`. Lỗi mạng/5xx → thử lại ở lần kết nối lại sau, không dừng phát; trả **409** (Server khởi động lại và giáo viên khác đã phát trước) → dừng phát như bước 6.

**Chất lượng thích ứng:** frame > 50KB → giảm quality 0.05 (tối thiểu 0.3); < 25KB → tăng 0.05 (tối đa 0.6).
**Bỏ frame tĩnh (`src/lib/frameDiff.ts`):**
- Mỗi tick, vẽ video xuống `OffscreenCanvas` 160×90, đổi sang luma và so với frame đã gửi gần nhất: ≥ 2 điểm lệch > 6 thì gửi, ngược lại bỏ tick đó, không nén JPEG.
- Vẫn gửi keyframe mỗi 1s, để Agent mới vào hoặc vừa mất gói có hình, và cửa sổ xem không tự ẩn sau 5s.
- Thanh trạng thái hiển thị số frame tĩnh đã bỏ.
- Khi giáo viên trình chiếu slide đứng yên, băng thông giảm từ ~4 Mbps xuống ~0,4 Mbps (1 keyframe/giây).

**Sửa lỗi mất gói:** mỗi nhóm 8 mảnh có thêm 1 mảnh XOR parity (`docs/01` Mục 7.1).
**Ngân sách byte (v1.22: LAN ≤ ~30 Mbps; có máy khác mạng được gửi thẳng ≤ ~16 Mbps; v1.8.5: 21 / 8 Mbps; v1.8.3: 12,6; trước ≤ 5 Mbps):** đếm tổng byte **thật trên dây** (JPEG + header 12B/mảnh + mảnh parity, hàm `wireBytes`) đã gửi trong cửa sổ trượt 1 giây; nếu gửi frame tiếp theo (cộng các khung đang nén) làm vượt **3,5 MB/s** (hoặc **2 MB/s** khi main process báo có máy khác mạng – UDP qua Tailscale / Internet không tự giảm tốc, gửi quá là mất gói) → bỏ tick đó (v1.19 `admitFrame`: cửa sổ 1 s trống và không có khung đang nén → **luôn cho 1 khung**, kể cả khi 1 khung lớn hơn cả ngân sách/giây – trước đây trường hợp đó kẹt vĩnh viễn: không khung nào được nén nên chất lượng không giảm được, máy nhận NO_SIGNAL bị loại khỏi điều tiết). Chất lượng thích ứng **0.7–0.9** (v1.22, bắt đầu 0.8; v1.8.5: 0.6–0.85) (v1.19: điều chỉnh theo cả khung bị bỏ vì ngân sách) (v1.8.5, trước 0.3–0.7 làm chữ nhòe) giữ khung ≈ 100–200 KB (> 200 KB → −0.05, < 100 KB → +0.05). Màn hình đứng yên gần như không tốn (bộ phát hiện thay đổi bỏ khung trùng, keyframe 1 s); màn hình nhiều chi tiết đổi liên tục chỉ làm giảm fps chứ không vượt ngân sách.
**Tự điều tiết theo máy nhận (v1.8.8, `lib/broadcastRate.ts`):** mỗi 2 s Admin xem báo cáo nhận hình của các máy đang chiếu (`MetricsEvent.broadcast`: fps, % mất gói; bỏ máy NO_SIGNAL và máy nguồn). Có máy mất gói > 3 % hoặc nhận < 60 % số khung đã gửi (khi gửi ≥ 3 khung/giây) → giảm ngân sách 40 % (tối thiểu 150 KB/s, chờ 4 s cho số liệu mới); mọi máy nhận tốt (mất < 1 %, nhận ≥ 85 %) → tăng 25 % tới trần (v1.22; trước 15 %). Ngân sách < 500 KB/s (v1.22; trước 700) → khung 1280×720 (nhẹ ~2,5 lần), đủ rộng → 1920×1080. Ngân sách thật = min(trần LAN / máy khác mạng, ngân sách điều tiết).
**Băng thông mục tiêu:** ≤ ~12,6 Mbps (v1.8.3) và **không đổi theo số máy nhận trong LAN** (máy khác mạng được gửi thẳng thì mỗi máy cộng thêm 1 luồng – `docs/01` Mục 7.2) (luận điểm chính của ADR-001). Trường hợp thường: 50KB × 10 fps ≈ 4,1 Mbps payload + ~5% header UDP/IP/Ethernet ≈ 4,3 Mbps.

### 1.1 Chiếu màn hình sinh viên cho cả lớp – Student Showcase (v1.6 F1)
- **Điểm bắt đầu:** nút **"Trình chiếu màn hình máy này"** trên header `RemoteDesktopModal` và mục cùng tên trong menu `⋯` của thẻ máy / ô sơ đồ phòng (chỉ máy `ONLINE` – không ngoại tuyến, không `IN_EXAM`, không `LOCKED`; đang có buổi chiếu khác → nút mờ, có `title` giải thích). Hộp xác nhận (`ShowcaseDialog` trong `BroadcastControl.tsx`): "Chiếu màn hình của PC05 cho cả lớp? Các máy khác trong phòng sẽ chuyển sang màn hình của PC05 và bị khóa thao tác cho tới khi bạn bấm Dừng chiếu. PC05 vẫn dùng bình thường."
- **REST:** `POST /rooms/{roomId}/broadcast/start` body `{"sourceComputerId": 12}` (kèm `computerIds` nếu có; không gửi trường rỗng). Server tự loại máy nguồn khỏi danh sách nhận và gửi `START_REMOTE {"showcase":true}` cho máy nguồn (đổi nhãn minh bạch). Response / `/topic/broadcast` có thêm `source` (`TEACHER`/`STUDENT`), `sourceComputerId`, `sourceComputerName` (`docs/03` Mục 3.1).
- **Nguồn hình tách thành `FrameSource`** (`lib/frameSource.ts`): `{ draw(ctx, w, h): boolean; stop() }`. `ScreenFrameSource` = `<video>` của `getUserMedia` (như cũ); `RemoteJpegFrameSource` = JPEG Base64 của `/topic/remote/{id}` → `createImageBitmap` (chỉ giữ frame mới nhất, đang giải mã thì bỏ frame đến) → vẽ **letterbox** (giữ tỉ lệ, viền đen, hàm thuần `letterbox`) lên canvas 1280×720 riêng. Vòng frame 10 fps của `broadcastStore` chỉ gọi `source.draw(...)` nên **frame diff, ngân sách 560 KB/s, JPEG thích ứng, keyframe 1 s giữ nguyên**; `draw` trả `false` khi nguồn chưa có frame nào → bỏ tick.
- **Phiên Remote dùng chung** (`lib/remoteSession.ts`): Server ghi người xem theo `clientId` của app, nên modal và showcase cùng xem 1 máy là cùng 1 người xem. `holdRemote(id)` đếm số nơi đang xem; `remote/start` gọi lại vô hại, còn `remote/stop` **chỉ khi nơi cuối cùng thôi xem** (đóng modal trong lúc đang chiếu máy đó không cắt hình; dừng chiếu không đóng Remote mà giáo viên đang tự mở). `start`/`stop` cùng máy đi qua 1 hàng đợi tuần tự (`enqueueRemote`).
- **Trình tự bắt đầu:** subscribe `/topic/remote/{id}` → `remote/start` (409 `COMPUTER_OFFLINE` → báo "Máy … đang ngoại tuyến", không gọi `broadcast/start`) → `broadcast/start` với `sourceComputerId` → `broadcastStart` UDP → vòng frame. Không gọi `getUserMedia`. Hủy giữa chừng / lỗi → dọn như Mục 1 bước 5 (kể cả đóng phiên Remote nếu store là nơi xem cuối cùng).
- **Mất hình:** không có frame mới > 3 s (`StallDetector`) → giữ frame cuối (keyframe 1 s vẫn gửi frame cuối), thanh trạng thái hiện cảnh báo vàng "Đang chờ hình từ PC05…"; máy nguồn `OFFLINE` → "PC05 mất kết nối – các máy giữ hình cuối, đang chờ hình…". **Không tự dừng** (Server cũng không). Máy nguồn online lại → gọi lại `remote/start`.
- **STOMP kết nối lại:** gọi lại `remote/start` của máy nguồn và `broadcast/start` với cùng `computerIds` + `sourceComputerId`.
- **Dừng:** đóng UDP, REST `broadcast/stop`, `remote/stop` nếu store là nơi xem cuối cùng. Mất quyền phòng (accessSync) → `stopBroadcast(false)` như cũ.
- **Thanh trạng thái:** "Đang chiếu màn hình **PC05** cho cả lớp · Phòng … · N máy" + ô xem trước (canvas thu nhỏ sao chép từ canvas nguồn 2 lần/giây) + fps / Mbps / JPEG như cũ. Dải thông tin "Giáo viên X đang chiếu màn hình máy PC05 ở …" khi người khác chiếu. Modal Remote của chính máy nguồn hiện nhãn "Đang chiếu cho cả lớp".

---

## 2. REMOTE DESKTOP CANVAS (`RemoteDesktopModal`)
- Mở modal → subscribe `/topic/remote/{computerId}` → gọi REST `POST /api/v1/computers/{id}/remote/start`. Đóng modal (kể cả khi unmount) → unsubscribe + REST `.../remote/stop`.
- **STOMP kết nối lại** khi modal đang mở → subscribe lại **và gọi lại `remote/start`** (Server đã xóa phiên remote khi WebSocket ngắt hoặc khi khởi động lại). Server vừa khởi động thì STOMP (8080) thường nối lại **trước** Agent (8888) → `start` trả 409 `COMPUTER_OFFLINE`: giữ modal, lớp phủ "Máy đang offline – chờ kết nối lại", và khi `/topic/computers/status` báo `computerId` này khác `OFFLINE` → gọi lại `start`. Quy tắc chung: modal đang mở mà status của máy chuyển từ `OFFLINE` sang khác `OFFLINE` (Agent rớt mạng/khởi động lại) → gọi lại `start` (Server cũng tự gửi lại `START_REMOTE` khi còn người xem). Không có frame > 3s → hiện lớp phủ "Mất hình – đang kết nối lại...".
- **Không để phím/chuột bị kẹt:** modal giữ tập `code` phím và nút chuột đang nhấn; khi canvas `blur`, `mouseleave` hoặc đóng modal → gửi `keyup`/`mouseup` cho mọi phím/nút còn nhấn.
- Render (chỉ giữ frame mới nhất, đang decode thì bỏ frame đến):
  ```ts
  const bytes = Uint8Array.from(atob(msg.jpegBase64), c => c.charCodeAt(0));
  const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }));
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  ```
- `<canvas width={1280} height={720} tabIndex={0} className="w-full h-auto">`, tự focus khi mở để nhận phím.
- v1.8.5: canvas lấy đúng kích thước khung nhận được. Chế độ **Vừa khung** (mặc định) co vừa cửa sổ nhưng **không phóng to** quá độ phân giải thật (`res.w / devicePixelRatio`). Nút **"1:1 nét nhất"** hiện đúng từng điểm ảnh, có thanh cuộn. Tọa độ chuột vẫn chuẩn hóa theo kích thước CSS của canvas nên click đúng ở cả hai chế độ. Lựa chọn lưu `localStorage[labmaster.remote.actualSize]`.
- **Tọa độ:** `x = e.nativeEvent.offsetX / canvas.clientWidth`, `y = e.nativeEvent.offsetY / canvas.clientHeight` (dùng kích thước **hiển thị CSS**, không dùng `canvas.width`).
- Sự kiện gửi qua `/app/remote/{computerId}/input` theo định dạng `INPUT_EVENT` (`docs/01` Mục 3): `mousemove` (throttle 30 lần/s; v1.19: vị trí cuối trong lúc chờ được gửi khi hết 33 ms – con trỏ máy trạm dừng đúng chỗ), `mousedown`, `mouseup`, `wheel` (v1.19 `lib/wheel.ts`: cộng dồn `deltaY` theo pixel – `deltaMode` dòng ×40, trang ×chiều cao – mỗi 100 px = 1 nấc, `delta = −nấc × 120`, phần dư giữ lại; trước đây mỗi sự kiện = 1 nấc nên touchpad / chuột cuộn mượt cuộn quá xa, `docs/01` Mục 3), `keydown`, `keyup` (dùng `e.code`, bỏ qua `e.repeat` không cần thiết). `preventDefault()` cho phím và chặn `contextmenu`.
- Hiển thị FPS nhận được ở góc modal. (Độ trễ đo bằng quay video theo TC06, không tự tính được vì frame không mang thời điểm chụp.)

---

## 3. LƯỚI THEO DÕI PHÒNG MÁY (`Dashboard`)
- Load `GET /api/v1/rooms/{roomId}/computers`, sau đó cập nhật từ `/topic/computers/status` và `/topic/computers/metrics`. Status của `computerId` chưa có trong lưới: `roomId` trùng phòng đang xem → thêm thẻ mới (máy vừa đăng ký lần đầu – TC01); khác phòng → bỏ qua.
- **Còi báo động trên Dashboard:** Dashboard gọi `GET /api/v1/exams?roomId={roomId}&status=ACTIVE,ENDING`; có ca đang diễn ra → subscribe `/topic/exams/{examId}/alerts` và `/topic/exams/{examId}/status` (nhận `FINISHED` → unsubscribe). Gọi lại GET khi kết nối lại STOMP, khi giáo viên bấm Bắt đầu, hoặc khi có máy trong phòng chuyển `IN_EXAM` mà Dashboard chưa theo dõi ca nào (ca do giáo viên khác bắt đầu). Mỗi alert → thẻ máy nhấp nháy đỏ **và** hiện `AlertPopup` đỏ + âm thanh (giống trang ca thi; đang mở trang ca thi thì chỉ phát 1 lần) – đáp ứng F5.4 dù giáo viên đứng ở trang nào.
- STOMP `reconnectDelay: 3000`; mỗi lần kết nối lại → gọi lại REST để đồng bộ trạng thái.
- Cập nhật state theo lô bằng `requestAnimationFrame` (50 máy × 0,5 msg/s) để không re-render từng message.
- Lưới Tailwind responsive 4–6 cột. `ComputerCard`:
  - Tên máy, IP. Badge: Xanh lá `ONLINE`, Xám `OFFLINE`, Vàng `LOCKED`, Xanh dương (sky) `IN_EXAM`, **Đỏ nhấp nháy** khi có vi phạm trong 60s gần nhất (viền thẻ cũng nhấp nháy đỏ). **v1.19 (rà soát UX 12/12/2026, mã UX-01…UX-12):** (UX-01) thẻ máy chỉ hiện 1 huy hiệu phụ quan trọng nhất (Giơ tay → Rủi ro → USB → Bị chặn → Ngoại lệ → Rảnh), còn lại gộp "+N"; (UX-05) chân thẻ mặc định chỉ "Điều khiển" + "⋯", nút Khóa / Tiến trình / Tin nhắn hiện khi rê chuột, khi thẻ đang chọn hoặc có tin chưa đọc; (UX-06) viền vi phạm nhấp nháy 4 nhịp rồi đứng yên, nút **"Đã xem"** trên thẻ tắt báo đỏ (`alertStore.acknowledge`), còi gộp tối đa 1 lần / 5 s, ảnh thu nhỏ dùng chấm "Trực tiếp" tĩnh, huy hiệu trạng thái không còn nháy; (UX-09) nhãn trạng thái có icon riêng (✓ trực tuyến, khóa, bài thi, mất kết nối, ⚠ vi phạm) và thanh CPU/RAM/Đĩa vượt ngưỡng có vạch chéo; (UX-02) thanh hàng loạt chỉ để ngoài Khóa · Mở khóa · Gửi tin nhắn, còn lại trong menu **Thêm** theo nhóm Nội dung (Trình chiếu, Mở web / chương trình, Gửi file) · Phiên (Bật máy, Đăng xuất) · Nguồn điện (Khởi động lại, Tắt máy – chữ đỏ, cuối menu, vẫn qua hộp xác nhận); (UX-03) thanh công cụ 2 cụm [Tìm kiếm + Lọc trạng thái] | [Lưới/Sơ đồ + Màn hình/Chỉ số], dòng dưới: "Chọn tất cả", "N máy" / "N / M máy", KB/s ảnh thu nhỏ; (UX-04) đầu trang 1 nút chính theo vai trò, "Nhật ký chặn" là nút phụ, Quản trị viên: "Khởi động lại / Tắt cả phòng" gom vào menu **Nguồn cả phòng**; (UX-11) Tổng quan giảng viên: khối **Cần xử lý trước** (vi phạm, mất kết nối khi đang thi, cảnh báo tài nguyên, giơ tay, CPU > 85%, tin chưa đọc) rồi 4 chỉ số chính (Trực tuyến, Đang khóa, Vi phạm, Cảnh báo tài nguyên), các số liệu khác trong "Chi tiết"; (UX-07) chữ phụ nhỏ nhất 12 px, không còn chữ < 11 px, Cài đặt › Giao diện có **Cỡ chữ Nhỏ / Vừa / Lớn** (15 / 16 / 17.5 px gốc, `settings.fontScale`, áp trước lần vẽ đầu ở `theme-init.js`); (UX-08) chế độ sáng `--ok` 0 125 78, `--warn` 160 92 0 (≥ 5:1 trên trắng); (UX-10) tooltip riêng `TooltipHost` thay tooltip Windows: hiện sau 300 ms, hiện cả khi dùng Tab, `aria-describedby`; (UX-12) thanh bên Giảng viên nhóm theo buổi dạy: Trong buổi · Chuẩn bị · Sau buổi · Lớp & hệ thống; Quản trị viên dùng cùng nhãn cho cùng trang, "Lịch sử lệnh" cạnh "Nhật ký hoạt động". Chữ phụ đề trang ngắn gọn, bỏ câu hướng dẫn "bấm vào một dòng…".
  - Thanh CPU, RAM, Disk; CPU > 85% → màu đỏ.
  - Tên máy là liên kết tới **trang chi tiết** `/computers/:id` (bấm phần còn lại của thẻ vẫn là chọn máy).
  - Nút: `[Điều khiển]`, `[Khóa]/[Mở khóa]`, `[Tiến trình]` (mở `ProcessModal`: bảng PID/Tên/RAM, nút Kill chỉ hiện với ROLE_ADMIN) và menu `⋯`: **Chi tiết & biểu đồ**, **Bật máy (Wake-on-LAN)** (chỉ máy `OFFLINE`), **Gửi tin nhắn** (mọi vai trò), (ADMIN) Khởi động lại / Tắt máy.
- Chọn nhiều máy (checkbox, Shift+nhấp chọn dải) → thanh hành động nổi ở đáy vùng cuộn: Khóa / Mở khóa / **Gửi tin nhắn** / **Bật máy · N** (Wake-on-LAN) (gửi cho N máy ngoại tuyến trong số đã chọn; không có → nút mờ) / (ADMIN) Khởi động lại / Tắt máy, có hộp xác nhận (WoL vô hại nên không hỏi lại).
- **Phòng chưa có máy** (v1.3, `EmptyRoomGuide`): thay cho thông báo trống, hiện 3 bước kết nối Agent thật – (1) chạy `scripts\run_agent.bat --room <mã phòng>` trên máy sinh viên (hoặc cài cố định `release\Agent\install_agent.bat`); (2) Agent tự dò tìm máy chủ bằng UDP 8889 trong LAN (`ServerHost: "auto"`), khác mạng con thì `--server <IP>`; (3) mở tường lửa máy chủ `scripts\setup_server_firewall.bat` (TCP 8888, HTTP 8080, UDP 8889) + ghi chú bật WoL trong BIOS. Mỗi lệnh có nút sao chép.
- Thanh lọc (kiểu LCMS): ô tìm tên máy/IP (v1.19: mọi ô tìm – người dùng, máy, nhật ký, lịch sử lệnh, lưới giám sát gồm tên ứng dụng / tiêu đề cửa sổ – không phân biệt hoa thường **và dấu tiếng Việt**, `lib/textSearch.ts`; đăng xuất xóa luôn bảng "đã xem" của tin nhắn và bảng theo dõi Wake-on-LAN của phiên trước), bộ lọc trạng thái có đếm số, chuyển "Màn hình / Chỉ số", "Chọn tất cả".

### 3.1 Lưới giám sát màn hình (v1.2, `docs/03` Mục 2.7)
- Thanh công cụ Dashboard có nút chọn **"Màn hình" / "Chỉ số"** (mặc định "Màn hình", lưu `showThumbnails` trong `localStorage`). "Chỉ số" = thẻ như cũ, không nhận ảnh (Agent không phải chụp).
- Bật cho phòng đang xem (`hooks/useThumbnailFeed.ts`): subscribe `/topic/rooms/{roomId}/thumbnails` → `POST .../thumbnails/start` (header `X-Client-Id` do interceptor Axios gắn) → `GET .../thumbnails` lấy ảnh mới nhất Server đang giữ (hiện hình ngay, không chờ keyframe). Mỗi lần kết nối lại STOMP → gọi lại `start` + `GET` (idempotent).
- Đổi phòng / chuyển sang "Chỉ số" / rời Dashboard → unsubscribe + `POST .../thumbnails/stop`. Đăng xuất → `stop` chạy trong `onBeforeLogout` với token chụp trước (như `broadcastStop`). `start`/`stop` đi qua **1 hàng đợi tuần tự** để `stop` phòng cũ luôn tới Server trước `start` phòng mới (StrictMode / đổi phòng nhanh).
- `store/thumbnailStore.ts` **tách khỏi** `computerStore`: `items[computerId] = { src: data URL, at }`, mỗi máy giữ đúng 1 ảnh, xóa hết khi đổi phòng/tắt; máy chuyển `OFFLINE` → bỏ ảnh. Ảnh STOMP gom theo `requestAnimationFrame`; snapshot REST chỉ ghi khi mới hơn ảnh đang có (v1.19: ảnh STOMP nhận **sau lúc gửi GET** luôn được giữ – không so giờ Server với giờ máy Admin nữa; Server nhanh giờ hơn từng làm ảnh cũ của snapshot đè ảnh mới). Mỗi thẻ (`ScreenThumb`) chỉ select ảnh của chính nó → 1 ảnh mới re-render đúng 1 thẻ, `memo(ComputerCard)` vẫn hiệu quả. Đồng hồ dùng chung tick 1 s; selector trả chuỗi nguyên thủy nên chỉ re-render khi nhãn đổi.
- Ô ảnh 16:9 ở đầu thẻ (`object-cover`, viền mảnh, nền tối). Trạng thái: ảnh ≤ 4 s → chấm xanh "Trực tiếp"; 4–15 s → "x giây trước" (màn hình không đổi thì Agent không gửi lại, keyframe ≤ 10 s); > 15 s không có ảnh khi máy online → ảnh mờ + "Không có tín hiệu" (chưa từng có ảnh: "Đang chờ hình" trong 15 s đầu); `OFFLINE` → ô nét đứt "Máy ngoại tuyến". Máy `LOCKED`/`IN_EXAM` vẫn hiện ảnh (màn hình khóa / Kiosk thi) cùng badge trạng thái. Nhấp ảnh → mở `RemoteDesktopModal` của máy (như nút "Điều khiển").
- Khi bật, lưới dùng `minmax(232px, 1fr)` (chế độ Chỉ số dùng `224px` để hàng nút thao tác không bị chen) (≈ 4 cột ở 1366 px, 7 cột ở 1920 px). CSP bản đóng gói đã cho `img-src 'self' data: blob:`.

**v1.7 – chiều sâu lưới màn hình:**
- **Tự tạm dừng khi không ai nhìn:** cửa sổ Admin bị ẩn / thu nhỏ liên tục > 10 s (`document.visibilityState`, `hooks/usePageVisible.ts`) → gọi `thumbnails/stop` (Server báo các máy ngừng chụp); hiện lại → `start` + nạp ảnh mới nhất. Khoảng chờ 10 s tránh bật/tắt khi chỉ chuyển cửa sổ nhanh.
- **Nhịp chụp thích ứng** theo số máy online (Server, `docs/01` Mục 3): phòng đông máy tự giãn 3 s / 288 px để băng thông không tăng tuyến tính.
- **Băng thông hiển thị** cạnh nút "Màn hình": KB/s ảnh JPEG nhận được (trung bình trượt 10 s, tính từ độ dài base64), component riêng nên không làm render lại lưới thẻ.
- **Lưu ảnh bằng chứng:** nút máy ảnh góc trên phải ô ảnh (hiện khi rê chuột) lưu đúng ảnh đang hiển thị thành `LAB01-PC05_2026-11-20_09-30-15.jpg` (giờ chụp), không cần mở điều khiển từ xa.

### 3.2 Sơ đồ phòng máy (v1.6 F2, `components/SeatMap.tsx`, `lib/seatLayout.ts`)
- Thanh lọc có `Segmented` **"Lưới | Sơ đồ phòng"** (nhớ `settings.monitorView`). Ở chế độ Sơ đồ, ô tìm kiếm và bộ lọc trạng thái ẩn (sơ đồ luôn hiện mọi máy; chuyển sang Sơ đồ đặt lại bộ lọc). Lựa chọn **"Màn hình / Chỉ số"** vẫn áp dụng: bật Màn hình → mỗi ô có ảnh thu nhỏ từ `thumbnailStore`.
- Dữ liệu: `GET /rooms/{id}/layout` → `{roomId, rows, cols, seats:[{computerId,row,col}]}` (0-based); Server cũ (404/405) → dựng từ `RoomDto.layoutRows/layoutCols` + `ComputerDto.seatRow/seatCol` (mặc định 5 × 8). Subscribe `/topic/rooms/{id}/layout` → áp ngay; đang sửa thì hiện dải vàng "Người khác vừa lưu sơ đồ… [Tải bản mới]". Tải lại khi STOMP kết nối lại.
- Hiển thị: dải "Bảng · Bàn giáo viên" phía trên; nhãn hàng A, B, C…, cột 1..N; ô có máy: checkbox (dùng chung `selected` với chế độ Lưới → thanh hàng loạt / *Trình chiếu · N* vẫn chạy), chấm trạng thái, tên rút gọn ("PC05"), mã chỗ ("B3"), %CPU, biểu tượng ⊘ vàng nếu vừa bị chặn ứng dụng; ô trống viền gạch; máy chưa có chỗ nằm ở khay **"Chưa xếp chỗ"** dưới lưới. Lưới rộng (tới 20 cột) cuộn ngang **bên trong thẻ**, trang không cuộn ngang ở 1280 px.
- **Lớp phủ** (`Segmented`, nhớ `settings.seatOverlay`) + chú thích màu: *Trạng thái* (xanh lá trực tuyến / xám ngoại tuyến / hổ phách đang khóa / xanh dương đang thi / tím nhạt đang xem màn hình chiếu – `isWatchingBroadcast` theo `/topic/broadcast`, trừ máy nguồn showcase); *CPU* (thang `cpuColor` xanh → vàng → đỏ, ≥ 90% đỏ); *Cảnh báo* (tím = cảnh báo tài nguyên đang mở hoặc vi phạm thi trong 10 phút; vàng = bị chặn ứng dụng trong 10 phút; còn lại trung tính).
- Bấm ô → menu nổi (portal `position: fixed`, tự lật lên khi thiếu chỗ, đóng khi cuộn / Esc / bấm ra ngoài) dùng chung `ComputerMenuItems` với menu `⋯` của thẻ: Điều khiển, Khóa/Mở khóa, Tiến trình, Chi tiết & biểu đồ, Bật máy (WoL), Gửi tin nhắn, Trình chiếu màn hình máy này, (ADMIN) Khởi động lại / Tắt máy.
- **"Sắp xếp chỗ"** (mọi người có quyền ROOM): chế độ sửa – kéo thả HTML5 (`dataTransfer` = id máy) giữa các ô và khay; thả vào ô có máy → **đổi chỗ** (máy kéo từ khay thì máy cũ về khay); ô số Hàng / Cột (1..20, máy ngoài lưới mới về khay); **Tự xếp theo tên** (so số tự nhiên PC2 < PC10, lần lượt từng hàng, tự tăng số hàng nếu lưới nhỏ hơn số máy); **Bỏ xếp tất cả**; **Hủy** / **Lưu sơ đồ** (`PUT /rooms/{id}/layout` `{rows, cols, seats}` – thay toàn bộ; nút Lưu mờ khi chưa đổi hoặc có lỗi). Kiểm tra phía client cùng quy tắc Server (`validateLayout`: rows/cols 1..20, trong lưới, không trùng ô, không trùng máy, máy thuộc phòng) – lỗi hiện dải đỏ; 400 từ Server → toast kèm `message`.

### 3.3 Banner buổi học (v1.6 F4, `components/SessionBanner.tsx`)
- Nguồn: `store/roomExtrasStore.ts` (gắn trong `AppShell` qua `useRoomExtrasFeed(roomId)`): `GET /rooms/{id}/sessions/active` (204 → không có buổi) + subscribe `/topic/rooms/{id}/session` `{active, roomId, session, presentCount, onlineCount, totalComputers}`; tải lại khi STOMP kết nối lại. Server chưa hỗ trợ (404/405) → ẩn banner.
- Không có buổi → dải gạch "Chưa có buổi học nào đang mở…" + liên kết "Các buổi trước" + nút **Bắt đầu buổi học** → Modal nhập tiêu đề (gợi ý "Thực hành <phòng> – dd/MM", ≤ 150 ký tự) → `POST /rooms/{id}/sessions {title}`.
- Có buổi → "Buổi học: <tiêu đề> · 00:45:12 · 23/30 máy có mặt" (đồng hồ tính từ `startedAt`; `presentCount` gồm cả máy trễ; mẫu số = `totalComputers` của Server, thiếu thì số máy trong lưới) + "Xem điểm danh" + **Kết thúc buổi** (xác nhận) → `POST /sessions/{id}/end` → mở `/sessions/{id}`.

### 3.4 Kiểm soát ứng dụng (v1.6 F5, `components/FocusMode.tsx`, `lib/appPolicy.ts`)
- Header trang Giám sát: **Trình chiếu**, **Kiểm soát ứng dụng** (đang bật → biểu tượng hổ phách + nhãn "Đang chặn 6 ứng dụng" / "Chỉ cho phép 4 ứng dụng"), **Nhật ký chặn** (+ số lượt trong 10 phút).
- Tên hiển thị v1.6.1: "Trình chiếu" (thay "Chiếu màn hình GV"), "Trình chiếu màn hình máy này", "Kiểm soát ứng dụng" (thay "Chế độ tập trung"), "Nhật ký chặn ứng dụng", "Điểm danh", "Kết thúc buổi học"; tiêu đề cửa sổ "Hybrid LabMaster – Quản trị phòng máy".
- Dữ liệu (`roomExtrasStore`): `GET /rooms/{id}/app-policy` + `/topic/rooms/{id}/app-policy`; `GET /rooms/{id}/app-blocks?limit=100` + topic toàn cục `/topic/app-blocks` lọc `roomId` = phòng đang xem (khử trùng theo `id`, mới nhất trước, tối đa 200). Đổi phòng / 403 `ROOM_FORBIDDEN` của phòng / mất phân công (`onAccessChanged`) → xóa dữ liệu phòng cũ; đăng xuất → xóa.
- Modal: chế độ **Tắt / Chặn danh sách / Chỉ cho phép danh sách** (chọn "Chỉ cho phép" → cảnh báo vàng "Mọi ứng dụng có cửa sổ khác sẽ bị tắt – nhớ thêm trình duyệt/IDE cần dùng"); **bộ mẫu** dạng chip bật/tắt (*Mạng xã hội & chat*, *Game*, *Trình duyệt*, *Lập trình* – không có `javaw.exe`); danh sách chip có nút ✕; ô nhập tự do (tách dấu phẩy / chấm phẩy / xuống dòng, Enter để thêm); chuẩn hóa như Server (`normalizeAppName`: trim, bỏ đường dẫn, chữ thường, tự thêm `.exe`, regex `^[a-z0-9._+ -]{1,60}\.exe$`, bỏ trùng, ≤ 200) – mục sai hiện chữ đỏ; lời nhắn ≤ 200 ký tự. Lưu → `PUT /rooms/{id}/app-policy {mode, processes, message}` (OFF gửi `processes: []`); BLACKLIST/WHITELIST rỗng bị chặn ở client; 400 của Server hiện trong hộp thoại.
- Form chính sách (`FocusPolicyForm`) dùng lại trong lịch hẹn giờ `FOCUS_ON` (không có lựa chọn Tắt).
- Ngăn phải **"Nhật ký chặn"**: tên máy (liên kết chi tiết), tiến trình, tiêu đề cửa sổ, `FAILED` → chữ đỏ "Không tắt được: <error>", thời gian tương đối; trạng thái trống có hướng dẫn. Thẻ máy có badge vàng **"Chặn ứng dụng"**, ô sơ đồ có biểu tượng ⊘ khi máy bị chặn trong **10 phút** gần nhất (`isRecentBlock`).

---

## 4. QUẢN LÝ CA THI (`Exams`, `ExamDetail`)
- Upload file `.json` đề thi → kiểm tra phía client cùng quy tắc `docs/02` Mục 4 → hiện xem trước → `POST /api/v1/exams`.
- Danh sách ca thi theo phòng; nút **Bắt đầu** (ca `DRAFT`, khóa khi phòng đang có ca khác) / **Kết thúc** (ca `ACTIVE`) ngay trên từng dòng và trên trang chi tiết, đều có hộp xác nhận.
- Hộp tạo ca thi có nút **Dùng đề mẫu** (`samples/exam_sample_5q.json`, đề mẫu cũng được đóng gói kèm bộ cài trong `resources/samples`).
- Trang ca thi đang diễn ra:
  - Subscribe `/topic/exams/{id}/alerts` → `AlertPopup` đỏ + âm thanh cảnh báo (file `src/assets/alert.wav` đóng gói sẵn trong bundle, không tải mạng).
  - Subscribe `/topic/exams/{id}/submissions` → bảng điểm cập nhật realtime.
  - Đồng hồ còn lại của ca thi; subscribe `/topic/exams/{id}/status` → `ENDING` hiện "Đang thu bài (10s)...", `FINISHED` → chuyển sang xem kết quả (kể cả khi ca kết thúc do hẹn giờ). Mỗi lần STOMP kết nối lại → `GET /api/v1/exams/{id}` lấy lại trạng thái và `GET /results` lấy lại bảng điểm (không phụ thuộc sự kiện realtime đã lỡ).
- Ca thi đã kết thúc: `GET /api/v1/exams/{id}/results` → bảng điểm, danh sách vi phạm, danh sách chưa nộp; nút **Xuất CSV** (UTF-8 có BOM để Excel đọc đúng tiếng Việt). v1.9: tab **Phân tích** (`GET /exams/{id}/analytics` – thẻ tổng quan, phổ điểm 10 cột, độ khó từng câu, ma trận đáp án; tải lại khi có bài nộp mới) và **Xuất Excel chi tiết** (sheet Bảng điểm · Chi tiết đáp án · Phân tích câu hỏi). Hộp Tạo ca thi hiện tóm tắt đề (số câu theo loại, tổng điểm, ngân hàng câu hỏi) và có "Đề mẫu nâng cao".

---

## 4b. QUẢN TRỊ (`Admin`, chỉ `ROLE_ADMIN` – NICE TO HAVE, `docs/03` Mục 7)
- Tab **Tài khoản**: bảng tài khoản, thêm / sửa họ tên, vai trò / đặt lại mật khẩu (nhập 2 lần) / xóa (không xóa được chính mình hoặc tài khoản đã có dữ liệu).
  - v1.5: cột **Phòng phụ trách** – ADMIN: chip "Tất cả phòng" (không sửa); TEACHER: chip tên phòng (tối đa 3 + "+N", tooltip đủ danh sách), chưa có phòng → chip vàng "Chưa phân công"; Server cũ không trả `roomIds` → "—".
  - Nút **Phân công phòng** (chỉ dòng TEACHER) → `Modal` checkbox mọi phòng (tên, dải IP, số máy, giáo viên đang phụ trách), "Đã chọn x/y phòng", nút **Chọn tất cả / Bỏ chọn**, cảnh báo khi bỏ chọn hết; lưu bằng `PUT /api/v1/users/{id}/rooms` `{roomIds}` (thay thế toàn bộ, chỉ gửi id phòng còn tồn tại, bỏ trùng) → toast + tải lại bảng. Danh sách `GET /users` thiếu `roomIds` → hộp thoại tự gọi `GET /users/{id}/rooms` (có trạng thái đang tải / lỗi + Thử lại). Đang lưu thì không đóng được hộp thoại; lỗi (vd. 400 phòng không tồn tại) hiện trong hộp thoại.
  - Form **Thêm tài khoản** với vai trò Giảng viên: chọn phòng phụ trách ngay trong form (cùng danh sách checkbox); sau `POST /users` thành công → `PUT /users/{id}/rooms`. PUT lỗi → tài khoản vẫn được tạo, toast hướng dẫn dùng nút "Phân công phòng".
- Tab **Phòng máy**: thêm / sửa / xóa phòng (tên, dải IP, mô tả); sau khi đổi, danh sách phòng ở thanh bên được tải lại. v1.5: cột **Giáo viên phụ trách** (`RoomDto.teacherUsernames`, chỉ Server trả cho ADMIN): chip tên đăng nhập, rỗng → "Chưa có", thiếu trường → "—".
- Tab **Máy trạm**: theo phòng, tìm theo tên / IP / MAC; **chuyển phòng** (không cho máy đang thi) và **xóa** máy offline (máy đã thanh lý, máy thử nghiệm của `tools/mock-agent`).
- Dashboard nhận `/topic/computers/status` có `roomId` khác phòng đang xem cho một thẻ đang hiển thị → bỏ thẻ đó (máy vừa được chuyển phòng).

---

## 4c. PHÂN QUYỀN THEO PHÒNG (v1.5, `docs/03`, `docs/07`)
Giáo viên chỉ thấy và điều khiển phòng được ADMIN phân công; ADMIN thấy tất cả. Server là nguồn sự thật (lọc REST, lọc frame STOMP) – client chỉ phản ánh và **không bao giờ tự gộp "mọi phòng"** ngoài danh sách `GET /rooms` đã lọc.
- **Đồng bộ quyền** (`lib/accessSync.ts` – `refreshAccess`): gọi song song `GET /auth/me` (`roomIds`, `allRooms`) và `GET /rooms` khi vào app, mỗi lần STOMP kết nối lại, mỗi 30 s ở trang Tổng quan, sau khi sửa phòng ở trang Quản trị và sau mỗi sự kiện ROOM_FORBIDDEN. Các lần gọi chồng nhau được gộp (1 cặp request đang chạy + tối đa 1 lần chạy lại). Kết quả: `authStore.access`, vai trò/họ tên mới (đổi vai trò giữa phiên áp ngay), `computerStore.rooms` (+ `roomsLoaded`), chọn phòng bằng `pickRoom`: phòng đang xem nếu còn được phép → `lastRoomId` nếu còn được phép → phòng đầu tiên → không có (bỏ chọn). Phòng đang xem bị thu hồi → toast "Đã chuyển phòng máy". `/auth/me` lỗi (Server cũ) không chặn danh sách phòng.
- **ROOM_FORBIDDEN tập trung**: interceptor Axios (`api/http.ts`) nhận 403 có `error` (hoặc `code`) = `ROOM_FORBIDDEN` → `emitRoomForbidden({source:'rest', url, message, roomId/computerId/examId lấy từ URL})`. Một trình xử lý duy nhất (`initRoomAccess` gắn trong `AppShell`): toast lỗi "Bạn không được phân công phòng máy này" (tối đa 1 toast / 5 s) + `refreshAccess`. Request dọn dẹp (`remote/stop`, `thumbnails/stop`, `broadcast/stop`) gắn `silentForbidden` → không báo lại. Các màn hình nghe kênh sự kiện: `RemoteDesktopModal` đóng khi sự kiện trùng máy/phòng của nó hoặc khi danh sách phòng mới không còn phòng của máy (`onAccessChanged`); `useThumbnailFeed` dừng lưới ngay (unsubscribe, không gọi stop vì Server đã gỡ); trang Giám sát đóng Remote/Tiến trình khi phòng bị đổi; phát bài giảng cho phòng bị thu hồi → `stopBroadcast(false)` (dừng chụp, không gọi REST).
- **STOMP**: `realtime.setAllowedRooms` – không subscribe `/topic/rooms/{id}/**` của phòng không được phép (subscription đang sống bị hủy, được gắn lại nếu phòng được cấp lại; ADMIN = không lọc). Frame ERROR **sau** CONNECTED (Server từ chối SUBSCRIBE) → không đăng xuất, phát `ROOM_FORBIDDEN` (source `stomp`) để tải lại quyền; ERROR trước CONNECTED hoặc thông điệp nói về token → đăng xuất như cũ. Chống vòng lặp: ≥ 3 ERROR bị từ chối trong 60 s → dừng realtime và đăng xuất (không kết nối lại → ERROR mãi).
- **Chưa được phân công**: `roomsLoaded && rooms.length === 0` → `AppShell` thay nội dung các trang theo phòng (Tổng quan, Giám sát, chi tiết máy, Cảnh báo, Ca thi, chi tiết ca thi) bằng `NoRoomAssigned`: "Bạn chưa được phân công phòng máy nào. Liên hệ quản trị viên." + nút **Kiểm tra lại** (`refreshAccess`). Trang không được mount → không gọi API phòng, không lỗi console. Cài đặt, Lịch sử lệnh vẫn dùng được. Ô chọn phòng ở thanh bên hiện "Chưa được phân công phòng". ADMIN chưa tạo phòng nào → "Chưa có phòng máy nào" + nút mở trang Quản trị (chỉ Tổng quan / Giám sát / Ca thi).
- Kiểm thử: `lib/roomAccess.test.ts` (nhận diện lỗi, `pickRoom`, lọc topic, phân loại STOMP ERROR, chống vòng lặp, trạng thái trống), `lib/accessSync.test.ts` (fallback `lastRoomId`, bỏ chọn khi rỗng, gộp request/toast, interceptor), `lib/roomAssign.test.ts` (cột phòng phụ trách, chọn tất cả / bỏ chọn, lưu PUT).

---

## 5. ĐĂNG NHẬP
- Trang Login → `POST /api/v1/auth/login` → lưu token trong `authStore` (bộ nhớ). Mở lại app → đăng nhập lại.
- Ẩn các nút ADMIN-only theo `user.role` (Server vẫn kiểm tra quyền).
- Đăng nhập thành công → vào trang **Tổng quan** (`#/overview`). Trang Login: thẻ căn giữa trên nền gradient, giữ ô địa chỉ máy chủ, có nút đổi giao diện sáng/tối. (v1.3: **không còn** ô Chế độ trình diễn; cờ `demoMode` còn sót trong `localStorage` của bản cũ bị bỏ qua khi đọc cài đặt.)
- **Đổi mật khẩu** (v1.3, `ChangePasswordDialog`): menu người dùng trên header → "Đổi mật khẩu" → mật khẩu hiện tại / mới / nhập lại (8–72 ký tự, khác mật khẩu cũ, kiểm tra phía client trước) → `POST /api/v1/auth/change-password` → 204: toast thành công, phiên hiện tại giữ nguyên (JWT cũ còn hiệu lực tới khi hết hạn). Lỗi hiện **dưới từng ô** (`lib/password.ts`: `validatePasswordChange` trả lỗi theo ô; sau lần bấm đầu tiên kiểm tra lại khi gõ), focus nhảy tới ô lỗi đầu tiên. **400** "Mật khẩu hiện tại không đúng" → lỗi ở ô hiện tại (xóa ô đó, focus vào), 400 khác (độ dài, trùng mật khẩu cũ) → ô mật khẩu mới (`mapPasswordError`); **không đăng xuất** (interceptor chỉ logout với 401); **429** → dải lỗi chung "Bạn đã nhập sai mật khẩu hiện tại quá nhiều lần. Vui lòng đợi khoảng 5 phút rồi thử lại." Nút hiện/ẩn mật khẩu là nút thật (Tab tới được, `aria-pressed`); Enter ở bất kỳ ô nào gửi form (nút "Đổi mật khẩu" ở footer là `type=submit form=…`); đang gửi thì không đóng được hộp thoại. Thành công → đóng + toast "Đã đổi mật khẩu". `Modal` render qua portal vào `<body>` để hộp thoại mở từ header (có `backdrop-filter`) vẫn phủ toàn màn hình; mọi `Modal` có `aria-labelledby`, **giữ focus trong hộp thoại** (Tab / Shift+Tab vòng lại), focus ô `data-autofocus` / phần tử đầu tiên khi mở và trả focus về nút đã mở khi đóng.

---

## 6. GIAO DIỆN, ĐIỀU HƯỚNG & TỔNG QUAN (v1.2 – phong cách LCMS)

### 6.1 Hệ thống thiết kế
- Token màu khai báo bằng CSS variables (giá trị RGB) trong `src/index.css`, 2 bộ: **tối (mặc định)** và **sáng**; `tailwind.config.js` ánh xạ `bg`, `surface`, `surface2`, `surface3`, `line`, `line-strong`, `ink`, `muted`, `accent`, `ok`, `warn`, `crit`, `info` qua `rgb(var(--x) / <alpha-value>)`. Màu trạng thái: ok = xanh lá, warn = hổ phách, crit = hồng đỏ, info = xanh da trời, accent = xanh dương.
- Bóng `card / raised / pop / glow / btn`, bo góc `xl = 14px`, `2xl = 18px`; hoạt ảnh `fadeUp, scaleIn, slideRight, shimmer, toastBar, alarm`.
- Font `"Inter", "Segoe UI", system-ui` – **không** tải font từ CDN (CSP bản đóng gói); số, IP, tên máy dùng mono (`Cascadia Mono`/`Consolas`) với `tabular-nums`.
- Nền `body` gradient radial nhẹ theo `accent`/`info`, thanh cuộn mảnh, vòng focus `accent`.
- Không thêm thư viện UI/biểu đồ: thanh tỷ lệ, thanh tiến trình đều là CSS; biểu đồ đường (v1.3) là SVG vẽ tay (`components/MetricChart.tsx` + hàm thuần `lib/chart.ts`).
- Màu chuỗi biểu đồ `--series-1/2/3` (CPU xanh dương / RAM cam / Ổ đĩa xanh ngọc) – bộ phân loại riêng, tách khỏi màu trạng thái, đã kiểm tra phân biệt được với người mù màu ở cả nền tối và sáng.

### 6.2 Giao diện tối / sáng / theo hệ thống
- `settings.theme` ∈ `dark | light | system` (mặc định `dark`), đổi ở menu biểu tượng mặt trăng/mặt trời trên header và ở **Cài đặt → Giao diện**; áp ngay, không cần đăng nhập lại.
- Áp bằng thuộc tính `data-theme` trên `<html>`. `public/theme-init.js` (script thường, đặt trong `<head>`, **không inline** vì CSP `script-src 'self'`) đọc `labmaster.settings` và đặt `data-theme` **trước lần vẽ đầu** để không nháy màu; `lib/theme.ts` (`useTheme`) giữ trạng thái và theo dõi `prefers-color-scheme` khi chọn "Theo hệ thống".

### 6.3 Khung ứng dụng (`AppShell`)
- **Thanh bên** (`layout/Sidebar.tsx`, rộng 264 px, thu gọn 76 px chỉ còn biểu tượng – nhớ trong `settings.sidebarCollapsed`): khối thương hiệu "Hybrid LabMaster · QUẢN LÝ PHÒNG MÁY", ô chọn **phòng máy**, các nhóm điều hướng tiêu đề chữ hoa nhỏ:
  - GIÁM SÁT: Tổng quan (`/overview`), Giám sát phòng máy (`/monitor`, gồm cả chi tiết máy `/computers/:id`), Cảnh báo (`/alerts`, v1.3)
  - ĐIỀU HÀNH: Ca thi (`/exams`, badge "Đang thi"/"Thu bài" khi có ca diễn ra), Buổi học (`/sessions`, v1.6), Hẹn giờ (`/schedules`, v1.6), Lịch sử lệnh (`/history`, v1.3)
  - QUẢN LÝ (ADMIN): Quản trị (`/admin`)
  - HỆ THỐNG: Nhật ký hoạt động (ADMIN, `/audit`), Cài đặt (`/settings`)
  - Mục đang mở: nền `accent/10` + vạch dọc `accent` bên trái. Đáy: thẻ người dùng + nút đăng xuất, nút **Thu gọn**.
- **Header** (`layout/Header.tsx`): breadcrumb "Hybrid LabMaster › <trang>" kèm biểu tượng; viên trạng thái realtime từ `useConnection` – **Đã kết nối** (xanh) / **Đang kết nối lại** (vàng, < 15 s) / **Mất kết nối** (đỏ); menu giao diện; **chuông** gộp (mới nhất trước) các vi phạm ca thi (`alertStore.history`, bấm → trang ca thi) và **cảnh báo tài nguyên** (v1.3, `alertStore.resource`, bấm → trang chi tiết máy đó), badge số chưa xem, nút "Xem tất cả cảnh báo tài nguyên →". Nguồn cảnh báo tài nguyên: (1) `AppShell` subscribe `/topic/alerts` ở mọi trang – `OPENED` mới → +1 chưa xem, `OPENED` trùng id / `RESOLVED` / `ACKED` chỉ cập nhật dòng đã có; (2) **khi đăng nhập / mở lại app và mỗi lần STOMP kết nối lại**, `AppShell` gọi `GET /alerts?status=OPEN&limit=100` → `alertStore.seedResource` (`seedResourceAlerts`): thêm cảnh báo đang mở chưa có trong chuông (khử trùng theo id với sự kiện live; bỏ id đã nhận `RESOLVED` trong lúc chờ phản hồi), thời điểm hiển thị = `startedAt`; **số chưa xem cộng thêm số cảnh báo mới thêm mà chưa ai xác nhận** (`acknowledgedBy = null`) – cảnh báo đã có người xác nhận coi như đã xem; danh sách trả về đủ (< limit) thì dòng đang mở trong chuông mà không còn trong danh sách được đánh dấu đã đóng. Mở chuông → số chưa xem về 0; đăng xuất → xóa chuông. menu người dùng (họ tên, vai trò, Cài đặt, **Đổi mật khẩu**, Đăng xuất). Breadcrumb trang chi tiết máy: "Giám sát phòng máy › Chi tiết máy trạm".
- Dưới header: dải "Mất kết nối tới máy chủ" (khi mất kết nối), thanh **Đang phát bài giảng** (xem trước, thời gian, fps, Mbps, nút Dừng phát) hoặc dải "Giáo viên X đang phát...". `<main>` là vùng cuộn duy nhất; các trang dùng `Page` + `PageHeader` (eyebrow chữ hoa nhỏ, tiêu đề, mô tả, chip trạng thái, nút hành động).
- **Tên trên giao diện (v1.6):** nút *Trình chiếu* / *Dừng chiếu* (trước đây *Phát bài giảng* / *Dừng phát*). Có 2 cách bắt đầu: nút trên header trang Giám sát = **cả phòng**; chọn máy trên lưới (hoặc *Chọn tất cả*) → thanh "Đã chọn N máy" → *Trình chiếu · N* = **chỉ các máy đã chọn** (`computerIds`, `docs/03` Mục 3.1). Thanh trạng thái hiện "cả phòng" hoặc "N máy đã chọn". Khi STOMP kết nối lại, Admin App gọi lại `start` với đúng tập máy đó.
- **Xác nhận trước khi phát (v1.5):** bấm *Phát bài giảng* → hộp xác nhận "Phát bài giảng và khóa thao tác?". Hộp này báo cho giáo viên biết: mọi máy đang trực tuyến trong phòng sẽ hiện màn hình giáo viên và **bị khóa thao tác** (hook bàn phím, `docs/04` §11) cho tới khi bấm *Dừng phát*; Server mất kết nối quá 15 s thì các máy tự mở khóa. Hộp *Dừng phát* nhắc rằng các máy được mở khóa.
- `AlertPopup` (đỏ, kèm còi) vẫn hiện ở góc phải trên mọi trang.

### 6.4 Trang Tổng quan (`pages/Overview.tsx`, trang mặc định)
- Chỉ dùng dữ liệu sẵn có: `computerStore` (phòng đang chọn), `GET /rooms` (tải lại khi STOMP kết nối lại và mỗi 30 s), `useExamWatch`, `broadcastStore` (`phase`, `serverActive`), `alertStore.history`, và (ADMIN) `GET /audit-logs?limit=8`.
- Đầu trang: "CHÀO BUỔI SÁNG/TRƯA/CHIỀU/TỐI, <HỌ TÊN>", "Tổng quan hệ thống", chip (realtime, phòng đang xem, số phòng/máy), nút **Lưới màn hình** (→ `/monitor`) và **Phát bài giảng** (`BroadcastButton`, cùng hành vi trang giám sát).
- 8 thẻ số liệu: Tổng số máy, Trực tuyến (CPU/RAM trung bình), Ngoại tuyến, Đang khóa, Đang thi, Ca thi đang diễn ra, Phát bài giảng, Vi phạm (trong phiên).
- "Trạng thái phòng máy": thanh tỷ lệ chồng (Trực tuyến / Đang khóa / Đang thi / Ngoại tuyến) + 4 ô; "Vi phạm theo loại".
- "Tài nguyên máy trạm": CPU/RAM/Ổ đĩa trung bình + số máy quá tải CPU; top 5 CPU, top 5 RAM.
- "Điều hành nhanh": **Khóa cả phòng**, **Mở khóa cả phòng** (qua `CommandDialog`, cùng xác nhận như trang giám sát), **Bật cả phòng** (v1.3: Wake-on-LAN tới các máy `OFFLINE` của phòng, mờ khi mọi máy đang bật), **Gửi tin nhắn cả phòng** (`MessageDialog`), Ca thi; bên phải: **Hoạt động gần đây** (ADMIN) hoặc danh sách phòng máy (giảng viên – bấm để chuyển phòng).

### 6.5 Hộp thoại Gửi tin nhắn (`MessageDialog` trong `CommandDialogs.tsx`)
- Mở từ: thanh hành động hàng loạt, menu `⋯` của thẻ máy, "Gửi tin nhắn cả phòng" ở Tổng quan. **Mọi vai trò.**
- Nội dung: tóm tắt người nhận (chip tên máy, số trực tuyến/ngoại tuyến; ghi chú máy offline không nhận, máy đang thi vẫn nhận), ô nhập nhiều dòng có bộ đếm **≤ 500** ký tự, thời gian hiển thị **10 / 15 (mặc định) / 30 / 60 giây**, mẫu nhanh ("Còn 5 phút nữa hết giờ làm bài.", "Các em lưu bài và chuẩn bị tắt máy.", "Tập trung nghe giảng.", "Không sử dụng điện thoại trong giờ học."), khung xem trước; Ctrl+Enter để gửi.
- Gửi: `POST /api/v1/computers/commands` `{targetComputerIds, command: "SEND_MESSAGE", message, durationSeconds}` (`api.sendMessage`, `docs/03` Mục 2.3) → toast (`summarizeMessage`) "Đã gửi tới N máy · M máy ngoại tuyến không nhận được (PC03, …)". Nhật ký: action `SEND_MESSAGE` hiển thị "Gửi tin nhắn".

### 6.6 Trang chi tiết máy trạm (`pages/ComputerDetail.tsx`, `/computers/:id` – v1.3)
- Mở từ: tên máy trên thẻ, menu `⋯` → "Chi tiết & biểu đồ", tên máy ở bảng Cảnh báo / Lịch sử lệnh, mục cảnh báo tài nguyên trong chuông.
- Thông tin máy: `GET /api/v1/computers/{id}` (cùng `ComputerDto` với `GET /rooms/{roomId}/computers`, có `roomId`, `agentVersion`); **404 `NOT_FOUND`** → trạng thái "Không tìm thấy máy trạm" + liên kết về Giám sát. Server cũ chưa có endpoint (405 / 404 không phải `NOT_FOUND`) → dự phòng dò `GET /rooms/{id}/computers` của các phòng. Máy thuộc phòng đang xem: trạng thái / chỉ số lấy tiếp từ `computerStore` (đã gom realtime). Lỗi mạng → khối lỗi có nút **Thử lại**. Thẻ "Thông tin máy": tên, phòng, IP, MAC, HĐH / CPU / RAM / Ổ đĩa (`specs` là JSON tự do của Agent – trường thiếu hiện "—"), phiên bản Agent (`agentVersion`), kết nối lần cuối ("Chưa từng kết nối" nếu `lastHeartbeat = null`).
- Route `/computers/:id` dựng lại trang theo `key = id` (chuyển thẳng máy 3 → máy 5 không giữ số liệu, tab, biểu đồ của máy trước). Mỗi loại dữ liệu (thông tin, biểu đồ, cảnh báo, lịch sử lệnh) đi qua `lib/latest.ts → createLatest()`: chỉ phản hồi của request **mới nhất** được áp dụng (bấm 24 giờ rồi 7 ngày nhanh, phản hồi 24 giờ về muộn bị bỏ). Đổi khoảng thời gian chỉ tải lại biểu đồ, không kéo theo 3 request còn lại.
- Đầu trang: tên máy + `StatusPill`, chip IP / MAC / "Đang gửi chỉ số" hoặc "Lần cuối …", số cảnh báo đang mở; nút **Điều khiển** (máy online) hoặc **Bật máy (Wake-on-LAN)** (máy offline), Khóa/Mở khóa, Tin nhắn, Tiến trình, (ADMIN) Khởi động lại / Tắt máy – dùng lại `CommandDialog`, `MessageDialog`, `RemoteDesktopModal`, `ProcessModal`.
- 3 ô chỉ số hiện tại (CPU / RAM / Ổ đĩa, cập nhật từ `/topic/computers/metrics` lọc theo `computerId`) kèm trung bình và đỉnh trong khoảng đang xem.
- Tab **Hiệu năng**: `GET /api/v1/computers/{id}/metrics?range=1h|6h|24h|7d` (bucket 30 s / 120 s / 300 s / 1800 s; `t` = đầu bucket theo giờ địa phương của Server, không kèm múi giờ). `MetricChart` vẽ 3 đường (2 px, bo tròn), vùng tô nhạt dưới chuỗi đầu tiên đang hiện, lưới ngang 0/25/50/75/100 %, mốc giờ tròn theo giờ địa phương (7 ngày: dd/MM), đường nét đứt **ngưỡng cảnh báo** đang bật (`GET /alert-rules`; các chuỗi cùng ngưỡng gộp 1 nhãn). Khoảng trống > 2,5 bucket (máy tắt – Server bỏ bucket rỗng) hoặc giá trị `null` → ngắt nét, không nối thẳng. Điểm lẻ (1 bucket kẹp giữa 2 khoảng trống / `null`, hoặc chỉ có 1 điểm) vẽ thành chấm tròn (`isolatedIndices`). Mốc trục X ở khung 1h/6h/24h là HH:mm, riêng mốc nửa đêm hiện dd/MM; mốc sát mép neo chữ vào trong. Chú giải là nút bật/tắt từng chuỗi (luôn giữ ≥ 1) và hiện giá trị của điểm đang trỏ / mới nhất. Rê chuột: đường dọc + chấm có viền nền + tooltip (thời điểm, 3 giá trị, đỉnh CPU/RAM khi bucket > 30 s), tooltip tự lật sang trái ở mép phải. Con trỏ lưu theo **thời điểm** (không theo chỉ số mảng) nên không nhảy điểm khi điểm realtime nối thêm / cửa sổ trượt. **Bàn phím:** biểu đồ nhận focus (Tab, viền focus), ←/→ từng điểm, PageUp/PageDown 10 điểm, Home/End, Esc bỏ trỏ; tooltip là vùng `aria-live`. Id `linearGradient` / `clipPath` sinh bằng `useId` (nhiều biểu đồ cùng trang không đụng nhau). Rộng theo `ResizeObserver` (đo ngay lần vẽ đầu), SVG nên sắc nét ở mọi DPI. Khoảng **1 giờ**: mỗi mẫu realtime (~2 s) được cộng dồn vào bucket 30 s hiện tại (`appendSample`), cửa sổ trượt theo đồng hồ, chấm ở điểm cuối + nhãn "Đang cập nhật trực tiếp". Kết nối lại STOMP → tải lại.
- Tab **Cảnh báo**: `GET /alerts?status=ALL&computerId={id}&limit=50`, cập nhật theo `/topic/alerts`, thời lượng tăng theo đồng hồ. Tab **Lịch sử lệnh**: `GET /commands/history?computerId={id}` (tải lại khi máy đổi trạng thái). Mỗi tab có trạng thái tải / trống / **lỗi + Thử lại** riêng (lỗi không còn bị hiển thị nhầm thành "Chưa có cảnh báo"). Nút bị mờ có `title` giải thích (máy ngoại tuyến / đang thi); Bật máy dùng biểu tượng ⚡ (`Zap`, như ở thẻ máy) – biểu tượng nguồn chỉ dùng cho Tắt máy.

### 6.7 Trang Cảnh báo tài nguyên (`pages/Alerts.tsx`, `/alerts` – v1.3, mọi vai trò)
- Bộ lọc **Đang mở** (`GET /alerts?status=OPEN` – luôn truyền `status` vì mặc định của Server là `ALL`) / **Tất cả (30 ngày)** (`status=ALL`), `limit=200`; tải lại khi STOMP kết nối lại; đổi bộ lọc xóa bảng cũ và chỉ nhận phản hồi mới nhất (`createLatest`). Lỗi lần đầu → khối lỗi + Thử lại; lỗi khi làm mới → dải cảnh báo vàng phía trên bảng (giữ dữ liệu cũ). Nhãn "Cập nhật trực tiếp" chuyển thành "Tạm ngưng cập nhật" (vàng) khi mất kết nối realtime. Sự kiện `/topic/alerts` áp trực tiếp (`lib/alerts.ts`): `OPENED` thêm đầu bảng, `RESOLVED` bỏ khỏi "Đang mở" / cập nhật ở "Tất cả", `ACKED` cập nhật người xác nhận.
- Bảng (`AlertTable`): trạng thái (Đang vượt ngưỡng / Đã bình thường), máy (liên kết chi tiết), chỉ số – cảnh báo **đang mở** hiện giá trị realtime ("hiện tại") nếu máy thuộc phòng đang xem, nếu không thì giá trị lúc mở ("lúc mở" – Server chỉ lưu đỉnh thật khi đóng); cảnh báo đã đóng hiện "đỉnh"; ngưỡng; thời điểm bắt đầu; thời lượng (đang mở: tăng theo đồng hồ); nút **Xác nhận đã xem** → `POST /alerts/{id}/ack` (đã xác nhận: tên + thời điểm).
- ADMIN thấy thẻ **Ngưỡng cảnh báo** chỉnh được (3 cột CPU / RAM / Ổ đĩa): công tắc bật/tắt, thanh trượt + ô số 50–100 %, thời gian kéo dài (Báo ngay / 30 giây … 1 giờ), nút Hoàn tác / Lưu từng chỉ số → `PUT /alert-rules/{metric}` (gửi đủ 3 trường). Kiểm tra phía client `lib/alertRules.ts` (`ruleError`: ô trống / ngoài 50–100 / thời gian ngoài 0–3600 → chữ đỏ dưới cột, nút Lưu mờ); cột đã sửa có chấm vàng + nền nhạt, đầu thẻ có badge "N thay đổi chưa lưu". Lỗi 400 → toast kèm `message` của Server; **403** (vai trò bị hạ ở Server trong phiên) → toast "Không có quyền chỉnh ngưỡng" và thẻ chuyển sang chế độ chỉ xem. **Giảng viên** thấy cùng thẻ ở chế độ **chỉ xem** (badge "Chỉ xem", mỗi chỉ số 1 dòng "≥ 90% liên tục 1 phút" / "Đang tắt") để biết khi nào cảnh báo được mở.

### 6.8 Trang Lịch sử lệnh (`pages/CommandHistory.tsx`, `/history` – v1.3, mọi vai trò)
- `GET /api/v1/commands/history?computerId=&limit=100|200|500`: giảng viên chỉ thấy lệnh của mình, ADMIN thấy tất cả (Server lọc). Bộ lọc: tìm (tài khoản, tên máy, chi tiết; nút ✕ / Esc để xóa), loại lệnh (`COMMAND_ACTIONS`, lọc phía client), máy (lọc phía Server – đổi máy xóa bảng cũ), số bản ghi, nút **Xóa bộ lọc**; công tắc **tự làm mới mỗi 15 s** (bỏ qua khi cửa sổ bị ẩn) + khi STOMP kết nối lại; chỉ nhận phản hồi mới nhất (`createLatest`). Bộ đếm "N/M lệnh · cập nhật lúc HH:mm:ss". Trạng thái: đang tải / lỗi + Thử lại / dải lỗi khi làm mới / "Không có lệnh phù hợp" (có bộ lọc) / "Chưa có lệnh nào". Bảng: thời gian, người thực hiện, lệnh (nhãn màu như Nhật ký), máy (liên kết chi tiết), chi tiết.

### 6.9 Wake-on-LAN (v1.3)
- `POST /api/v1/computers/commands` `{targetComputerIds, command: "WAKE_ON_LAN"}` (`api.wakeOnLan`, mọi vai trò) – gọi qua `wakeComputers()` trong `CommandDialogs.tsx`, không cần hộp xác nhận. Toast tóm tắt (`lib/commandSummary.ts → summarizeWake`), câu đầy đủ, nêu tên máy (tối đa 3 tên + "và N máy khác"): tiêu đề "Đã gửi lệnh bật N máy"; nội dung "Đã gửi gói Wake-on-LAN tới N máy (PC05, PC09). Máy sẽ trực tuyến sau khi khởi động xong, thường mất 1–2 phút. Bỏ qua M máy đang bật: … (`skippedOnline`). Không gửi được tới K máy: … (`skippedOffline` – Server không gửi được gói UDP)". Không gửi được máy nào → toast lỗi ("Không gửi được lệnh bật máy") / thông tin ("Không có máy nào cần bật"). UDP không có xác nhận nên toast chỉ nói "đã gửi gói". Nút đang gửi hiện vòng xoay và không bấm lại được (chi tiết máy, thanh hàng loạt "Bật máy · N", "Bật cả phòng").
- Điểm gọi: menu `⋯` thẻ máy offline, thanh hàng loạt ("Bật máy · N", tooltip/`aria-label` "Bật máy (Wake-on-LAN)…"), nút trên trang chi tiết máy offline, "Bật cả phòng" ở Tổng quan. Máy phải bật WoL trong BIOS/UEFI và card mạng.

### 6.11 Trạng thái dữ liệu & khả năng truy cập (v1.3)
- Mọi trang / tab mới có đủ 4 trạng thái: đang tải (skeleton / `Loading`), trống (`Empty` có hướng dẫn), lỗi lần đầu (`ErrorState` + nút Thử lại), lỗi khi làm mới (`Callout` vàng, giữ dữ liệu cũ).
- Đăng xuất (bấm tay, 401, JWT hết hạn): `onBeforeLogout` xóa chuông (`alertStore`) **và** danh sách phòng / máy (`computerStore`) để tài khoản đăng nhập sau không thấy dữ liệu phiên trước; mọi subscription STOMP nằm trong `useEffect` có hàm hủy (đổi trang / đổi máy / đăng xuất đều unsubscribe).
- Nút chỉ có biểu tượng đều có `aria-label` (chuông kèm số chưa xem, ⋯ thẻ máy, đăng xuất, bỏ chọn, sao chép lệnh); `IconButton`, tab, nhóm nút (`Segmented` – `role=group` + `aria-pressed`), công tắc (`Toggle` dùng chung, `role=switch`) có viền focus. Chữ số dùng `.num` (mono) chỉ cho con số, không cho cả câu tiếng Việt.

### 6.10 Bỏ Chế độ trình diễn (v1.3)
- Đã xóa `src/mock/**` (mockServer, mockAdapter, thumbnailSim, remoteScreenSim), cờ `demoMode` trong `AppSettings`, ô chọn ở Login / Cài đặt, nhãn ở thanh bên / Tổng quan, nhánh demo của `realtime.ts` / `http.ts` / `broadcastStore.ts`. App luôn nói chuyện với Server thật; để thử giao diện khi chưa có máy sinh viên, chạy `tools/mock-agent` hoặc `scripts\run_agent.bat` ngay trên máy chủ.

### 6.12 Trang Hẹn giờ (`pages/Schedules.tsx`, `/schedules` – v1.6 F3, mọi vai trò)
- `GET /schedules?roomId=` (phòng đang chọn), tải lại khi STOMP kết nối lại; `/topic/schedules` `{scheduleId, roomId, lastRunAt, lastResult, enabled, nextRunAt}` → cập nhật dòng (xóa: `{…, deleted: true}` → bỏ dòng) + tải lại danh sách sau 0,8 s.
- Bảng: công tắc Bật (PUT cả lịch với `enabled` đảo), tên (+ ca thi / tiêu đề buổi / người tạo), hành động (chip màu có biểu tượng), lịch chạy ("T2–T6 07:00" hoặc "20/11 07:00" + "Lần tới: Hôm nay 17:30 / Ngày mai 06:45 / T2 16/11 06:45" từ `nextRunAt`), kết quả lần trước (vàng khi "Bỏ lỡ…" / "Không chạy…"), thao tác **Chạy ngay** (xác nhận → `POST /schedules/{id}/run-now`), Sửa, Xóa (xác nhận). Lịch `SHUTDOWN` với giảng viên: chỉ xem (Server trả 403).
- Form (`components/ScheduleFormModal.tsx`): mẫu nhanh "Bật máy 6:45 sáng T2–T6", (ADMIN) "Tắt máy 17:30 T2–T7"; tên (1..100), hành động (`SHUTDOWN` ẩn với TEACHER), kiểu lặp **Hằng tuần** (chip T2..CN → `daysOfWeek` 1 = T2 … 7 = CN; Server đổi sang bitmask) / **Một lần** (ngày ≥ hôm nay → `runDate`), giờ (`runTime "HH:mm"`); tham số theo hành động: ca thi (`examId`, ca chưa kết thúc của phòng) cho `START_EXAM`/`END_EXAM`, lời nhắn khóa `{message}` (≤ 200), tiêu đề buổi `{title}` (≤ 150, trống = Server tự đặt), chính sách tập trung `{mode, processes, message}`. Chỉ gửi `params` của đúng hành động (`paramsFor`). Kiểm tra phía client `lib/schedule.ts → validateSchedule`; lỗi Server hiện ở chân hộp thoại.

### 6.13 Buổi học & báo cáo cuối buổi (`pages/Sessions.tsx` `/sessions`, `pages/SessionReport.tsx` `/sessions/:id` – v1.6 F4)
- Danh sách: `GET /rooms/{id}/sessions?limit=50` (mới nhất trước) – tiêu đề (+ "Đang diễn ra"), bắt đầu, kết thúc, thời lượng, người bắt đầu; nút **Bắt đầu buổi học** (mờ khi đang có buổi). Bấm dòng → báo cáo.
- Báo cáo: `GET /sessions/{id}/report` → 4 thẻ số (Có mặt x/y – gồm cả trễ, Đi trễ, Vắng, Sự kiện), bảng **Điểm danh** (sắp theo chỗ ngồi rồi tên; lọc Tất cả / Có mặt / Trễ / Vắng có đếm; tìm máy / tài khoản Windows / IP / chỗ) và thẻ tab **Cảnh báo / Vi phạm thi / Ứng dụng bị chặn / Lệnh giáo viên**. Buổi đang mở → tự làm mới 30 s/lần. Đổi sang phòng khác → về `/sessions`. 404 → "Không tìm thấy buổi học".
- **Xuất Excel** (`lib/reportXlsx.ts`, dependency `exceljs` 4.4.0 – nạp động, chunk riêng): workbook 6 sheet *Tổng quan, Điểm danh, Cảnh báo, Vi phạm thi, Ứng dụng bị chặn, Lệnh giáo viên*; dòng tiêu đề in đậm + nền, cố định dòng đầu, AutoFilter, độ rộng cột, ngày giờ `dd/mm/yyyy hh:mm` (giữ nguyên "giờ đồng hồ" của Server – `excelDate`). Tải về bằng `<a download>` Blob, tên `BaoCao_<phòng>_<yyyymmdd>_<tiêu đề>.xlsx` (không dấu).
- **Xuất PDF:** Electron → IPC **`report:pdf`** (`window.labmaster.saveReportPdf(tênFile)`): main gọi `webContents.printToPDF({pageSize:'A4', printBackground, preferCSSPageSize})` rồi `dialog.showSaveDialog` (mặc định thư mục Documents) và ghi file → `{saved, path}`. Trình duyệt (chế độ test) → `window.print()`. Bản in là cây DOM riêng render qua portal `.print-root` (A4, nền trắng, chữ đen): tiêu đề trường VKU, thông tin phòng / buổi / thời gian / giáo viên, dòng tổng hợp, 5 bảng, chỗ ký xác nhận. CSS `@media print` trong `index.css` ẩn toàn bộ app (`body > *:not(.print-root)`), lặp tiêu đề bảng mỗi trang.
- Điều hướng: nhóm ĐIỀU HÀNH thêm **Buổi học** (`/sessions`) và **Hẹn giờ** (`/schedules`); 2 trang này thuộc nhóm "trang theo phòng" của `noRoomState` (giáo viên chưa được phân công / ADMIN chưa có phòng → `NoRoomAssigned`).
- Nhật ký: nhãn tiếng Việt cho `UPDATE_LAYOUT`, `CREATE/UPDATE/DELETE_SCHEDULE`, `SCHEDULE_RUN`, `SESSION_START`, `SESSION_END`, `APP_POLICY` (`lib/format.ts`).
- Kiểm thử (vitest, hàm thuần): `lib/frameSource.test.ts` (letterbox, phát hiện mất hình), `lib/seatLayout.test.ts` (kiểm tra sơ đồ, tự xếp, reducer kéo thả, lớp phủ), `lib/schedule.test.ts` (định dạng lặp, `daysOfWeek` ↔ bitmask, lần chạy tới, kiểm tra form), `lib/attendance.test.ts` (lọc / tóm tắt điểm danh), `lib/appPolicy.test.ts` (chuẩn hóa tên, bộ mẫu, sự kiện chặn), `lib/reportXlsx.test.ts` (dữ liệu → hàng, ghi/đọc lại file .xlsx thật).

---

## 7. NÂNG CẤP CHIỀU SÂU v1.7 (10 tính năng điều khiển máy trạm)
- **Fail-safe:** sự kiện `FAILSAFE` trên `/topic/computers/events` → thông báo vàng "LAB01-PC05 đã tự mở khóa – mất kết nối máy chủ 17 giây khi đang bị khóa. Máy đã được khóa lại tự động" (`lib/computerEvents.ts`); nhật ký `FAILSAFE_UNLOCK` hiển thị tiếng Việt.
- **Lưới màn hình:** tạm dừng khi cửa sổ ẩn > 10 s, băng thông KB/s, nút lưu ảnh bằng chứng (Mục 3.1).
- **Khóa có thời hạn:** hộp Khóa có "Thời hạn khóa" (5–90 phút hoặc đến khi mở tay); thẻ máy hiện "Mở lúc HH:mm"; thông báo kết quả ghi giờ tự mở. Hộp lệnh không đóng được khi đang gửi.
- **Tin nhắn:** chọn mức Thông báo / Nhắc nhở / Khẩn (khẩn ở lại tới khi sinh viên bấm "Đã hiểu"); bảng góc dưới trái "Đã xem x/N" + danh sách máy chưa xem cập nhật trực tiếp (`store/messageReceiptStore.ts`, sự kiện `MESSAGE_READ`).
- **Wake-on-LAN:** bảng theo dõi "Đang chờ máy khởi động x/N · m:ss" 4 phút; hết giờ nêu máy chưa lên + gợi ý kiểm tra (`store/wakeTrackerStore.ts`).
- **Khởi động lại / tắt máy:** chọn đếm ngược 5 s – 5 phút; thông báo kết quả có nút **"Hủy lệnh"**; thẻ máy hiện "Tắt HH:mm" (đỏ) và menu "…" có "Hủy lệnh" (ADMIN).
- **Task Manager:** cột CPU (tô màu ≥ 15 % / ≥ 50 %), tiêu đề cửa sổ dưới tên, sắp xếp CPU / RAM / tên, tự làm mới 5 s, tiến trình được bảo vệ có biểu tượng khóa và nút Kết thúc bị vô hiệu (`lib/processes.ts`).
- **Điều khiển từ xa:** canvas theo độ phân giải thật của khung hình (không méo), thanh trên hiện fps · KB/s · độ phân giải; nút **"Gửi văn bản"** (Enter để gửi, hỗ trợ tiếng Việt, cắt 500 ký tự / sự kiện – `lib/remoteText.ts`).
- **Trình chiếu giảng viên:** nút **Tạm dừng hình / Tiếp tục** – khi tạm dừng không chụp màn hình mới, gửi lại mỗi 1 s khung cuối kèm dải "Giảng viên đang tạm dừng trình chiếu" (máy vào sau vẫn có hình); ô **"Nhận hình x/N"** tổng hợp `broadcast` của các máy đang được chiếu, rê chuột xem máy không có hình / mất gói và nguyên nhân thường gặp (`lib/broadcastRx.ts`).
- **Trình chiếu màn hình sinh viên:** đổi nguồn **không dừng phiên** – "Trình chiếu màn hình máy này" khi đang chiếu cùng phòng thành "Chuyển nguồn trình chiếu sang …", thanh trình chiếu có "Chiếu màn hình của tôi" để quay lại giảng viên (`switchBroadcastSource`: lấy nguồn mới trước, gọi lại `broadcast/start` cùng clientId – Server đổi nguồn tại chỗ, máy nguồn cũ trở lại nhận hình; lỗi → giữ nguồn cũ).

---

## 8. BÀI TẬP THỰC HÀNH – PHÁT & THU BÀI (v1.10, `docs/03` Mục 15)

- Mục điều hướng **Bài tập** (dưới "Bài kiểm tra", cả giảng viên và quản trị – theo phòng được phân công), route `#/workspaces` và `#/workspaces/:id`.
- **Tạo bài tập:** tên, thời gian làm bài (phút), nguồn đề = **Chọn thư mục** hoặc **Chọn file .zip** (hộp thoại Electron ở main process – IPC `workspace-pick-folder` / `workspace-pick-zip`; main đọc thư mục đệ quy, bỏ `node_modules`, `.git`, `bin`, `obj`, `.vs`; ≤ 2 000 file, ≤ 50 MB, trả `{name, files:[{path, data:ArrayBuffer}]}` – renderer gửi multipart lên Server). Hiện số file + dung lượng trước khi tạo.
- **Chi tiết bài tập:**
  - Đầu trang: trạng thái, đồng hồ đếm ngược tới `deadlineAt` (theo `serverNow` để không lệch giờ) – hết giờ hiện đỏ "Đã hết giờ · trễ N phút" và làm nổi nút **Thu bài**.
  - Nút theo trạng thái: DRAFT → **Phát đề**; RUNNING → **Gia hạn** (+5 / +10 / +15 phút), **Thu bài**; COLLECTING → **Thu lại máy còn thiếu**, **Kết thúc**; CLOSED → **Xóa**. Mọi nút có hộp xác nhận. Hết giờ **không** tự thu.
  - Bảng từng máy: tên máy, online, trạng thái (Chưa nhận / Đã nhận đề / Lỗi nhận đề / Đã nộp / Nộp lỗi), mã + họ tên, nộp lúc, trễ (phút), số file + dung lượng, nút tải bài của máy, nút **Thu lại** từng máy. Cập nhật realtime qua `/topic/workspaces/{id}/progress`.
  - **Tải tất cả bài nộp:** chọn thư mục (IPC `workspace-save-dir`) → main lưu `<thư mục>/<TenBai>_<yyyyMMdd-HHmm>/` gồm từng file `[MaSV]_[HoTen]_[TenBai].zip` + `DanhSach.csv` (giải nén từ `submissions.zip` của Server; main chỉ ghi file vào thư mục người dùng vừa chọn). Có thêm nút tải file đề.

---

## 9. TIN NHẮN 2 CHIỀU, GIƠ TAY, CHỌN CỬA SỔ & BÚT VẼ KHI TRÌNH CHIẾU (v1.11)

### 9.1 Giơ tay & hội thoại (`docs/03` Mục 16)
- **Thẻ máy** đang giơ tay: huy hiệu "✋ N" (N = thứ tự hàng chờ, nhấp nháy nhẹ) + ghi chú; máy có tin chưa đọc: chấm số đỏ trên nút **Tin nhắn**.
- **Bảng "Cần hỗ trợ (n)"** trên trang Giám sát phòng máy: danh sách theo thứ tự giơ tay, thời gian đã chờ (cập nhật mỗi giây), lý do; nút **Điều khiển** (mở cửa sổ Điều khiển máy đó), **Nhắn**, **Hạ tay**; nút **Hạ hết**.
- **Ngăn "Tin nhắn"** (mở từ thanh trên hoặc menu thẻ máy "Hội thoại"): chọn *Cả phòng* (mọi tin, gom tin TEACHER cùng `messageId` thành 1 dòng "gửi N máy · M đã hiểu") hoặc *1 máy* (khung chat 2 chiều, ô trả lời → `POST /computers/{id}/messages`). Mở hội thoại 1 máy → tự đánh dấu đã đọc (16.2). Tin STUDENT / giơ tay mới → âm báo ngắn + chuông thông báo trên thanh trên.
- **v1.22 – màn hình máy giảng viên** (`docs/03` Mục 7.9): app đăng nhập TEACHER gửi ảnh màn hình chính mỗi 5 s (IPC `labmaster:capture-staff-screen`, `store/staffScreen.ts`), thanh trên hiện "QTV xem được màn hình"; quản trị viên bấm **Màn hình** ở Quản trị → Tài khoản (`StaffScreenModal`, tải lại 3 s).
- **v1.22 – tách theo người nhận:** giảng viên chỉ thấy hội thoại người dùng ↔ giảng viên; quản trị viên có ngăn **Tin nhắn**, nút tin nhắn trên thẻ máy và mục "Hội thoại" riêng, chỉ thấy hội thoại người dùng ↔ quản trị viên (Server lọc theo `audience`) và được trả lời; quản trị viên không có hàng chờ giơ tay.
- **Báo cáo buổi:** thẻ "Hội thoại" (số tin 2 chiều, số lần giơ tay, thời gian chờ TB) + tab **Hội thoại** liệt kê tin của buổi; xuất Excel thêm sheet "Hội thoại".

### 9.2 Chọn nguồn trình chiếu (bổ sung Mục 1)
- IPC mới `listCaptureSources(): Promise<{id, name, kind:'screen'|'window', thumbnail: string /*data URL ~320×180*/, displayId?: string}[]>` (main: `desktopCapturer.getSources({types:['screen','window'], thumbnailSize:{width:320,height:180}})`, bỏ cửa sổ của chính Admin App).
- Bấm **Trình chiếu** → hộp chọn: tab **Toàn màn hình** (mỗi màn hình 1 ô) và tab **Cửa sổ** (lưới ảnh thu nhỏ + tên, nút Làm mới). Nhớ lựa chọn gần nhất (localStorage, theo `name`).
- Cửa sổ: khung hình co **giữ tỉ lệ** vào 1920×1080 (hoặc 1280×720 khi tốc độ thấp – Mục 1) với viền đen; không phóng to quá kích thước thật. Cửa sổ bị đóng (track `ended`) → tự dừng trình chiếu + thông báo "Cửa sổ trình chiếu đã đóng".
- Giao thức UDP / REST không đổi.

### 9.3 Bút vẽ chú thích (chỉ khi trình chiếu **Toàn màn hình**)
- Nút **Bút vẽ** trên thanh điều khiển trình chiếu → main mở **lớp vẽ**: `BrowserWindow` trong suốt, không khung, phủ đúng màn hình đang trình chiếu (`screen.getAllDisplays()` khớp `displayId`), `alwaysOnTop('screen-saver')`, `skipTaskbar`; tắt bút → `setIgnoreMouseEvents(true)` (chuột xuyên qua). Nét vẽ nằm trên màn hình thật nên **tự có trong hình trình chiếu**.
- **Thanh công cụ** là cửa sổ nhỏ riêng, kéo được, `setContentProtection(true)` (**không xuất hiện** trong hình gửi sinh viên): Bút (đỏ / xanh / vàng; 2 cỡ), Bút dạ quang (nửa trong suốt), Mũi tên, Khung chữ nhật, Hoàn tác, Xóa hết, **Chuột** (tạm cho chuột xuyên qua để thao tác bài giảng, giữ nét), Đóng. Phím tắt khi lớp vẽ có focus: Ctrl+Z, Esc = chế độ Chuột, Delete = Xóa hết.
- Dừng trình chiếu → đóng lớp vẽ + thanh công cụ. Trình chiếu **cửa sổ** → nút Bút vẽ mờ, gợi ý "Bút vẽ dùng khi trình chiếu toàn màn hình".
- Logic nét vẽ (lưu nét, hoàn tác, vẽ lại khi đổi kích thước / DPI) tách thành module thuần có test.

---

## 10. GIÁM SÁT CHUYÊN SÂU & ĐIỀU KHIỂN NÂNG CAO (v1.12, `docs/03` Mục 17)

- **Thẻ máy**: dòng "▶ <tên ứng dụng thân thiện> · <tiêu đề rút gọn>" (VD `Code.exe` → "VS Code"; bảng tên thân thiện cho ứng dụng phổ biến, còn lại bỏ `.exe`) và huy hiệu **"Rảnh N phút"** khi `idleSeconds ≥ 300` (xám), huy hiệu **USB** (vàng / đỏ theo mức) 10 phút sau khi cắm thiết bị không phải HID. Ô tìm kiếm của lưới khớp cả tên ứng dụng / tiêu đề; bộ lọc thêm **"Đang rảnh"**.
- **Thông báo USB**: `type: "USB"` mức WARN/CRIT → thông báo nổi + chuông ("LAB01-PC12 vừa cắm ổ USB: SanDisk Cruzer Blade"); trang Cảnh báo có tab **Thiết bị USB** (17.3).
- **Trang chi tiết máy → tab "Dòng thời gian"**: chọn *Hôm nay* / *1 buổi học* (danh sách buổi của phòng); trên cùng là thanh ngang màu theo ứng dụng (đoạn rảnh tô xám, offline để trống) có chú thích + tóm tắt (thời gian online, rảnh, top ứng dụng, số lần USB, vi phạm); dưới là danh sách sự kiện có biểu tượng theo loại, màu theo mức. Logic dựng thanh / gộp đoạn tách module thuần có test.
- **Cửa sổ Điều khiển**: máy có ≥ 2 màn hình → danh sách chọn màn hình (theo `REMOTE_INFO`); nút **"Dán clipboard của tôi"** (đọc clipboard máy giảng viên qua IPC `clipboardReadText` → `/clipboard`; người dùng sau đó bấm Ctrl+V trong khung để dán) và **"Lấy clipboard máy này"** (`/clipboard-get` → nhận `CLIPBOARD` → ghi vào clipboard máy giảng viên qua IPC `clipboardWriteText` + thông báo "Đã chép N ký tự"). Máy đang thi → 2 nút mờ.
- Vi phạm `USB_DEVICE` có nhãn "Cắm thiết bị USB" ở trang Bài kiểm tra.

---

## 11. HỒ SƠ CHUYÊN CẦN, BIỂU ĐỒ, THỜI GIAN DÙNG ỨNG DỤNG & NGOẠI LỆ (v1.13, `docs/03` Mục 18)

- **Trang Lớp học → chi tiết lớp** thêm 2 tab:
  - **Chuyên cần**: bảng người × buổi (ô màu: có mặt xanh, trễ vàng, vắng đỏ, có phép tím, ô sửa tay có chấm); cột tổng (có mặt / trễ / vắng / có phép / tỉ lệ) + huy hiệu **Cần chú ý**; lọc "Chỉ người cần chú ý", tìm theo mã / tên; bấm ô → menu đổi trạng thái (Tự động / Có mặt / Trễ / Vắng / Vắng có phép + ghi chú) → 18.2; bấm tên → **hồ sơ** (ngăn bên phải: thẻ số liệu, lịch sử từng buổi, điểm các bài kiểm tra, bài tập đã nộp / trễ). Nút **Xuất Excel** (sheet "Chuyên cần" ma trận + sheet "Tổng hợp").
  - **Thống kê**: biểu đồ cột tỉ lệ chuyên cần theo buổi (đường ngưỡng 80 %), cột điểm TB từng bài kiểm tra, cột chồng sự kiện theo buổi (vi phạm, ứng dụng bị chặn, giơ tay, tin nhắn), thẻ tổng (số buổi, tỉ lệ TB, số người cần chú ý). Vẽ bằng SVG / CSS (không thêm thư viện); hàm dựng số liệu biểu đồ tách module thuần có test.
- **Báo cáo buổi → tab "Ứng dụng"** (18.5): thanh ngang top ứng dụng của cả phòng (thời gian, số máy, nhãn "Bị chặn" theo chính sách), bảng từng máy (top ứng dụng); xuất Excel thêm sheet "Ứng dụng". Thẻ tổng quan báo cáo thêm "Ứng dụng dùng nhiều".
- **Hộp Kiểm soát ứng dụng**: chế độ **Tắt / Chặn danh sách / Chỉ cho phép danh sách** (đã có) + **mẫu soạn sẵn** để thêm nhanh vào danh sách (Lập trình: Code.exe, devenv.exe, idea64.exe, pycharm64.exe, eclipse.exe, codeblocks.exe, devcpp.exe, netbeans64.exe, sublime_text.exe, notepad++.exe, WindowsTerminal.exe, cmd.exe, powershell.exe; Trình duyệt: chrome.exe, msedge.exe, firefox.exe; Văn phòng: WINWORD.EXE, EXCEL.EXE, POWERPNT.EXE, AcroRd32.exe; Mạng xã hội / game – gợi ý cho chế độ chặn: Zalo.exe, Discord.exe, Telegram.exe, Messenger.exe, steam.exe, EpicGamesLauncher.exe, RiotClientServices.exe, LeagueClient.exe) + mục **Ngoại lệ theo máy**: chọn máy → "Miễn hoàn toàn" hoặc "Cho phép thêm" (danh sách riêng) + ghi chú → 18.6. Thẻ máy có ngoại lệ hiện huy hiệu nhỏ "Ngoại lệ".

---

## 12. PHÂN TÁCH GIAO DIỆN QUẢN TRỊ VIÊN / GIẢNG VIÊN (vai trò nghiệp vụ)

**Quy tắc:** ADMIN quản trị **toàn hệ thống** (tài khoản, phòng, máy trạm, cảnh báo, lịch vận hành, nhật ký, hỗ trợ kỹ thuật); TEACHER **điều hành giảng dạy** trong các phòng được phân công. Server trả **403 FORBIDDEN** ("Quản trị viên chỉ giám sát – thao tác giảng dạy do giảng viên thực hiện") khi ADMIN gọi thao tác giảng dạy: tạo / bắt đầu / kết thúc ca thi; tạo / phát / gia hạn / thu / kết thúc / xóa bài tập; sửa lớp + danh sách lớp, mã phòng, duyệt người vào; sửa chuyên cần; trả lời tin nhắn, đánh dấu đã đọc, hạ tay; **bắt đầu** trình chiếu (dừng vẫn được); bắt đầu / kết thúc buổi, sửa điểm danh; lưu chính sách ứng dụng + ngoại lệ; lịch `START_EXAM` / `END_EXAM` / `START_SESSION` / `END_SESSION` / `FOCUS_ON` / `FOCUS_OFF`. Admin App **không đưa ra** các thao tác đó cho ADMIN (Server cũ vẫn cho phép thì cũng không sao – giao diện chỉ không hiện nút).

**ADMIN vẫn được:** mọi GET (xem), `POST /computers/commands` (khóa / mở khóa, bật / tắt / khởi động lại, Wake-on-LAN, `SEND_MESSAGE` thông báo một chiều), điều khiển từ xa, tiến trình, sơ đồ phòng, các trang quản trị, ngưỡng cảnh báo, lịch `WAKE_ON_LAN` / `SHUTDOWN` / `LOCK_SCREEN` / `UNLOCK_SCREEN`.

### 12.1 Điều hướng (`components/layout/nav.tsx`)
- `ADMIN_NAV`: **Toàn hệ thống** (Tổng quan hệ thống, Quản trị hệ thống, Cảnh báo & Bảo mật, Nhật ký hoạt động) → **Đào tạo** (**Giám sát đào tạo** `/training`) → **Hạ tầng & Vận hành** (Giám sát máy trạm, Hẹn giờ vận hành, Lịch sử lệnh) → **Hệ thống** (Cài đặt). Giảng viên giữ menu `NAV` cũ (không có `/training`).
- ADMIN mở `/exams`, `/workspaces`, `/sessions`, `/classes` → chuyển hướng `/training?tab=exams|workspaces|sessions|classes` (`App.tsx`).
- Trang chi tiết `/exams/:id`, `/workspaces/:id`, `/sessions/:id`, `/classes/:id` với ADMIN: breadcrumb "Đào tạo › Giám sát đào tạo › Chi tiết …" (`currentNav` + `crumbHref` → đúng tab), mục "Giám sát đào tạo" ở thanh bên được tô sáng, liên kết "← Danh sách …" về đúng tab (`lib/training.ts` – `listPathFor`).

### 12.2 Trang Giám sát đào tạo (`pages/Training.tsx`, chỉ ADMIN, chỉ xem)
- 4 tab (`?tab=`): **Phiên làm việc** (gộp `GET /rooms/{id}/sessions?limit=50` của mọi phòng, mới nhất trước – tên, phòng, lớp, người bắt đầu, bắt đầu, kết thúc + thời lượng, có mặt), **Bài kiểm tra** (`GET /exams?roomId=` từng phòng – mã, tiêu đề, phòng, trạng thái, người tạo nếu Server trả `createdBy`, nếu không thì giảng viên được phân công phòng, bắt đầu, số bài nộp), **Bài tập** (`GET /workspaces` không `roomId` = mọi phòng được phép – tên, phòng, trạng thái, người tạo, phát lúc, đã nộp / tổng), **Lớp học** (`GET /classes`, ADMIN nhận mọi lớp – tên, giảng viên phụ trách `ownerUsername`, số người, đã kích hoạt, ngày tạo). Bấm dòng → trang chi tiết tương ứng (chế độ giám sát). Tên tab / cột theo bộ từ (`useTerms`).
- Bộ lọc **Phòng máy** (tất cả / 1 phòng; lớp học không gắn phòng nên bỏ qua bộ lọc phòng) và **Giảng viên** (tất cả / 1 người – dựng từ dữ liệu + `teacherUsernames` của phòng). 4 ô tổng hợp (theo bộ lọc, bấm để mở tab): phiên 7 ngày qua, bài kiểm tra đang diễn ra (`ACTIVE`/`ENDING`), bài tập đang chạy (`RUNNING`/`COLLECTING`), số lớp.
- Phòng lỗi khi gọi riêng lẻ bị bỏ qua; chỉ báo lỗi (ErrorState + Thử lại) khi mọi phòng đều lỗi. Tải lại khi STOMP kết nối lại / bấm Làm mới. Hàm thuần gộp / sắp xếp / lọc ở `lib/training.ts` (có test).

### 12.3 Chế độ giám sát ở trang chi tiết (`components/Oversight.tsx` – `useOversight`, `OversightCallout`)
Đầu trang hiện Callout "Chế độ giám sát – chỉ xem. Thao tác giảng dạy do giảng viên phụ trách thực hiện." và ẩn mọi nút ghi; **xuất / tải file vẫn giữ**:
- **Chi tiết ca thi**: ẩn Bắt đầu / Kết thúc; giữ Xuất CSV, Xuất Excel chi tiết, các tab điểm / vi phạm / chưa nộp / phân tích / câu hỏi.
- **Chi tiết bài tập**: ẩn Phát đề, Gia hạn, Thu bài (cả nút trong cảnh báo quá hạn), Thu lại máy còn thiếu / Thu lại từng máy, Kết thúc, Xóa; giữ Tải file đề, Tải tất cả bài nộp, Tải từng bài.
- **Báo cáo buổi**: ẩn ô chọn sửa điểm danh từng dòng (và không chạy bước chuyển sửa tay cũ từ `localStorage` lên Server); giữ Xuất Excel / PDF, các tab sự kiện, hội thoại (chỉ đọc), ứng dụng. Đổi phòng đang chọn không rời báo cáo.
- **Chi tiết lớp**: ẩn Đổi tên, Xóa lớp, Đổi mã kích hoạt, Nhập danh sách, Thêm người, cột Thao tác (Đặt lại PIN / Xóa); tab Chuyên cần (`ClassAttendanceTab readOnly`) không mở menu sửa ô (vẫn xem hồ sơ, xuất Excel); giữ Hướng dẫn kích hoạt (in / sao chép), tab Thống kê.

### 12.4 Trang Giám sát máy trạm (`Dashboard`) với ADMIN
- Giữ: Điều khiển, Tiến trình, Khóa / Mở khóa, Bật cả phòng / Khởi động lại / Tắt cả phòng, Gửi tin nhắn (thông báo một chiều `SEND_MESSAGE`), **Nhật ký chặn** (chỉ đọc), thanh chọn nhiều máy (khóa, mở khóa, gửi tin nhắn, bật / khởi động lại / tắt).
- Bỏ: **Kiểm soát ứng dụng** (`FocusModeButton`), **Trình chiếu** (header, thanh chọn nhiều máy, mục "Trình chiếu màn hình máy này" trên thẻ / sơ đồ và nút trong cửa sổ Điều khiển), nút **Tin nhắn / Hội thoại** trên thẻ máy và trong menu, banner buổi học, bảng giơ tay.
- `AppShell`: ADMIN không nạp hội thoại / giơ tay (`useConversationFeed(null)`) → không chuông, không thông báo "Trả lời", không gọi `messages/read`; không gắn `MessagesDrawer`; header không có nút Tin nhắn.

### 12.5 Hẹn giờ (`pages/Schedules.tsx`, `lib/schedule.ts`)
- Form của ADMIN chỉ có **Bật máy (WOL) / Tắt máy / Khóa màn hình / Mở khóa màn hình** (`actionsFor(true)`); form giảng viên không đổi (mọi hành động trừ Tắt máy).
- Lịch giảng dạy do giảng viên tạo (`isTeachingScheduleAction`) hiện với ADMIN ở dạng **chỉ xem**: công tắc bị khóa, ẩn Chạy ngay / Sửa, huy hiệu "Chỉ xem"; **Xóa vẫn được**.

### 12.6 Tổng quan hệ thống (`AdminOverview`)
"Thông báo toàn hệ thống" dùng `POST /computers/commands` `SEND_MESSAGE` (được phép), không dùng `POST /computers/{id}/messages`. Thao tác nhanh thêm lối tắt **Giám sát đào tạo**.

- Kiểm thử: `components/layout/nav.test.ts` (ADMIN_NAV có `/training` ở nhóm "Đào tạo" sau "Toàn hệ thống", breadcrumb trang chi tiết), `lib/training.test.ts` (gộp / sắp xếp / lọc / đếm), `lib/schedule.test.ts` (hành động hẹn giờ theo vai trò).

---

## 13. CHỐNG GIAN LẬN: ĐIỂM RỦI RO + BẰNG CHỨNG + XEM XÉT (v1.15, `docs/03` Mục 19)

Thành phần: `components/IntegrityPanel.tsx` (tab, ngăn chi tiết, form kết luận, hook `useExamIntegrity`), `components/EvidenceViewer.tsx` (tải ảnh, ảnh thu nhỏ, trình xem ảnh), hàm thuần `lib/integrity.ts` (có test `lib/integrity.test.ts`).

- **ExamDetail → tab "Giám sát gian lận"** (hiện khi ca `ACTIVE` / `ENDING` / `FINISHED`; ẩn khi `DRAFT`). Server cũ trả **404** ở `GET /exams/{id}/integrity` → ẩn tab, không báo lỗi, không đăng ký topic mới.
  - 5 ô thống kê (bấm để lọc): **Rủi ro cao**, **Rủi ro trung bình**, **Rủi ro thấp**, **Chưa xem xét** (`pendingReviews`, kèm số ảnh bằng chứng), **Đã kết luận gian lận**.
  - Bộ lọc: mức (Tất cả / Cao / Trung bình / Thấp / Không có dấu hiệu), công tắc **"Chỉ chưa xem xét"**, ô tìm máy / mã / tên (bỏ dấu).
  - Bảng (sắp điểm rủi ro giảm dần rồi tên máy): Máy, Người làm (tên + mã; chưa nộp → "Chưa nộp bài"), Điểm rủi ro (số + thanh + huy hiệu mức – **HIGH đỏ, MEDIUM cam, LOW vàng, NONE xám**), chip từng loại vi phạm × số lần + "N chưa xem xét", số ảnh, Kết luận, nút **"Xem"** (bấm cả dòng cũng mở ngăn).
  - Cập nhật trực tiếp: `/topic/exams/{id}/alerts`, `/evidence`, `/integrity` → gom tải lại 19.1 tối đa 1 lần / 1,5 s; ngăn chi tiết đang mở của máy đó tải lại 19.2 (gom 1,5 s). Tải lại khi STOMP kết nối lại.
  - Nút **"Chụp màn hình tất cả máy"** (19.6 body `{}`) – chỉ giảng viên, chỉ khi ca `ACTIVE` / `ENDING`. Thông báo: "Đã gửi yêu cầu chụp màn hình tới N máy" + số máy ngoại tuyến / vừa được chụp (chờ 10 giây); 409 → "Chỉ chụp được khi bài thi đang diễn ra."
- **Ngăn chi tiết 1 người** (bên phải, Esc / bấm nền để đóng):
  - Đầu ngăn: điểm rủi ro lớn + huy hiệu mức; bảng phân tích (loại × số lần × điểm, tổng tối đa 100) + ghi chú cách tính (trọng số lấy từ `weights`; lần 1 đủ trọng số, lần 2 +50 %, từ lần 3 gấp đôi; chỉ tính vi phạm chưa bỏ qua; INFO không tính).
  - **Dòng thời gian** dọc theo `offsetSeconds` ("Phút 12:30", phút có thể ≥ 60) + giờ thực, biểu tượng theo loại; vi phạm `INFO` màu xám + huy hiệu **"Không tính điểm"**; `DISMISSED` gạch ngang + mờ; huy hiệu trạng thái (Chưa xem xét / Đã xác nhận / Đã bỏ qua (báo nhầm)).
  - Ảnh bằng chứng thu nhỏ: tải bằng http có token (`responseType: 'blob'`) → object URL, **chỉ tải khi cuộn tới** (IntersectionObserver), dùng chung bộ nhớ với trình xem ảnh, **thu hồi mọi URL khi đóng ngăn / đổi người**.
  - Nút xem xét (giảng viên, chỉ vi phạm WARN): **"Xác nhận vi phạm"**, **"Bỏ qua (báo nhầm)"**, **"Đặt lại"** (ẩn nút trùng trạng thái hiện tại) → 19.4, cập nhật dòng bảng + ngăn.
  - Mục **"Ảnh chụp theo yêu cầu"** (`manualEvidence`, giờ chụp + người yêu cầu); nút **"Chụp màn hình ngay"** cho máy này ở đầu ngăn (ca `ACTIVE` / `ENDING`, giảng viên) → 19.6 `{computerIds:[id]}`; ảnh tự hiện khi về (topic evidence).
  - **Form kết luận**: Không vi phạm / Cảnh cáo / Gian lận; ô **"Hủy điểm bài làm (tính 0 điểm)"** chỉ khi chọn Gian lận; ghi chú ≤ 500 ký tự (bộ đếm); **"Lưu kết luận"** / **"Xóa kết luận"** → 19.5; phản hồi cập nhật cả dòng bảng lẫn ngăn. Form không bị ghi đè khi đang sửa dở.
- **Trình xem ảnh** (lightbox, z cao nhất): phóng to / thu nhỏ (nút, phím `+` / `-`, bấm ảnh), ảnh trước / sau trong cùng người (nút, ←/→, theo thời gian chụp), thông tin: thời điểm + phút thứ, loại (hoặc "Chụp theo yêu cầu"), tiến trình + tiêu đề cửa sổ đang mở, số màn hình (> 1 tô cam), dung lượng; ghi chú **"Vùng bài thi bị che đen để bảo vệ đề."**. **Esc chỉ đóng trình xem ảnh**: bắt ở pha capture + `preventDefault`, ngăn chi tiết bỏ qua phím có `defaultPrevented`.
- **Bảng điểm + Excel**: khi Server mới (có `riskScore` hoặc có dữ liệu 19.1) thêm cột **Điểm rủi ro, Mức, Kết luận, Điểm sau xử lý** (ưu tiên số liệu 19.1 trực tiếp; CHEATING + hủy điểm → 0, tô đỏ khi khác điểm bài). "Xuất Excel chi tiết" thêm 4 cột ở sheet "Bảng điểm" và sheet **"Gian lận"** (mỗi vi phạm 1 dòng, cả INFO: STT, Máy, Người làm, Thời điểm, Phút thứ, Loại vi phạm, Mức (Tính điểm / Không tính điểm), Chi tiết, Trạng thái xem xét, Có ảnh) – tải 19.2 từng máy, tối đa 4 yêu cầu song song. Server cũ → file như cũ.
- **Thẻ máy (Giám sát)**: máy đang `IN_EXAM` có `riskLevel` MEDIUM / HIGH trong alert mới nhất (của đúng ca đang theo dõi) → huy hiệu nhỏ **"Rủi ro TB"** (cam) / **"Rủi ro cao"** (đỏ) (`alertStore.risk`, xóa khi đăng xuất).
- **Còi / popup**: alert `severity: "INFO"` không hú còi, không popup, không nhấp nháy thẻ, không tăng chuông (vẫn cập nhật mức rủi ro và vẫn có trong tab Vi phạm).
- **ADMIN** (chế độ giám sát): xem được hết (kể cả ảnh, kết luận, ghi chú), **ẩn** nút xem xét, form kết luận (chỉ hiện kết luận đã lưu) và mọi nút chụp màn hình.

---

## 14. BÀI TẬP LẬP TRÌNH JAVA: CHẤM TỰ ĐỘNG + PHÂN TÍCH ĐỘ GIỐNG (v1.16, `docs/03` Mục 20)

> **v1.22: BỎ tab "Độ giống"** theo yêu cầu người dùng – xóa `SimilarityPanel.tsx`, `lib/similarity.ts`; trang chi tiết bài tập chỉ còn 2 tab "Từng máy" + "Chấm điểm". API Mục 20.8–20.11 của Server giữ nguyên nhưng Admin App không gọi (phân tích chỉ chạy khi được gọi, nên không tốn tài nguyên). Phần mô tả bên dưới về "Độ giống" chỉ còn tham khảo.

Thành phần: `components/GradingPanel.tsx` (hook `useWorkspaceGrading`, tab "Chấm điểm", ngăn chi tiết 1 bài, form sửa điểm tay, trình sửa cấu hình `GradingConfigEditor` dùng chung, hộp "Cấu hình chấm" + "Chạy lời giải mẫu"), `components/SimilarityPanel.tsx` (tab "Độ giống", màn so sánh 2 cột), hàm thuần `lib/grading.ts` + `lib/similarity.ts` (có test).

**Nguyên tắc về code giống nhau (bắt buộc):** code giống nhau có thể hoàn toàn hợp lệ. Giao diện không bao giờ dùng từ mang tính kết luận ("chép bài" chỉ xuất hiện trong nút đánh giá của chính giảng viên), luôn hiện nguyên văn câu: *"Giống nhau không có nghĩa là chép bài – bài đơn giản thường có lời giải giống nhau. Hãy xem đoạn giống rồi tự quyết định."*, giải thích mỗi cặp bằng `reasons` của Server, hiện mức giống chung của lớp, và mức LOW được ghi rõ là **"Giống ở mức thường gặp"**. Hệ thống không tự trừ điểm.

- **Tạo bài tập:** mục tùy chọn **"Chấm tự động (Java)"** (công tắc). Bật → hiện trình sửa cấu hình (giống hộp "Cấu hình chấm", không có "Chạy lời giải mẫu"); lỗi cấu hình hiện chung danh sách lỗi của form ("Chấm tự động – …"). Sau khi tạo (15.1) gọi `PUT /workspaces/{id}/grading` `{config, regrade:false}`; lỗi → cảnh báo "Chưa lưu được cấu hình chấm tự động" (bài tập vẫn được tạo). Danh sách bài tập hiện huy hiệu **"Chấm tự động"** khi `gradingEnabled`.
- **WorkspaceDetail** gọi `GET /workspaces/{id}/grading` khi mở trang: **404 (Server cũ) → ẩn 2 tab**, giữ giao diện như v1.10. Server mới → khung bảng thành 3 tab: **"Từng máy"** (bảng cũ + cột **"Điểm"**: điểm cuối `x/thang`, bút nếu sửa tay, huy hiệu "Đang chờ chấm"/"Đang chấm" khi đang chấm, bấm → tab Chấm điểm), **"Chấm điểm"**, **"Độ giống"**.
- **Tab "Chấm điểm"** (20.1 + 20.4):
  - `javaAvailable=false` → cảnh báo vàng "Máy chủ không có Java (JDK) – chưa chấm tự động được".
  - Dòng tóm tắt cấu hình (thang điểm, số test, kiểu so sánh, ms/test, lớp main) + phiên bản Java; nút **"Chấm lại tất cả"** (hộp xác nhận "Chấm lại tất cả?", 20.6 body `{}`) và **"Cấu hình chấm"**.
  - 5 ô thống kê: **Đã chấm** (x/số bài nộp), **Đang chờ**, **Lỗi biên dịch**, **Điểm trung bình**, **Đạt điểm tối đa**.
  - Bảng: Máy, Người làm, Trạng thái (Đang chờ chấm / Đang chấm / Đã chấm / Lỗi biên dịch / Không có mã nguồn / Lỗi hệ thống; chưa chấm → "Chưa chấm"), Test đạt `x/y`, Điểm máy chấm, Điểm cuối (bút + tooltip ghi chú khi sửa tay), Chấm lúc, nút **"Xem"** (bấm cả dòng cũng mở ngăn). Điểm hiển thị dấu phẩy thập phân, tối đa 2 số lẻ (vd. `7,35/10`).
  - Cập nhật trực tiếp: `/topic/workspaces/{id}/grading` (chỉ đăng ký khi Server hỗ trợ) → áp ngay trạng thái/điểm lên dòng, gom tải lại 20.4 tối đa 1 lần / 1 s; số bài nộp (topic progress) đổi → tải lại 20.4; STOMP kết nối lại → tải lại 20.1 + 20.4. Sự kiện `type:"SIMILARITY_DONE"` → tab Độ giống tải lại.
- **Ngăn chi tiết 1 bài** (20.5, bên phải, Esc / bấm nền để đóng – bỏ qua phím có `defaultPrevented`): trạng thái, test đạt, điểm máy chấm, điểm cuối, lớp main, giờ chấm; khối code **lỗi biên dịch** (hoặc thông báo lỗi hệ thống); "Không có mã nguồn" → cảnh báo; **từng test** (tên, nhãn "ẩn", trạng thái màu: Đạt / Sai kết quả / Quá thời gian / Lỗi khi chạy / Đầu ra quá lớn, thời gian, điểm đạt/điểm test) – bấm mở xem **Dữ liệu vào**, **Mong đợi** | **Thực tế** cạnh nhau có số dòng, **dòng khác nhau tô đỏ nhạt** (so theo vị trí dòng, theo kiểu so sánh của cấu hình – `lineDiff`), **stderr**. Nút **"Chấm lại bài này"** (20.6 `{computerIds:[id]}`). Form **"Sửa điểm tay"**: điểm (0 – thang điểm, nhận `8,5`), ghi chú ≤ 500 ký tự, **"Lưu điểm"** / **"Bỏ sửa tay"** (20.7). Ngăn tự tải lại khi trạng thái bài này đổi.
- **Hộp "Cấu hình chấm"** (20.2): Điểm tối đa (1–100), Thời gian mỗi test (500–10 000 ms), Lớp main (trống = tự tìm), Cách so sánh đầu ra (**Theo dòng** / **Theo từ** / **Chính xác tuyệt đối**, có giải thích), danh sách test (1–50: **"Thêm test"**, lên / xuống / xóa, tên ≤ 60, điểm 1–100, công tắc "Ẩn", textarea mono dữ liệu vào / kết quả mong đợi ≤ 64 KB). Kiểm tra phía client giống Server (`draftToConfig`), lỗi 400 của Server hiện nguyên văn trong hộp.
  - **Lời giải mẫu** (20.3): "Dán code" hoặc "Chọn file .java" (`<input type=file multiple accept=.java>`, đọc dạng text; ≤ 20 file, tổng ≤ 200 KB) → **"Chạy lời giải mẫu"** (gửi kèm cấu hình đang sửa) → lỗi biên dịch hiện khối code; thành công → dưới từng test hiện trạng thái, thời gian, đầu ra, stderr và nút **"Dùng làm kết quả mong đợi"**; nút **"Dùng tất cả làm kết quả mong đợi"** (bỏ qua test lỗi khi chạy / quá giờ). Kết quả ghép theo test (đổi thứ tự test vẫn đúng).
  - **"Lưu cấu hình"**: đã có bài nộp → hỏi **"Chấm lại bài đã nộp?"** ("Chỉ lưu" / "Lưu và chấm lại" → `regrade`). Nút **"Tắt chấm tự động"** (`config: null`, có xác nhận).
- **Tab "Độ giống"** (20.8 + 20.9):
  - Câu nguyên tắc (khung nhẹ, in nghiêng) ở đầu tab và trong màn so sánh.
  - Nút **"Phân tích độ giống"** (giảng viên; cần ≥ 2 bài nộp; 409 → hiện thông báo Server) → trạng thái "Đang phân tích..." tới khi nhận `SIMILARITY_DONE` (dự phòng hỏi lại mỗi 4 s khi `status = RUNNING`).
  - Thanh mức nền: **"Mức giống chung của lớp: trung vị 41% · 90% số cặp dưới 63%"**.
  - Danh sách cặp nhóm theo mức: **"Nghi vấn cao – cần xem"**, **"Cần xem"**, **"Giống ở mức thường gặp"** (kèm giải thích mức), trong nhóm sắp theo % cấu trúc giảm dần. Mỗi cặp: 2 người (tên + mã, tên máy), % cấu trúc, % nguyên văn, lý do (gạch đầu dòng từ `reasons`), trạng thái xem xét (Chưa xem xét / Không chép (giống do đề) / Nghi chép) + ghi chú. Công tắc **"Chỉ chưa xem xét"**. Mục **"Không so sánh"** (bài quá ngắn…).
- **Màn so sánh 2 cột** (20.10 + 20.11, toàn màn hình, Esc đóng – bỏ qua phím có `defaultPrevented`): mỗi bên có tên người, ô chọn file (kèm số đoạn giống của file; mặc định file nhiều đoạn giống nhất), số dòng; mỗi đoạn trùng **1 màu riêng** (bảng 8 màu xoay vòng) ở cả hai bên; **bấm đoạn ở một bên → bên kia mở đúng file và cuộn tới đoạn tương ứng**; cột phải: câu nguyên tắc, lý do, danh sách đoạn giống (bấm → cuộn cả 2 bên), đánh giá: ghi chú ≤ 500 ký tự + **"Không chép (giống do đề)"** / **"Nghi chép"** / **"Đặt lại"** → cập nhật thẻ cặp ngay.
- **ADMIN** (chế độ giám sát): xem được tất cả (bảng điểm, chi tiết, cấu hình tóm tắt, độ giống, màn so sánh, đánh giá + ghi chú đã lưu) nhưng **ẩn** "Cấu hình chấm", "Chấm lại tất cả", "Chấm lại bài này", form sửa điểm, "Phân tích độ giống" và các nút đánh giá.

---

## 15. NGÂN HÀNG CÂU HỎI + MA TRẬN ĐỀ + MÃ ĐỀ THEO CHỖ NGỒI (v1.17, `docs/03` Mục 21)

Thành phần: `pages/QuestionBank.tsx` (route `/question-bank`), `components/QuestionEditor.tsx` (hộp "Soạn câu hỏi"), `components/QuestionImportDialog.tsx` (hộp "Nhập câu hỏi"), `components/BankExamBuilder.tsx` (tab "Từ ngân hàng câu hỏi" của hộp Tạo ca thi), `components/ExamVariantsPanel.tsx` (thẻ "Đề thi", tab "Mã đề", hộp xem đề), `components/VariantSeatMap.tsx` (sơ đồ chỗ ngồi tô màu theo mã đề), `store/qbankStore.ts` (Server có hỗ trợ không); hàm thuần `lib/questionBank.ts`, `lib/examMatrix.ts` (có test), `lib/examValidator.ts` mở rộng `sections` / `variants` / `source` + trường câu `bankId` / `topic` / `difficulty`.

**Quyền:** ngân hàng KHÔNG gắn phòng. Giảng viên đọc câu của mình + câu người khác bật "Dùng chung", chỉ sửa / xóa câu của mình. ADMIN xem mọi câu, **ẩn mọi nút ghi** (Soạn, Nhập, Sửa, Nhân bản, Xóa, công tắc Dùng chung, chọn nhiều, tạo đề) – còn "Xuất Excel" và "Làm mới"; đầu trang có Callout chế độ giám sát. **Server cũ** (404/405 ở `GET /question-bank/topics`) → ẩn mục điều hướng, trang hiện "Máy chủ chưa hỗ trợ ngân hàng câu hỏi", hộp Tạo ca thi chỉ còn luồng file JSON (không có thanh tab).

### 15.1 Trang "Ngân hàng câu hỏi"
- Điều hướng: giảng viên nhóm **Điều hành** ngay sau "Bài kiểm tra"; ADMIN nhóm **Đào tạo** sau "Giám sát đào tạo" (`nav.tsx`, `navFor(admin, qbankSupported)`).
- Đầu trang: **Làm mới**, **Xuất Excel** (mọi câu đang lọc, tải 21.1 từng trang 200 câu → cùng mẫu nhập), **Nhập câu hỏi**, **Soạn câu hỏi**.
- Cột trái "Chủ đề" (21.2): **Tất cả chủ đề** + mỗi chủ đề (tổng số câu, Dễ / TB / Khó, "của tôi N" khi có câu dùng chung). Phạm vi (giảng viên): **Của tôi / Dùng chung / Tất cả**.
- Bộ lọc: độ khó (Mọi độ khó / Dễ / Trung bình / Khó), loại câu, ô tìm "Tìm trong nội dung câu hỏi..." (gộp 300 ms), công tắc **"Chỉ câu lệch độ khó"**. Phân trang 50 câu ("Trang trước" / "Trang sau").
- Bảng: ô chọn (chỉ câu của mình), Nội dung (#id, rút gọn 2 dòng, biểu tượng ảnh; dòng phụ "chủ đề · loại câu" và "· của gv.nam" với câu người khác – gộp để bảng vừa màn 1440 px, không cuộn ngang), Độ khó (huy hiệu **Dễ xanh / Trung bình vàng / Khó đỏ**), **Độ khó thực tế** ("32% đúng · 45 lượt", huy hiệu độ khó thực tế khi ≥ 10 lượt, cảnh báo cam **"Gắn Dễ nhưng thực tế Khó"** khi lệch, "Đã dùng trong N ca"), Điểm, Dùng chung (công tắc với câu của mình → 21.6 `SHARE`/`UNSHARE` 1 câu; câu người khác: huy hiệu "Dùng chung"), thao tác: câu của mình **Sửa / Nhân bản / Xóa** (Nhân bản = mở hộp soạn điền sẵn, lưu thành câu mới); câu dùng chung của người khác **"Nhân bản về kho của tôi"** (21.3 ngay, `shared:false`).
- Chọn nhiều → thanh "Đã chọn N câu": **Dùng chung / Bỏ dùng chung / Đổi chủ đề / Đổi độ khó / Xóa / Bỏ chọn** (21.6; báo "Bỏ qua N câu không phải của bạn" theo `skipped`). Xóa có hộp xác nhận ("Ca thi đã tạo vẫn giữ bản sao câu hỏi").
- Ngưỡng độ khó thực tế giống Server: `attempts < 10` → chưa đủ dữ liệu; tỉ lệ đúng ≥ 0,7 Dễ, ≥ 0,4 Trung bình, còn lại Khó (`actualDifficultyOf`).

### 15.2 Hộp "Soạn câu hỏi" (`QuestionEditor`)
- Loại câu (Chọn 1 / Chọn nhiều / Đúng/Sai / Trả lời ngắn), nội dung, phương án 2–6 (ô tròn / ô vuông đánh dấu đúng, **Đưa lên / Đưa xuống / Xóa phương án**, "Thêm phương án"; chữ cái A–F tự đánh lại khi sắp xếp), Đúng/Sai: chọn "Đúng" / "Sai", Trả lời ngắn: tối đa 10 cách viết ("Thêm cách viết"), Chủ đề (ô gợi ý theo chủ đề có sẵn), Điểm (0,25–100, nhận dấu phẩy), Độ khó, công tắc Dùng chung, Ảnh minh họa PNG/JPEG ≤ 512 KB ("Chọn ảnh" / "Đổi ảnh" / "Bỏ ảnh").
- Bên phải: **Xem trước (như sinh viên thấy)** – không tô đáp án; dòng "Đáp án: …" tách riêng (chỉ giảng viên thấy).
- Kiểm tra bằng validator chung (`draftToContent` → `checkQuestionBody`), lỗi hiện sau lần bấm lưu đầu tiên. Nút **Lưu** / **Lưu và soạn câu tiếp** (giữ chủ đề, độ khó, loại, điểm, Dùng chung). 409 `DUPLICATE` → hiện nguyên văn thông báo Server ở chân hộp.

### 15.3 Hộp "Nhập câu hỏi" (`QuestionImportDialog`)
- Nhận **.xlsx theo mẫu** (sheet đầu, dòng 1 là tiêu đề – cột tìm theo tên, không phân biệt hoa thường / dấu: Chủ đề, Độ khó, Loại, Câu hỏi, A–F, Đáp án, Điểm) hoặc **.json** đề v1.9 (giữ `topic` / `difficulty` nếu câu có). Nút **"Tải file mẫu"** (`MauNganHangCauHoi.xlsx`, 4 dòng ví dụ đủ 4 loại câu).
- Excel: Loại / Độ khó nhận nhãn tiếng Việt hoặc mã (Dễ, Trung bình, TB, Khó, EASY…; Chọn 1, Chọn nhiều, Đúng/Sai, Trả lời ngắn / Điền ngắn, SINGLE…); thiếu Loại → tự suy; phương án tự thêm tiền tố "A. "; Chọn nhiều "AC" / "A, C"; Đúng/Sai "Đúng" / "Sai"; Trả lời ngắn nhiều cách viết cách nhau bởi `|` (hoặc `;`).
- Xem trước từng dòng: số dòng, câu hỏi, chủ đề / độ khó (giá trị mặc định in nghiêng), loại, trạng thái **Hợp lệ** / **Lỗi: lý do** / **Trùng dòng N** (cùng cách chuẩn hóa content_hash). Chọn **Chủ đề mặc định**, **Độ khó mặc định**, **Dùng chung** → **"Nhập N câu"** (lô ≤ 500 câu / lần gọi 21.7) → kết quả "Đã nhập N câu hỏi" + danh sách câu trùng trong kho (#id) và câu Server từ chối (theo số dòng file).
- **Xuất Excel** dùng đúng mẫu này (`exportSheet`) → sửa rồi nhập lại được (có test khứ hồi).

### 15.4 Tạo ca thi (`CreateExamModal`)
- 2 tab **"Từ ngân hàng câu hỏi"** (mặc định nếu kho nhìn thấy có câu) / **"Từ file JSON"** (như cũ; đề JSON có `sections` / `variants` / `source` được gửi nguyên). Kho trống → hướng dẫn mở trang Ngân hàng câu hỏi.
- **Ma trận đề**: mỗi dòng Chủ đề ▾, Độ khó ▾ (gồm "Mọi độ khó"), Số câu, Điểm/câu (trống = "Giữ nguyên" điểm từng câu), cột **Kho**: "Kho có N câu" (xanh) / "Kho có N câu – thiếu M" hoặc thông báo của 21.9 (đỏ). Con số lấy từ 21.9 (gộp 400 ms, chỉ gọi khi ma trận hợp lệ phía client, chỉ dùng kết quả khớp đúng ma trận đang hiển thị); trước khi có kết quả dùng ước tính từ 21.2. Kiểm phía client giống Server: 1–20 dòng, số câu 1–100, Σ ≤ 100, điểm 0,25–100, **"Dòng 2 trùng phạm vi với dòng 1"** (cùng chủ đề không phân biệt hoa thường, một dòng "Mọi độ khó" hoặc trùng độ khó). Nút **"Thêm dòng"** và ô chọn **"Thêm nhanh theo chủ đề…"** (1 dòng cho mỗi độ khó kho có câu). Tổng: "Mỗi máy nhận N câu", "Tổng điểm".
- **Cách phát đề**: **"Mỗi máy một đề ngẫu nhiên (cùng ma trận)"** / **"Theo mã đề – K mã, xếp theo chỗ ngồi"** + **Số mã đề** 2–8 (mặc định 4) + ghi chú "Từ 4 mã đề trở lên, cả máy ngồi chéo cũng khác mã đề" + **sơ đồ chỗ ngồi thu nhỏ tô màu theo mã đề dự kiến** (sơ đồ `GET /rooms/{id}/layout`, Server cũ → dựng từ RoomDto/ComputerDto; máy chưa xếp chỗ liệt kê riêng).
- Công thức tô màu (`lib/examMatrix.ts`, giống hệt Server): có chỗ (r, c) 0-based → K = 2: `(r + c) mod 2`; K ≥ 3: `(c + 2r) mod K`; máy chưa xếp chỗ: lần lượt theo `computerId`, mã đang ít máy nhất (hòa → mã nhỏ). Mã đề = `101 + k`. Bảng 8 màu cố định theo mã đề. Test kiểm lưới 20×20, K = 2..8: trên/dưới/trái/phải luôn khác mã; K ≥ 4 cả 8 máy xung quanh khác mã.
- Nút "Tạo ca thi" → 21.8 `{roomId, title, durationMinutes, matrix, mode, variantCount?}`; lỗi 400 hiện nguyên văn trong hộp.

### 15.5 Chi tiết ca thi
- Thẻ **"Đề thi"** (khi đề có `sections` / `variants` / `source`): Nguồn ("Ngân hàng câu hỏi · ma trận N dòng" / "File JSON"), Cách phát đề, Mỗi máy nhận N câu (kho của đề M câu), bảng ma trận (chủ đề, độ khó, số câu, điểm/câu, kho của dòng). Tiêu đề phụ và hộp xác nhận Bắt đầu tính số câu mỗi máy = Σpick.
- Chế độ MÃ ĐỀ: tab **"Mã đề"** (21.10, tải lại khi đổi trạng thái / "Làm mới"): Callout "Phân bổ dự kiến…" khi `planned`, sơ đồ chỗ ngồi tô màu, chú giải số máy mỗi mã, thẻ mỗi mã đề (danh sách máy + nút **"Xem đề"**).
- **Xem đề** (21.11, hộp "Đề thi – Mã đề 102" / "Đề của máy PC05"): có đáp án, đúng thứ tự câu & chữ cái phương án như máy thấy, kèm chủ đề / độ khó. Bảng điểm: chế độ PER_MACHINE mỗi dòng có nút "Xem đề" (aria-label "Xem đề của máy …", theo `computerId`); chế độ MÃ ĐỀ nút mở đề của mã máy đó nhận.
- Bảng điểm, CSV và "Xuất Excel chi tiết" thêm cột **"Mã đề"** (sau Họ tên) khi chế độ MÃ ĐỀ; sheet "Phân tích câu hỏi" thêm cột Chủ đề, Độ khó (gắn nhãn) khi có. Đề cũ: file như trước.
- Tab **Phân tích**: mục **"So sánh giữa các mã đề"** (`byVariant` – bài nộp, TB, thấp, cao; cảnh báo **"Các mã đề có thể chưa tương đương"** khi chênh TB ≥ 1,5 điểm), mục **"Theo chủ đề"** (`byTopic` – tỉ lệ đúng, chủ đề yếu nhất trước); bảng "Độ khó từng câu" hiện độ khó gắn nhãn + chủ đề.
- Danh sách ca thi: huy hiệu "K mã đề" / "Ma trận đề" theo `mode` (4.2).

## 16. VIỆC NHỎ v1.18

- **Người tạo** (`docs/03` 4.2/15.2 `createdByUsername`): "Giám sát đào tạo" hiện đúng người tạo bài kiểm tra / bài tập (Server cũ / tài khoản đã xóa → giảng viên phụ trách phòng, chữ mờ); tiêu đề phụ trang chi tiết bài kiểm tra / bài tập thêm "· Tạo bởi gv.nam".
- **Buổi trống** (`lib/sessionFilter.ts`): buổi **đã kết thúc**, `presentCount = 0` và `participantCount = 0` (Server không có `presentCount` → không coi là trống). Trang Buổi học + tab Buổi học của "Giám sát đào tạo" mặc định **ẩn**; nút "Hiện N buổi trống" / "Ẩn N buổi trống" ở góc thẻ (nhớ trong `localStorage`); khi hiện: dòng mờ + nhãn "Trống". Chỉ còn buổi trống → "Chỉ có N buổi trống" + nút Hiện. Ô "Buổi 7 ngày qua" không tính buổi trống; ô chọn buổi trong Dòng thời gian của máy bỏ buổi trống.
- **Ô chọn phòng có tìm kiếm** (`components/RoomPicker.tsx`, `lib/roomSearch.ts`): thay `<select>` ở thanh bên và bộ lọc phòng của "Giám sát đào tạo". Từ **6 phòng** trở lên hiện ô "Tìm trong N phòng…" (không phân biệt hoa thường / dấu; mọi từ phải khớp tên, dải IP, mô tả hoặc giảng viên phụ trách; tên phòng khớp xếp trước). Mỗi dòng: tên, dải IP, "trực tuyến/tổng"; ↑ ↓ Enter Esc; bấm ra ngoài để đóng; không khớp → "Không có phòng nào khớp …".


## 17. ĐIỀU KHIỂN TỪ XA THÍCH ỨNG MẠNG (v1.18, `docs/03` Mục 17.4, `docs/05` Mục 17, ADR-021)

- Nguồn dữ liệu: sự kiện `QUALITY` trên `/topic/remote/{id}/info` (`lib/remoteQuality.ts` `parseQualityEvent` – trường sai / thiếu → `null`, mode lạ → AUTO, level kẹp 0–4). Server cũ không gửi `QUALITY` → **không hiện gì mới** (cửa sổ như v1.17).
- Thanh trên cửa sổ Điều khiển: sau "N fps" là huy hiệu **"~N ms"** (độ trễ khứ hồi Server ↔ máy trạm; xanh < 120 ms, vàng < 300 ms, đỏ ≥ 300 ms; tooltip: xếp hàng, khung/giây tới nơi, % khung bỏ, KB/s, cửa sổ). Không có `rttMs` (Admin cũ / chưa đo) → ẩn huy hiệu.
- Ô **"Chất lượng"** (biểu tượng Gauge, `aria-label="Chất lượng truyền hình ảnh"`): Tự động / Nét nhất / Cân bằng / Tiết kiệm băng thông → SEND `/app/remote/{id}/quality {"mode"}`. Giá trị hiển thị luôn là `mode` Server báo (Server từ chối → tự quay lại). Tooltip: mức hiện tại ("Tự động · Cân bằng 1280×720") + giải thích chế độ + khác nút "1:1 nét nhất" (nút đó chỉ đổi cách hiển thị). Chỉ hiện khi đã nhận ít nhất 1 `QUALITY`. Server cũ trả `ERROR` cho `/quality` → `classifyStompError` = `quality-unsupported`, không ngắt kết nối.
- **Nhớ lựa chọn** trong máy giáo viên (`localStorage` `labmaster.remote.quality`; AUTO = xóa khóa). Mở phiên: `QUALITY` đầu tiên có `mode` khác lựa chọn đã nhớ → gửi lựa chọn đó **1 lần** (Server cũng nhớ theo máy, nên thường đã khớp).
- **Chip gợi ý** (`role=status`, tooltip là câu đầy đủ): AUTO và mức hiệu lực > 0 → "Tự giảm còn 1280×720" (tooltip "Mạng chậm – đã tự giảm còn 1280×720 để hình mượt hơn"); `agentLevel = null` liên tục ≥ 4 s → "Máy trạm bản cũ" (tooltip "…chỉ giảm số khung hình, chưa tự giảm độ nét"). Vài giây đầu phiên (Agent chưa kịp báo) **không** coi là bản cũ. Chế độ cố định (HIGH/BALANCED/LOW) → không gợi ý.
- Thanh trên không xuống dòng ở 1366–1440 px: mọi nhãn `whitespace-nowrap`, chỉ chip gợi ý co lại (cắt chữ); dưới `2xl` ẩn IP và chữ của các nút clipboard / "Gửi văn bản" / "Chụp màn hình" (còn biểu tượng + tooltip + `aria-label`), dưới `xl` ẩn KB/s.

## 18. MỞ WEB / CHƯƠNG TRÌNH, GỬI FILE, ĐĂNG XUẤT WINDOWS (v1.19, `docs/03` Mục 22)
- Menu thẻ máy và thanh "Đã chọn N máy": **Mở web / chương trình** và **Gửi file** (mọi vai trò, tắt khi máy ngoại tuyến / đang thi); **Đăng xuất Windows** (menu thẻ) / **Đăng xuất** (thanh chọn, trang chi tiết máy) – v1.19+ mọi vai trò (giảng viên: mục bị khóa kèm lý do khi máy đang chờ khởi động lại / tắt do quản trị viên đặt; chỉ thấy "Hủy lệnh đăng xuất", không hủy được lệnh của quản trị viên) – dùng `CommandDialog` có đếm ngược như Tắt máy; thẻ hiện chip "Đăng xuất HH:MM" + menu "Hủy lệnh đăng xuất".
- `components/ClassroomActionDialogs.tsx` (store nhỏ `openLaunch` / `openSendFile`, `ClassroomActionHost` gắn ở `AppShell`): hộp **Mở chương trình / trang web** (Trang web: tự thêm `https://`; Chương trình / thư mục: ô như Win+R + nút chọn nhanh Notepad, Word, Excel, VS Code, thư mục Bài tập / Tài liệu…, tham số); hộp **Gửi file** (v1.19+: chọn / kéo thả **tối đa 10 file**, mỗi file ≤ 50 MB, chọn nhiều lần được – bỏ file trùng, nút X bỏ từng file; tải lên **lần lượt** từng file (`POST /computers/files` mỗi file), nút "Đang tải lên 2/3 · 45%"; 1 file lỗi → dừng, báo "Dừng ở …", các file đã gửi vẫn theo dõi). Bảng kết quả gộp theo máy: "đã nhận đủ · 3 file" / "Đã nhận 1/3 file…" / lỗi kèm tên file. **Lệnh hay dùng** (v1.19+): sau mỗi lần mở thành công, lệnh được nhớ (theo tài khoản, `localStorage` `labmaster.launch.saved.<username>`; 6 gần đây + tối đa 12 ghim); khu "Đã ghim & dùng gần đây" trong hộp Mở (lọc theo loại Trang web / Chương trình): bấm để điền lại, ★ ghim, X xóa. Trang chi tiết máy có nút "Mở web / CT", "Gửi file", "Đăng xuất". Gửi xong hộp chuyển sang **bảng kết quả từng máy** cập nhật trực tiếp từ sự kiện `LAUNCH_RESULT` / `FILE_STATUS` ("N/N đã mở / đã nhận", lỗi kèm lý do, quá 20 s / 2 phút → "Chưa phản hồi") và liệt kê máy bị bỏ qua.
- Hàm thuần `lib/classroomActions.ts` (chuẩn hóa URL, kiểm tra như Server, bảng kết quả) + `powerText()` trong `lib/format.ts`; nhãn lịch sử lệnh `LOGOFF`, `LAUNCH`, `SEND_FILE`.

## Phụ lục v1.20 – Tính năng bổ sung (FT-01 … FT-15, 12/12/2026)

| Mã | Đã làm | Vị trí chính |
|---|---|---|
| FT-01 | Đăng nhập bằng mật khẩu mẫu / mật khẩu do quản trị viên cấp → hộp "Đặt mật khẩu mới" không đóng được. Giới hạn sai mật khẩu (LoginAttemptLimiter) đã có từ v1.3. | `ChangePasswordDialog forced`, `authStore.mustChangePassword`; Server `PasswordChangePolicy` |
| FT-02 | Không làm trong code: đổi mật khẩu Neon ở Neon Console › Reset password rồi sửa `DB_PASSWORD` trong `.env`. | — |
| FT-03 | Hàng **Cần chú ý** đầu trang Giám sát (thay bảng "Cần hỗ trợ"): vi phạm, giơ tay, USB, máy ngoại tuyến khi đang thi / đang học, cảnh báo tài nguyên chưa xác nhận, tin chưa đọc – sắp theo mức độ, mỗi dòng có nút xử lý (Xem / Đã xem / Điều khiển / Nhắn / Hạ tay / Lọc máy ngoại tuyến). | `AttentionQueue`, `lib/attention.ts` |
| v1.22 | **Quét nhanh** trang Giám sát (không phải nhìn từng màn hình): thanh **"Đang dùng"** gom máy đang bật theo ứng dụng đang dùng (`activeApp` của METRICS 2 s) – "VS Code 20 · Chrome 4 · Zalo 1"; nhóm khác số đông (≤ 10 % số máy khi có nhóm ≥ 3 máy) tô vàng, nhóm có máy khớp danh sách cần để ý tô đỏ, xếp trước; bấm 1 nhóm → lưới chỉ còn các máy đó (Bỏ lọc). **Ứng dụng cần để ý**: danh sách từ khóa (mặc định Zalo, Messenger, Facebook, Discord, ChatGPT, Gemini, Copilot, UltraViewer, YouTube…; giảng viên sửa, lưu localStorage `labmaster.appWatch`, ≤ 60) khớp tên tiến trình / tên thân thiện / tiêu đề cửa sổ (tab trình duyệt), không phân biệt hoa thường + dấu → máy khớp lên **Cần chú ý** (loại `app`, mức cảnh báo, nút Xem / Xem màn hình). Chỉ báo, **không tắt** ứng dụng. **v1.22b – mọi ứng dụng đang mở** (`openApps`, Agent mới): thẻ máy thêm dòng "Đang mở" (các ứng dụng khác ngoài dòng ▶, ứng dụng cần để ý tô đỏ + lên đầu, `(n)` = tổng; rê chuột → đủ danh sách kèm tiêu đề cửa sổ); thanh quét đổi tên **"Đang mở"**, 1 máy thuộc mọi nhóm ứng dụng nó mở; Cần chú ý + ô tìm kiếm xét cả ứng dụng chạy nền. Agent cũ → chỉ cửa sổ phía trước như trước. | `lib/appWatch.ts`, `components/AppScanBar.tsx`, `lib/attention.ts`, `lib/appNames.ts` (`appsOf`), `ComputerCard` |
| FT-04 | Khóa / Mở khóa: toast **Hoàn tác** 10 s (gửi lệnh ngược cho đúng máy đã nhận); sau 6 s máy nào chưa đổi trạng thái → toast nêu tên + **Thử lại máy lỗi**. | `lockFollowUp` (CommandDialogs), `lib/commandFollowup.ts` |
| FT-05 | **Ctrl+K** bảng lệnh nhanh (chuyển trang + lệnh của trang đang mở, tìm không dấu); trang Giám sát: L khóa, U mở khóa, M nhắn tin, A chọn tất cả, / tìm máy, 1–6 bộ lọc, Esc bỏ chọn; phím ghi trong tooltip và bảng lệnh; nút "Lệnh nhanh" trên thanh đầu trang. | `CommandPalette`, `store/commandRegistry.ts`, `hooks/useHotkeys.ts` |
| FT-06 | Bắt đầu buổi: tùy chọn Mở khóa cả phòng, Chặn mạng xã hội / game. Kết thúc buổi: Thu bài tập đang chạy, Khóa cả phòng, Tắt chặn ứng dụng, rồi mở báo cáo. Lựa chọn nhớ theo tài khoản; bước lỗi không chặn bước sau, toast nêu bước lỗi. | `SessionBanner`, `lib/sessionScript.ts` |
| FT-07 | Trang Cảnh báo: lọc chỉ số / tên máy, **Gộp trùng** (×N, xác nhận cả nhóm), **Xác nhận tất cả**, **Tạm hoãn** theo máy 15 phút / 1 giờ / 4 giờ (không tăng chuông, không thông báo, không vào Cần chú ý). Thông báo Windows khi app thu nhỏ (vi phạm, giơ tay, cảnh báo tài nguyên; ≥ 20 s / loại; tắt được trong Cài đặt). | `lib/alertGroups.ts`, `lib/alertSnooze.ts`, `lib/desktopNotify.ts` |
| FT-08 | Chi tiết bài kiểm tra: **Xuất PDF** A4 (thông tin, 6 chỉ số, phổ điểm, bảng điểm, vi phạm + chi tiết, máy chưa nộp, chỗ ký) qua `report:pdf` (tham số `kind = 'exam'`). | `ExamPrintView` |
| FT-09 | Nhớ: trang đang mở theo vai trò (mở app → về đúng trang), bộ lọc trạng thái Giám sát (cùng phòng, Lưới/Sơ đồ, Màn hình/Chỉ số, thanh bên đã nhớ từ trước). | `settings.lastPage`, `settings.monitorFilter` |
| FT-10 | Lưới máy: roving tabindex – mũi tên / Home / End di chuyển, Space chọn, Enter mở Điều khiển; Cài đặt › **Tương phản cao** (`data-contrast`, viền + chữ phụ đậm, vòng focus 3 px). | `lib/gridNav.ts`, `index.css` |
| FT-11 | Ảnh thu nhỏ của thẻ ngoài vùng nhìn thấy (IntersectionObserver, lề 200 px) giữ khung cũ, không vẽ lại khi có ảnh mới. | `hooks/useInView.ts`, `ScreenThumb` |
| FT-12 | Nhật ký hoạt động, Lịch sử lệnh: **Tải thêm** theo trang (`page`), tự làm mới không làm mất trang đã tải. Chỉ mục `audit_logs(created_at)`, `(target_computer_id, created_at)` đã có. | `lib/paging.ts` |
| FT-13 | Mất kết nối: chỉ báo sau 5 s (tránh nháy), dòng đỏ có số giây + **Thử lại ngay**; CSDL lỗi / chậm ≥ 1,5 s → dòng vàng (`GET /system/health`). | `ConnectionBanner`, `lib/connectionStatus.ts` |
| FT-14 | Playwright (`npm run e2e`, ảnh chuẩn: `npm run e2e:update`): UI chạy bằng Vite cổng 5288 trong Chromium, REST + STOMP giả lập (`e2e/mockServer.ts`, không chạm Server/CSDL); 11 kịch bản, 7 ảnh chuẩn (Giám sát, Giám sát + Cần chú ý, Tổng quan, Chi tiết bài kiểm tra, bảng lệnh, kết thúc buổi…). | `playwright.config.ts`, `e2e/` |
| FT-15 | Hướng dẫn 4 bước lần đầu (chọn phòng → xem máy → khóa / mở → bắt đầu buổi), 1 lần / tài khoản; xem lại qua Ctrl+K › "Xem lại hướng dẫn sử dụng". | `OnboardingTour` |
