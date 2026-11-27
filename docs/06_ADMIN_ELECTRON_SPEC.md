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
| Cấu hình | Màn hình Settings lưu `serverUrl` (mặc định `http://localhost:8080`) và IP card mạng phát Multicast vào `localStorage`; cùng helper `lib/settings.ts` nhớ lựa chọn Dashboard "Màn hình / Chỉ số" (`showThumbnails`, mặc định bật), giao diện `theme` (`dark` mặc định / `light` / `system`) và thanh bên thu gọn (`sidebarCollapsed`) – Mục 6 |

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
                           maxWidth: 1920, maxHeight: 1080, maxFrameRate: 20 } } as any,   // v1.8.3 (trước 1280×720, 10)
   });
   ```
3. Lấy luồng thành công **mới** gọi REST `POST /api/v1/rooms/{roomId}/broadcast/start` → nhận `{group, port}` → `broadcastStart(nicAddress, group, port)`. Lỗi ở bất kỳ bước nào → báo lỗi, dừng track, **không** gọi REST (tránh 40 máy mở cửa sổ đen).
   Gắn luồng vào `<video>` ẩn; `setInterval` 50ms (**20 fps**, v1.8.3 – trước 100ms/10 fps) vẽ lên `OffscreenCanvas(1920, 1080)` (trước 1280×720) → chụp `createImageBitmap` → **pool 2–3 Web Worker** (`lib/jpegEncoderPool.ts`, worker dựng từ Blob URL, CSP bản đóng gói có `worker-src 'self' blob:`) nén `convertToBlob({ type: 'image/jpeg', quality })` song song (nén 1 khung 1080p ~70 ms nên nén lần lượt chỉ được ~10–13 fps) → khung xong được gửi **đúng thứ tự** (khung cũ xong sau khung mới thì bỏ) → `window.labmaster.broadcastFrame(buf)`. Mọi worker bận → bỏ tick. Không tạo được worker → nén trên luồng chính như cũ.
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
**Ngân sách byte (v1.8.5: LAN ≤ ~21 Mbps; có máy khác mạng được gửi thẳng ≤ ~8 Mbps; v1.8.3: 12,6; trước ≤ 5 Mbps):** đếm tổng byte **thật trên dây** (JPEG + header 12B/mảnh + mảnh parity, hàm `wireBytes`) đã gửi trong cửa sổ trượt 1 giây; nếu gửi frame tiếp theo (cộng các khung đang nén) làm vượt **2,5 MB/s** (hoặc **1 MB/s** khi main process báo có máy khác mạng – UDP qua Tailscale / Internet không tự giảm tốc, gửi quá là mất gói) → bỏ tick đó. Chất lượng thích ứng **0.6–0.85** (v1.8.5, trước 0.3–0.7 làm chữ nhòe) giữ khung ≈ 100–200 KB (> 200 KB → −0.05, < 100 KB → +0.05). Màn hình đứng yên gần như không tốn (bộ phát hiện thay đổi bỏ khung trùng, keyframe 1 s); màn hình nhiều chi tiết đổi liên tục chỉ làm giảm fps chứ không vượt ngân sách.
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
- Sự kiện gửi qua `/app/remote/{computerId}/input` theo định dạng `INPUT_EVENT` (`docs/01` Mục 3): `mousemove` (throttle 30 lần/s), `mousedown`, `mouseup`, `wheel` (`delta = -Math.sign(e.deltaY) * 120`, `docs/01` Mục 3), `keydown`, `keyup` (dùng `e.code`, bỏ qua `e.repeat` không cần thiết). `preventDefault()` cho phím và chặn `contextmenu`.
- Hiển thị FPS nhận được ở góc modal. (Độ trễ đo bằng quay video theo TC06, không tự tính được vì frame không mang thời điểm chụp.)

---

## 3. LƯỚI THEO DÕI PHÒNG MÁY (`Dashboard`)
- Load `GET /api/v1/rooms/{roomId}/computers`, sau đó cập nhật từ `/topic/computers/status` và `/topic/computers/metrics`. Status của `computerId` chưa có trong lưới: `roomId` trùng phòng đang xem → thêm thẻ mới (máy vừa đăng ký lần đầu – TC01); khác phòng → bỏ qua.
- **Còi báo động trên Dashboard:** Dashboard gọi `GET /api/v1/exams?roomId={roomId}&status=ACTIVE,ENDING`; có ca đang diễn ra → subscribe `/topic/exams/{examId}/alerts` và `/topic/exams/{examId}/status` (nhận `FINISHED` → unsubscribe). Gọi lại GET khi kết nối lại STOMP, khi giáo viên bấm Bắt đầu, hoặc khi có máy trong phòng chuyển `IN_EXAM` mà Dashboard chưa theo dõi ca nào (ca do giáo viên khác bắt đầu). Mỗi alert → thẻ máy nhấp nháy đỏ **và** hiện `AlertPopup` đỏ + âm thanh (giống trang ca thi; đang mở trang ca thi thì chỉ phát 1 lần) – đáp ứng F5.4 dù giáo viên đứng ở trang nào.
- STOMP `reconnectDelay: 3000`; mỗi lần kết nối lại → gọi lại REST để đồng bộ trạng thái.
- Cập nhật state theo lô bằng `requestAnimationFrame` (50 máy × 0,5 msg/s) để không re-render từng message.
- Lưới Tailwind responsive 4–6 cột. `ComputerCard`:
  - Tên máy, IP. Badge: Xanh lá `ONLINE`, Xám `OFFLINE`, Vàng `LOCKED`, Xanh dương (sky) `IN_EXAM`, **Đỏ nhấp nháy** khi có vi phạm trong 60s gần nhất (viền thẻ cũng nhấp nháy đỏ).
  - Thanh CPU, RAM, Disk; CPU > 85% → màu đỏ.
  - Tên máy là liên kết tới **trang chi tiết** `/computers/:id` (bấm phần còn lại của thẻ vẫn là chọn máy).
  - Nút: `[Điều khiển]`, `[Khóa]/[Mở khóa]`, `[Tiến trình]` (mở `ProcessModal`: bảng PID/Tên/RAM, nút Kill chỉ hiện với ROLE_ADMIN) và menu `⋯`: **Chi tiết & biểu đồ**, **Bật máy (Wake-on-LAN)** (chỉ máy `OFFLINE`), **Gửi tin nhắn** (mọi vai trò), (ADMIN) Khởi động lại / Tắt máy.
- Chọn nhiều máy (checkbox, Shift+nhấp chọn dải) → thanh hành động nổi ở đáy vùng cuộn: Khóa / Mở khóa / **Gửi tin nhắn** / **Bật máy · N** (Wake-on-LAN) (gửi cho N máy ngoại tuyến trong số đã chọn; không có → nút mờ) / (ADMIN) Khởi động lại / Tắt máy, có hộp xác nhận (WoL vô hại nên không hỏi lại).
- **Phòng chưa có máy** (v1.3, `EmptyRoomGuide`): thay cho thông báo trống, hiện 3 bước kết nối Agent thật – (1) chạy `scripts\run_agent.bat --room <mã phòng>` trên máy sinh viên (hoặc cài cố định `release\Agent\install_agent.bat`); (2) Agent tự dò tìm máy chủ bằng UDP 8889 trong LAN (`ServerHost: "auto"`), khác mạng con thì `--server <IP>`; (3) mở tường lửa máy chủ `scripts\setup_server_firewall.bat` (TCP 8888, HTTP 8080, UDP 8889) + ghi chú bật WoL trong BIOS. Mỗi lệnh có nút sao chép.
- Thanh lọc (kiểu LCMS): ô tìm tên máy/IP, bộ lọc trạng thái có đếm số, chuyển "Màn hình / Chỉ số", "Chọn tất cả".

### 3.1 Lưới giám sát màn hình (v1.2, `docs/03` Mục 2.7)
- Thanh công cụ Dashboard có nút chọn **"Màn hình" / "Chỉ số"** (mặc định "Màn hình", lưu `showThumbnails` trong `localStorage`). "Chỉ số" = thẻ như cũ, không nhận ảnh (Agent không phải chụp).
- Bật cho phòng đang xem (`hooks/useThumbnailFeed.ts`): subscribe `/topic/rooms/{roomId}/thumbnails` → `POST .../thumbnails/start` (header `X-Client-Id` do interceptor Axios gắn) → `GET .../thumbnails` lấy ảnh mới nhất Server đang giữ (hiện hình ngay, không chờ keyframe). Mỗi lần kết nối lại STOMP → gọi lại `start` + `GET` (idempotent).
- Đổi phòng / chuyển sang "Chỉ số" / rời Dashboard → unsubscribe + `POST .../thumbnails/stop`. Đăng xuất → `stop` chạy trong `onBeforeLogout` với token chụp trước (như `broadcastStop`). `start`/`stop` đi qua **1 hàng đợi tuần tự** để `stop` phòng cũ luôn tới Server trước `start` phòng mới (StrictMode / đổi phòng nhanh).
- `store/thumbnailStore.ts` **tách khỏi** `computerStore`: `items[computerId] = { src: data URL, at }`, mỗi máy giữ đúng 1 ảnh, xóa hết khi đổi phòng/tắt; máy chuyển `OFFLINE` → bỏ ảnh. Ảnh STOMP gom theo `requestAnimationFrame`; snapshot REST chỉ ghi khi mới hơn ảnh đang có. Mỗi thẻ (`ScreenThumb`) chỉ select ảnh của chính nó → 1 ảnh mới re-render đúng 1 thẻ, `memo(ComputerCard)` vẫn hiệu quả. Đồng hồ dùng chung tick 1 s; selector trả chuỗi nguyên thủy nên chỉ re-render khi nhãn đổi.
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
- Ca thi đã kết thúc: `GET /api/v1/exams/{id}/results` → bảng điểm, danh sách vi phạm, danh sách chưa nộp; nút **Xuất CSV** (UTF-8 có BOM để Excel đọc đúng tiếng Việt).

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
