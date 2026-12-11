# HYBRID LABMASTER - TIẾN ĐỘ THI CÔNG & CHECKLIST

**Hạn chót nộp đồ án:** 01/12/2026 | **Nhân lực:** Tiến (Developer) & Vũ (Tester/PM)
**Trạng thái hiện tại (09/11/2026):** Đã có mã nguồn cả 3 thành phần. Đang chờ nghiệm thu trên máy phòng lab.

> ⚠️ **Lịch đã được dời lại** (kế hoạch gốc bắt đầu 27/10 nhưng đến 07/11 chưa có code). Lịch mới còn 24 ngày nên rất sát. Nếu trễ, cắt theo thứ tự ưu tiên MoSCoW trong `REQUIREMENTS.md`: giữ MUST → SHOULD → NICE TO HAVE.
> Quy tắc: mỗi task chỉ được tick khi đạt **toàn bộ** Acceptance Criteria trong file task tương ứng.

> **09/11/2026 – Giao diện đã dựng trước:** `admin-app/` có đủ màn hình của 2.4, 2.5, 3.2, 4.1, 5.5 (typecheck + 16 test xanh, build Electron chạy được, có *Chế độ trình diễn* để xem khi chưa có Server). `agent/` có LockScreen, Kiosk thi, VM notice, Broadcast viewer, tray + cờ `--preview-*` (đã build được, xem ghi chú bên dưới).

---

> **09/11/2026 (tối) – Toàn bộ mã nguồn đã có:**
> - `server/` Spring Boot hoàn chỉnh. `./mvnw test`: 31/31 xanh (gồm Test Vectors 1–7 và test tích hợp DB).
> - E2E với Server thật + `mock_agent.py` + STOMP: 53/53 kịch bản đạt. Thêm hai kịch bản đã đạt:
>   - `SERVER_FULL` khi `TCP_MAX_CLIENTS=3`.
>   - Tắt/bật Server giữa ca thi: mock nhận lại `START_EXAM` với `remainingSeconds` đúng, ca tự `FINISHED` đúng hạn, máy có `lock_requested` bị khóa lại.
> - `agent/` có đủ runtime mạng (1.4, 1.5, 2.2, 3.1, 3.3, 4.2, 5.2–5.4). `dotnet build` 0 warning, `dotnet test` 94/94.
> - Đã thêm `scripts/build_release.bat`, `install_agent.bat`, `uninstall_agent.bat`, `setup_server_firewall.bat`, `setup_db_local.bat`.
>
> **10/11/2026 – Thuật toán bổ sung (ADR-013):** 5 thuật toán, đều có unit test và đã cập nhật spec:
> 1. Fisher–Yates tất định xáo đề theo máy (`docs/05` Mục 5).
> 2. XOR parity FEC cho Multicast (`docs/01` Mục 7.1).
> 3. Bỏ frame tĩnh bằng lưới luma 160×90 cho Remote và bài giảng.
> 4. Sliding Window chống dò mật khẩu: trả 429 (`docs/07` Mục 4).
> 5. Jitter khi Agent kết nối lại.
>
> Kết quả test: Server 41/41, Agent 107/107, Admin 25/25, E2E 53/53.
>
> **10/11/2026 – Rà soát toàn bộ plan và bổ sung:**
> - Admin App:
>   - Trang **Quản trị** (tài khoản / phòng máy / máy trạm, `docs/03` Mục 7, NICE TO HAVE).
>   - Nút Bắt đầu/Kết thúc ngay trên danh sách ca thi; nút "Dùng đề mẫu"; đề mẫu được đóng gói kèm bộ cài.
>   - Đăng xuất khi đang phát bài giảng giờ dừng phát trên Server ngay.
>   - Cuộn chuột Remote gọi `preventDefault`.
>   - Bỏ chọn khi đổi phòng; lưới hiện 4–6 cột; thẻ máy không render lại hàng loạt.
>   - CSP cho phép https/wss.
> - Agent: sửa 12 điểm (máy ảo vừa khởi động lại giữa ca vẫn hiện đề, màn hình khóa khi cắm thêm màn hình, hàng đợi vi phạm lúc offline, log bất đồng bộ…).
> - Server: API quản trị.
> - Kết quả test: Server 41/41, Agent 125/125, Admin 25/25; E2E chính 53/53, E2E quản trị 26/26.
> - TC17 phía Server với 50 mock: không lỗi.
> - NICE TO HAVE chưa làm: HMAC challenge–response (cần opcode mới), Blacklist Process Watchdog.
>
> **10/11/2026 (tối) – Rà soát lỗi toàn bộ mã nguồn:** sửa 34 lỗi (Server 13, Admin App 14, Agent 7), gồm:
> - Server:
>   - Handshake ghi đè `lock_requested`/phòng vừa đổi.
>   - Hạn chót handshake 5s tính tổng.
>   - Chống dò mật khẩu song song.
>   - Đăng nhập không phân biệt hoa/thường.
>   - Hạ quyền có hiệu lực ngay.
>   - Chuyển phòng áp lại trạng thái phòng mới.
> - Admin App:
>   - Race khi đổi phòng / đăng xuất.
>   - Escape đóng 2 hộp thoại.
>   - Trạng thái máy bị snapshot cũ ghi đè.
> - Agent:
>   - Watchdog dùng đồng hồ đơn điệu.
>   - Cài lại hook sau khi dựng form nặng.
>   - Luồng chụp màn hình không làm sập Agent.
> - `scripts\run_server.bat` chạy được khi đường dẫn có dấu tiếng Việt.
> - Test: Server 43/43, Agent 128/128, Admin 29/29, E2E 53/53 + 26/26.
>
> **10/11/2026 (khuya) – Bổ sung ngoài plan (v1.2): lưới giám sát màn hình kiểu camera.**
> - Mỗi thẻ máy trên Dashboard hiện ảnh màn hình thu nhỏ, cập nhật khoảng 2 s; màn hình không đổi thì không gửi lại.
> - Thêm opcode `0x0014`–`0x0016` (`docs/01`) và API `docs/03` Mục 2.7.
> - Test: Server 47/47, Agent 152/152, Admin 36/36, E2E lưới giám sát 14/14.
>
> **11/11/2026 – Bổ sung từ project LCMS cũ (v1.2):**
> - Giao diện Admin App làm lại theo phong cách LCMS:
>   - Mặc định giao diện tối, có tùy chọn sáng / theo hệ thống.
>   - Sidebar chia nhóm, thanh trên có breadcrumb + chuông vi phạm.
>   - Trang **Tổng quan** mới.
> - Chức năng **Gửi tin nhắn** tới máy / cả phòng (opcode `0x0034 SHOW_MESSAGE`, lệnh `SEND_MESSAGE`):
>   - Agent hiện popup không chiếm bàn phím.
>   - Xem trước bằng `--preview-message`.
> - Test: Server 47/47, Agent 182/182, Admin 36/36, E2E tin nhắn 9/9.
>
> **11/11/2026 – v1.3 "Chạy thật":**
> - **Agent tự tìm Server** qua UDP 8889, có HMAC chứng thực (`docs/01` §8). Thêm `--server` / `--room` và `scripts\run_agent.bat`.
> - **Wake-on-LAN:** lệnh `WAKE_ON_LAN`, kết quả trả thêm trường `skippedOnline`.
> - **Lịch sử CPU/RAM/Disk** (`/computers/{id}/metrics`); Admin có trang chi tiết máy kèm biểu đồ.
> - **Cảnh báo vượt ngưỡng:** 2 bảng mới `alert_rules` và `resource_alerts` (migration `db/migrations/v1_3.sql`); topic `/topic/alerts`; trang Cảnh báo.
> - **Lịch sử lệnh** (`/commands/history`) và **đổi mật khẩu**.
> - **Bỏ chế độ trình diễn** khỏi Admin App.
> - Test:
>   - Server 83/83, tích hợp 59/59
>   - Agent 229/229
>   - Admin 77/77, tsc và build sạch
> - **Rà soát v1.3 (cùng ngày):**
>   - Server: 11 lỗi. Gồm báo cáo chỉ số đến trễ mở lại cảnh báo của máy đã ngoại tuyến, giới hạn 72 byte của BCrypt, Wake-on-LAN trên máy nhiều card mạng, chỉ mục cho cảnh báo đang mở. Cảnh báo chỉ mở khi vượt ngưỡng liên tục. Thêm `GET /computers/{id}`.
>   - Agent: 15 lỗi. Gồm IPv6 / `host:port` sai trong cấu hình, log không giới hạn, ưu tiên IP LAN hơn loopback, jitter, `run_agent.bat`. Firewall máy trạm mở UDP cho phản hồi dò tìm. Phiên bản 1.3.0.
>   - Admin: phản hồi cũ đè phản hồi mới, vùng focus trong hộp thoại, chuông tải cảnh báo đang mở từ trước, xử lý lỗi 403/400/429, các trạng thái tải / trống / lỗi, a11y.
>   - Test: Server 107/107, Agent 258/258, Admin 95/95.
>   - Kiểm thử toàn hệ thống thật (Server jar + mock `--discover` + Admin đăng nhập qua giao diện): 16/16.
>
> **12/11/2026 – Kiểm chứng dữ liệu thật + kế hoạch khác mạng (v1.4):**
> - Chạy chính mã Agent C# thật ở chế độ không giao diện (không hook, không khóa, không chụp màn hình) với Server thử.
> - Agent tự tìm ra Server qua UDP. Server lưu đúng tên máy, Windows 11 Pro, CPU i7-1255U, RAM 87% (Windows đo 87.6%), ổ đĩa 48.9% (khớp); API lịch sử trả đúng số liệu.
> - Đã thêm Sprint 7 "Triển khai khác mạng" bên dưới: `docs/09`, ADR-014, `scripts\check_connection.bat`, TC18–TC21.
>
> **12/11/2026 – v1.5 Phân quyền theo phòng (vá lỗ hổng: giáo viên nào cũng xem/điều khiển được mọi phòng):**
> - Bảng `room_assignments` (`db/migrations/v1_5.sql`, đã áp dụng DB local: `teacher`, `gv.nam` → phòng 1).
> - Server:
>   - `RoomAccessService` kiểm mọi API theo phòng, trả 403 `ROOM_FORBIDDEN`. Lệnh nhiều máy có 1 máy sai phòng → từ chối cả yêu cầu.
>   - STOMP: danh sách trắng khi SUBSCRIBE/SEND, lọc chiều ra theo header `lm-room-id`.
>   - Thu hồi quyền có hiệu lực ngay: dừng Remote, lưới màn hình và buổi phát của người bị thu hồi.
>   - Mã client gắn với người dùng. Nhật ký `ASSIGN_ROOMS`, `ROOM_ACCESS_DENIED`, `REMOTE_*`, `THUMBNAILS_*`.
> - Admin App: phân công phòng ở trang Quản trị, tự chuyển phòng khi mất quyền, màn hình trống khi chưa được phân công, xử lý 403 tập trung.
> - Agent: chỉ báo "Giáo viên đang xem và điều khiển màn hình" khi có Remote (`docs/04` §5.2).
> - Test: Server 131/131, Agent 278/278, Admin 130/130 (tsc sạch).
> - Kiểm thử thật 45/45 (`scratchpad/live/rbac.cjs`): jar thật + mock 2 phòng + STOMP thật + giao diện đăng nhập thật. Có TC22 trong `docs/08`.
>
> **12/11/2026 – Không còn "màn hình đen câm" khi xem Remote / lưới màn hình (Agent, không đổi giao thức):**
> - Giữ màn hình sáng (`SetThreadExecutionState`) trong lúc giáo viên đang xem.
> - Khi không chụp được thì gửi ảnh thông báo lý do thay cho màn đen: màn hình bảo mật Windows (Win+L / UAC / Ctrl+Alt+Del), hoặc màn hình tắt / ngủ / nội dung có bản quyền. Chụp được lại thì tự hiện hình thật (`docs/04` §5).
> - Agent 318/318 test, 0 cảnh báo.
> - Cần xác nhận trên laptop thật: `powercfg /requests`; thử Win+L và UAC.
> - Muốn thấy cả màn hình khóa Windows như UltraViewer thì cần Windows Service quyền SYSTEM. Việc này đổi luật kiến trúc, nên để ở mục Hướng phát triển.
>
> **12/11/2026 – Phát bài giảng = khóa thao tác sinh viên:**
> - Khi giáo viên phát, mọi máy hiện màn hình giáo viên **ngay lập tức** trên mọi màn hình, kể cả máy chiếu.
> - Hook bàn phím chặn Alt+Tab / Win / Ctrl+Esc / Alt+F4 / Ctrl+Shift+Esc. Cửa sổ tự giành lại focus. Task Manager bị vô hiệu (`DisableTaskMgr`, khôi phục khi mở khóa, khi Fail-safe hoặc khi Agent khởi động lại).
> - Chỉ thoát khi giáo viên bấm *Dừng phát*, hoặc khi Fail-safe kích hoạt (Server im lặng ≥ 15 s).
> - Admin App có hộp xác nhận "Phát bài giảng và khóa thao tác?".
> - Agent 364/364 test, 0 cảnh báo. Cần chạy lại TC07 trên máy lab.
>
> **13/11/2026 – v1.6 "Trình chiếu" cho cả phòng hoặc các máy đã chọn:**
> - Đổi tên trên Admin App: *Phát bài giảng* → **Trình chiếu** / *Dừng chiếu* (đúng ý nghĩa: sinh viên xem giáo viên thao tác).
> - Dashboard: chọn máy (hoặc *Chọn tất cả*) → thanh "Đã chọn N máy" có nút **Trình chiếu · N**. Chỉ các máy đó bị chuyển sang màn hình giáo viên và khóa; máy khác làm việc bình thường.
> - Server: `POST /rooms/{id}/broadcast/start` nhận body tùy chọn `{computerIds}` (mọi máy phải thuộc phòng, không thì 400). `BROADCAST_START/STOP` chỉ gửi máy được chọn; máy được chọn kết nối lại tự vào lại; máy không được chọn thì không. Không đổi giao thức TCP.
> - Server 134/134 (thêm `BroadcastTargetTest`), Admin 130/130, tsc sạch.
>
> **20/11/2026 – v1.7 "Chiều sâu điều khiển máy trạm" (10 tính năng):**
> - Fail-safe: báo cáo `HANDSHAKE_REQ.failSafe` → audit `FAILSAFE_UNLOCK` + thông báo giảng viên; bong bóng báo sinh viên; thay hook mỗi 30 s; crash → khôi phục Task Manager ngay.
> - Lưới màn hình: nhịp chụp theo số máy (1,5 / 2 / 3 s), tạm dừng khi cửa sổ ẩn, KB/s, lưu ảnh bằng chứng.
> - Khóa có thời hạn (`durationMinutes`, Server tự mở + màn hình khóa đếm ngược, tên giảng viên).
> - Tin nhắn 3 mức + "Đã hiểu" (opcode mới `0x0036 MESSAGE_ACK`) + bảng "Đã xem x/N".
> - Wake-on-LAN gửi 3 lượt + theo dõi máy thật sự bật 4 phút.
> - Khởi động lại / tắt máy có đếm ngược + hủy (opcode mới `0x0035 CANCEL_POWER`).
> - Task Manager: % CPU, tiêu đề cửa sổ, danh sách bảo vệ dùng chung 36 tên, sắp xếp, tự làm mới.
> - Điều khiển từ xa: giữ đúng tỉ lệ màn hình, fps/KB/s, gửi văn bản Unicode.
> - Trình chiếu: tạm dừng hình, máy báo chất lượng nhận hình (`METRICS_REPORT.broadcast`), đổi nguồn không dừng phiên.
> - Kênh realtime mới `/topic/computers/events`. Test: Server 189 (không tính 3 test CSDL) / Agent 524 / Admin 224 – 0 lỗi; kiểm thử thật `scratchpad/live/d7_v17.cjs` 25/27 (2 mục do bài test – đã kiểm bằng ảnh chụp).
> - **Môi trường sử dụng** (vận hành chung, không cố định giảng viên / sinh viên): Cài đặt → 4 bộ từ Chung (mặc định) / Giáo dục / Doanh nghiệp / Tùy chỉnh; bảng mới `system_settings` (`db/migrations/v1_7.sql`), API `GET/PUT /api/v1/system/terminology` (docs/03 Mục 13), opcode mới `0x0070 SET_TERMS` + `terms` trong `HANDSHAKE_RESP` (docs/01). Chỉ đổi chữ hiển thị – `ROLE_TEACHER`, API, CSDL giữ nguyên. Test: Server 194 / Agent 528 / Admin 224 – 0 lỗi; kiểm thử thật `d8_terms.cjs` 17/17.
> - **21/11 – hoàn thiện 4 mục Vũ báo + dải IP:** (1) `preelectron:dev` dọn `dist-electron` cả khi chạy `npm run electron:dev`; (2) giảng viên xem trước được cả bộ "Tùy chỉnh"; (3) giải thích 10 hành động hẹn giờ đúng tính năng thật (bỏ "chặn Internet / USB", "chặn Facebook / YouTube") + dùng từ "Môi trường sử dụng"; (4) **Vắng có phép lưu trên Server** – bảng `attendance_overrides` (`db/migrations/v1_7_attendance.sql`), `PUT /api/v1/sessions/{id}/attendance` (docs/03 Mục 11.2), audit `EDIT_ATTENDANCE`, số tổng / thẻ thống kê / PDF / Excel (thêm "Vắng có phép" + cột Ghi chú) tính theo trạng thái đã sửa, sửa tay cũ trong localStorage tự chuyển lên Server; dải IP phòng kiểm 0–255 và /0–32 (Server + form). Test: Server 202 / Admin 226 – 0 lỗi; kiểm thử thật `d10_fixes.cjs` + `d10b.cjs` 38/38.
> - **22/11 – v1.8 Danh sách lớp + Mã phòng + Phòng chờ:** bảng `student_classes`, `students`, `session_participants` + `class_sessions.class_id/room_code` (`db/migrations/v1_8_roster.sql`, init.sql mục 19–21); opcode `0x0080 STUDENT_JOIN` / `0x0081 STUDENT_STATUS` / `0x0082 STUDENT_LEAVE` (docs/01); API lớp / danh sách / mã phòng / người vào buổi + `report.roster` (docs/03 Mục 14) + topic `/topic/rooms/{id}/participants`; Agent: cửa sổ "Vào buổi" (PIN / kích hoạt lần đầu / mã phòng), mục khay, Kiosk tự điền mã + họ tên (docs/04 Mục 14); Admin App: trang Lớp học (nhập danh sách dán / .csv / .xlsx), chọn lớp khi bắt đầu buổi, mã phòng + Phòng chờ trên Giám sát, tên người trên thẻ máy, mục "Điểm danh theo danh sách lớp" trong báo cáo / PDF / Excel. Test: Server 223 / Agent 593 / Admin 257 – 0 lỗi; kiểm thử thật `d11_roster.cjs` 40/40, `d12_roster_ui.cjs` 23/24 (1 mục do bài test), hồi quy `d9_full` 145/145, `d10_fixes` 36/36.
> - **24/11 – sửa triệt để Trình chiếu (3 lỗi nối tiếp):** (1) `vite.config.ts`: preload bỏ `entry` – plugin tự thêm lib format `es` (vì `"type": "module"`) và Vite gộp mảng thành `["es","cjs"]`, 2 bản cùng ghi `preload.cjs`, bản ESM ghi sau → preload lỗi cú pháp trong sandbox, mất `window.labmaster` ("chưa tải xong quyền"); (2) `endpoints.broadcastStart` luôn gửi JSON (`{}` khi cả phòng) – body `null` khiến axios gắn `x-www-form-urlencoded` → Server 500 "Lỗi máy chủ"; (3) tự chọn card mạng trình chiếu khi chưa chọn / card đã lưu không còn (đổi mạng, DHCP): card thuộc dải IP phòng, hoặc card thật duy nhất (`lib/subnet.ts` `pickBroadcastNic`). Kiểm thử toàn trình bằng Electron thật (bản build test, nguồn hình canvas – không chụp màn hình) + Server test + 2 máy trạm + bộ thu multicast thật theo docs/01 Mục 7: 13/13 (card chọn sẵn), 14/14 (tự chọn card), 10 fps, 0 khung lỗi. Admin 263 test.
> - **26/11 – Trình chiếu qua Tailscale / khác mạng (v1.8.1, docs/01 Mục 7.2):** máy Vũ (Tailscale) nhận lệnh nhưng không có hình – multicast không đi qua VPN tầng 3; bản gửi thẳng có sẵn trong Admin nhưng bị tường lửa Windows máy trạm chặn (UDP 5005 lạ đi vào). Sửa: (1) Admin gửi thẳng (unicast) từ socket riêng `0.0.0.0:5006` chỉ tới máy KHÔNG cùng mạng card phát (`pickUnicastTargets`), cập nhật danh sách 3 s/lần; (2) REST `broadcast/start` + `BROADCAST_START` thêm `senderHosts`/`senderPort` (Server lưu cho buổi phát, gửi lại khi máy kết nối lại); (3) Agent gửi gói chào RX_HELLO 4 byte từ socket nhận tới máy Admin mỗi 2 s → tường lửa coi hình gửi về là trả lời; join multicast lỗi không còn tắt bộ nhận. Kiểm thử: Server 227, Agent 603, Admin 269 test; Electron thật + máy giả lập khác mạng không join multicast 13/13 (10 fps, 0 khung lỗi, hình đến đúng cổng đã chào); trình chiếu cùng LAN 14/14. Chưa thử trên máy Vũ thật (Vũ cần cập nhật code Agent).
> - **26/11 – Chế độ ứng dụng cho máy ở mạng khác (v1.8.2, docs/04 Mục 0b):** `appsettings.json` `AppMode: true` → khay hệ thống có "Thoát Hybrid LabMaster" (mờ khi đang khóa / thi / xem trình chiếu), bong bóng khi mở; thoát → đóng TCP → Server báo Ngoại tuyến. Gói `releaseAgentApp`: `LabAgent.exe` self-contained 1 file (~146 MB, không cần .NET), `appsettings.json` ghi sẵn IP Tailscale máy chủ 100.73.249.82, `install_agent_app.bat` (không cần Administrator: chép vào %LOCALAPPDATA%ProgramsHybridLabMaster, biểu tượng Desktop + Start Menu, không tự chạy khi bật máy) + `uninstall_agent_app.bat`; `build_release.bat` tạo thêm gói này. Agent 607 test; đã chạy thử bộ cài + gỡ cài trong thư mục tạm (không khởi động Agent trên máy dev). Chưa thử trên máy người dùng thật.
> - **26/11 – Full HD 1080p + 20 fps (v1.8.3):** Trình chiếu: khung 1920×1080 (trước 1280×720), 20 fps (trước 10), ngân sách 1,5 MB/s (trước 560 KB/s), chất lượng thích ứng 0.3–0.7 giữ khung 45–90 KB; nén JPEG 1080p tốn ~70 ms/khung nên thêm pool 2–3 Web Worker nén song song (`lib/jpegEncoderPool.ts`, gửi đúng thứ tự, không tạo được worker → nén như cũ; CSP bản đóng gói thêm `worker-src blob:`). Điều khiển từ xa (Agent): khung ≤ 1920×1080, 20 fps (trước 15), chất lượng 30–65 (ngưỡng 70/140 KB), ngân sách 1,5 MB/s. Kiểm thử Electron thật: cùng LAN 14/14 – 1920×1080, 19,3 fps, 0 khung lỗi; máy khác mạng (gửi thẳng) 13/13 – 19,3 fps. Agent 613, Admin 269 test. Chưa đo trên máy thật: CPU Agent khi điều khiển từ xa 1080p và tốc độ thật qua Tailscale (đang đi vòng máy chủ trung gian Singapore). Gói `releaseAgentApp` đã đóng gói lại.
> - **27/11 – Khóa máy kiểu "đóng băng" (v1.8.4, docs/04 Mục 3):** đổi chính lệnh Khóa máy (không thêm loại mới, Server / giao thức giữ nguyên): Agent không mở màn hình khóa che toàn màn hình nữa – màn hình giữ nguyên, hook `WH_KEYBOARD_LL` + `WH_MOUSE_LL` mới chặn mọi phím / chuột vật lý, thao tác "tiêm" (`SendInput` – Điều khiển từ xa) vẫn đi qua (`LLKHF_INJECTED` / `LLMHF_INJECTED`), nên giáo viên vẫn điều khiển máy đang khóa. Lời nhắn + người khóa + giờ tự mở khóa hiện ở bong bóng khay (`LockNotice`); mở khóa có bong bóng báo. Kiosk thi không đóng băng, trình chiếu giữ chặn tổ hợp phím như cũ, Fail-safe thả cả 2 hook. Admin App đổi chữ trong hộp Khóa máy / Tổng quan / Hẹn giờ. Agent 625, Admin 269 test. Chưa thử trên máy thật (không chạy Agent thật trên máy dev). Không chặn được Ctrl+Alt+Del.
> - **27/11 – Bỏ khóa có thời hạn:** hộp Khóa máy không còn "Tự mở khóa sau N phút" – máy khóa tới khi bấm Mở khóa (xóa `LOCK_DURATIONS`, Admin không gửi `durationMinutes`; Server giữ trường cho tương thích). Fail-safe 15 s khi mất Server vẫn tự thả (luật dự án). Admin 269 test.
> - **27/11 – Kiểm thử từng nút trên thẻ máy + sửa:** bài mới bấm thật 11 thao tác của thẻ máy (Điều khiển, Khóa/Mở khóa, Tiến trình, Chi tiết, Gửi tin nhắn, Trình chiếu máy này, Khởi động lại, Tắt máy, Hủy lệnh, Bật máy, bấm ảnh thu nhỏ) + máy ngoại tuyến + phân quyền giảng viên, kiểm hộp thoại / lệnh máy trạm nhận / thẻ đổi trạng thái: 48/48. Sửa: (1) khóa máy đang tắt trước đây thẻ vẫn hiện "Khóa" và không hủy được hẹn khóa → Server thêm `ComputerDto.lockRequested` + đẩy `/topic/computers/status {OFFLINE, lockRequested}`, thẻ hiện "Sẽ khóa khi bật" + nút Mở khóa (`isLockOn`); (2) tiêu đề hộp Khóa còn câu cũ "bị che màn hình"; (3) mock agent: luồng đọc gán `thumb=None` giữa lúc gửi ảnh thu nhỏ → mock tự ngắt (lỗi công cụ test, không phải Agent thật). Chạy lại toàn bộ: một ngày vận hành 145/145, chỗ đã sửa 36/36, v1.7 27/27, môi trường 17/17, danh sách lớp 40/40 + 24/24, trình chiếu LAN 14/14 (1920×1080, 19 fps), qua Tailscale 13/13 (20 fps). Server 227, Agent 625, Admin 274 test. Dọn dữ liệu test: máy VU bị bài "Khóa cả phòng" hẹn khóa → đã xóa hẹn; xóa 10 lịch hẹn giờ ZZV16 sót từ bài test cũ.
> - **27/11 – Hình điều khiển từ xa / trình chiếu bị mờ (v1.8.5):** nguyên nhân: chất lượng JPEG thích ứng xuống tới 30 (Agent) / 0.3 (trình chiếu) khi màn hình 1080p nhiều chữ vượt ngưỡng 140 KB / 90 KB. Sửa: Agent chất lượng 70–85 (ngưỡng 180/360 KB), ngân sách 2,5 MB/s, màn hình ≤ 1080p nén thẳng ảnh chụp (bỏ vẽ lại bilinear làm nhòe); trình chiếu 0.6–0.85 (ngưỡng 100/200 KB), ngân sách 2,5 MB/s trong LAN và 1 MB/s khi có máy khác mạng (main process trả số máy gửi thẳng). Kiểm thử Electron thật: chữ 14px nhận được nét; LAN 14/14 (18–20 fps); máy khác mạng nguồn thường 13/13 (19,8 fps); cả màn hình chữ dày đổi 25 lần/giây qua mạng khác ~3 fps (đánh đổi có chủ ý để chữ nét, không nghẽn Tailscale). Agent 627, Admin 274 test. Chưa đo trên máy Vũ.
> - **27/11 – Cửa sổ Điều khiển rõ nét hơn:** khung luôn bị co vừa cửa sổ (1920 → ~1400 điểm ảnh) làm chữ nhỏ nhòe, màn hình lớn thì bị phóng to. Sửa `RemoteDesktopModal`: chế độ Vừa khung không phóng to quá độ phân giải thật; nút mới **"1:1 nét nhất"** hiện đúng từng điểm ảnh (theo devicePixelRatio) + thanh cuộn, click vẫn đúng tọa độ, ghi nhớ lựa chọn (localStorage). Kiểm thử giao diện thật với máy trạm gửi khung 1920×1080 chữ 14px: 9/9 (click ô góc dưới phải sau khi cuộn → máy nhận x=0.9375, y=0.9306 đúng). Admin 274 test.
> - **27/11 – Tắt Agent dễ dàng (v1.8.6):** chạy bằng `run_agent.bat` trước đây menu khay chỉ có "Thông tin" (chế độ phòng lab) → phải dùng Task Manager / lệnh. Thêm tham số `--app-mode` (`CommandLineOptions`), `run_agent.bat` luôn truyền → khay có "Thoát Hybrid LabMaster" (mờ khi đang khóa / thi / trình chiếu); chữ hướng dẫn trong script đổi theo. Bản cài phòng lab (`install_agent.bat`) không đổi – sinh viên vẫn không tự tắt được. Kiểm: chạy thử DRYRUN (build + in lệnh có --app-mode, không khởi động Agent), Agent 630 test.
> - **27/11 – Giảm độ trễ Điều khiển từ xa (v1.8.7):** máy Vũ cùng mạng LAN (172.26.x.x) vẫn thấy lag vì mọi khung hình được đẩy vào hàng đợi WebSocket của Admin (tới 4 MB/phiên) – Wi-Fi chậm hơn luồng hình 1080p → khung xếp hàng → hình trễ 1–2 s. Sửa: Admin gửi `/app/remote/{id}/ack` mỗi khung nhận được (cửa sổ Điều khiển + nguồn trình chiếu màn hình máy này); Server `RemoteFrameFlow` cho tối đa 2 khung trên đường, khung đến lúc đầy bị bỏ (luôn thấy hình mới nhất), mất ack > 1 s thì mở lại, Admin cũ không ack → như cũ. Đo thật (máy trạm 20 khung/giây ~280 KB, người xem chậm 120 ms/khung): cũ trễ trung vị 1551 ms → mới 416 ms. Server 232, Admin 274 test; cửa sổ Điều khiển giao diện thật 9/9.
> - **28/11 – Kiểm tra phân quyền giảng viên / quản trị toàn hệ thống:** bài mới gọi MỌI API (theo docs/03: ADMIN / ROOM / ANY) bằng giảng viên ở phòng được giao, giảng viên ở phòng KHÔNG được giao và quản trị viên, trên 2 phòng tạm (không đụng phòng thật) + kênh realtime STOMP + giao diện: 83/83 (20 API chỉ quản trị: giảng viên 403, quản trị dùng được; 37 thao tác theo phòng: phòng được giao dùng được, phòng khác 403 – kể cả lệnh nhiều máy lẫn 1 máy phòng khác; 9 lọc dữ liệu: phòng / bài kiểm tra (roomId phòng khác → []) / hẹn giờ / lịch sử lệnh / lớp học chỉ của mình; realtime: không nhận sự kiện / không SUBSCRIBE / không gửi chuột-phím tới phòng khác; giao diện: không có Quản trị, Nhật ký hoạt động, Khởi động lại / Tắt máy (thẻ, menu, thanh nhiều máy, Tổng quan, hẹn giờ), #/admin #/audit bị đưa về Tổng quan). Thêm 7/7: giảng viên không có nút Kết thúc tiến trình, không sửa ngưỡng cảnh báo, Môi trường sử dụng chỉ xem. Không tìm thấy lỗi phân quyền. Chạy lại một ngày vận hành 145/145, từng nút thẻ máy 48/48 (khi chạy ngay sau bài một ngày vận hành trong cùng Chrome headless, 3 mục điều khiển đỏ do ô gợi ý thanh địa chỉ của Chrome giữ focus – sự kiện chuột/phím giả lập không vào trang; trình duyệt mới đạt 48/48 hai lần).
> - **28/11 – Sửa "Phiên đăng nhập đã hết hạn" khi Trình chiếu màn hình máy này / Điều khiển:** Admin App mới gửi `/app/remote/{id}/ack` nhưng Server đang chạy là bản 26/11 (chưa có /ack) → Server trả STOMP ERROR, Admin kết nối lại rồi gửi tiếp → bị coi là lỗi xác thực → đăng xuất. Sửa: `classifyStompError` nhận ra lỗi /ack → `realtime.ackFrame` tự tắt ack, để stompjs kết nối lại, KHÔNG đăng xuất. Kiểm thật Admin mới + bản sao jar Server 26/11: xem hình 8 s vẫn đăng nhập, 1:1 + click đúng tọa độ. Admin 275 test.
> - **28/11 – Trình chiếu tới máy Vũ trễ / giật (v1.8.8):** máy Vũ nối qua Tailscale nhưng đi vòng máy chủ trung gian Singapore (relay "sin", 100–160 ms, băng thông hạn chế) → gửi ~8 Mbps cố định làm gói xếp hàng / rơi. Thêm bộ tự điều tiết theo phản hồi máy nhận (`lib/broadcastRate.ts`, AIMD: mất gói > 3 % hoặc nhận < 60 % → giảm 40 %; tốt → tăng 15 %) + tự hạ 1080p → 720p khi ngân sách < 700 KB/s. Kiểm thật Electron + máy xa báo mất gói 25 %: 1024 → 614 → 369 → 221 → 150 KB/s, khung 1280×720; báo tốt lại → tăng dần về 1024 KB/s, 1920×1080; 895 khung, 0 lỗi (16/16). Trình chiếu LAN 14/14. Admin 282 test.
> - **28/11 – Thi nghiêm ngặt (v1.8.9, docs/04 Mục 3a):** (1) đang thi đóng mọi ứng dụng có cửa sổ (UltraViewer, TeamViewer, AnyDesk, Zalo, trình duyệt…) trừ hệ thống / bộ gõ / cửa sổ lệnh cha; (2) cửa sổ đề `WDA_MONITOR` – mọi phần mềm chụp / chia sẻ chỉ thấy màu đen, Admin thấy khung "Đang làm bài kiểm tra", chặn Print Screen; (3) chặn mọi phím / chuột "tiêm" (điều khiển từ xa), màn hình câu hỏi khóa toàn bộ bàn phím (chỉ chuột), màn hình nhập mã + họ tên vẫn gõ được; (4) phiên Remote Desktop → không hiện đề, báo như máy ảo; (5) rút mạng thoát Kiosk → kết nối lại Server ghi "Kết nối lại sau N giây – máy đã RỜI bài thi" + còi. Agent 650, Server 232 test; kiểm thật rút mạng 20 s → 5/5. Chưa thử trên Agent thật (cửa sổ bài thi, chặn chụp, đóng ứng dụng).
> - **28/11 – Thi nghiêm ngặt: chặn công cụ chạy ngầm:** khóa tiến trình khi thi mở rộng từ "ứng dụng có cửa sổ" sang MỌI tiến trình trong phiên người dùng (chạy ngầm, đổi tên cũng bị tắt; tiến trình mở mới trong giờ thi bị tắt trong ≤ 2 s) trừ hệ thống / Agent / bộ gõ / cửa sổ lệnh cha. Vi phạm mới `TOOL_BLOCKED` "Dùng công cụ trái phép" (gộp các tiến trình tắt lúc phát đề thành 1 vi phạm; mở mới / không tắt được → báo ngay) – thêm vào enum Server, `db/init.sql`, migration `db/migrations/v1_8_9_tool_blocked.sql` (đã chạy trên CSDL máy dev), Admin App nhãn + Tổng quan. Kiểm thật: 2 cảnh báo TOOL_BLOCKED tới giảng viên, lưu bảng vi phạm, trang bài kiểm tra hiện nhãn (5/5); rút mạng 5/5. Agent 659, Server 232, Admin 282 test.
> - **28/11 – Bài kiểm tra chuyên sâu (v1.9, docs/02 Mục 4–5, docs/01 START/SUBMIT, docs/03 Mục 4.7, docs/05 Mục 5):** 4 loại câu `SINGLE` / `MULTIPLE` (đúng và đủ mới có điểm) / `TRUE_FALSE` (không xáo) / `SHORT` (so khớp sau chuẩn hóa, nhiều đáp án chấp nhận); `points` trọng số (điểm = đạt × 10 / tối đa); `image` data URL ≤ 512 KB; `pickCount` ngân hàng câu hỏi (tập câu tất định theo máy, kết nối lại vẫn đúng tập, chấm trên đúng tập). Agent: hiện theo loại (radio / ô chọn / ô nhập / ảnh), đề có câu trả lời ngắn thì không khóa bàn phím ở màn hình câu hỏi. Admin: tóm tắt đề + "Đề mẫu nâng cao", tab **Phân tích** (thẻ tổng quan, phổ điểm, độ khó từng câu + phân bố lựa chọn / đáp án sai phổ biến, ma trận đáp án), **Xuất Excel chi tiết** 3 sheet. API mới `GET /exams/{id}/analytics`. Đề cũ chạy y nguyên. Kiểm thật Server + máy giả lập 37/37, giao diện 18/18. Agent 693, Server 245 (+4 test CSDL bỏ qua), Admin 307 test. Chưa thử kiosk trên Agent thật.
> - **03/12 – Đào sâu đợt 3: Báo cáo + Kiểm soát ứng dụng (v1.13, docs/02 bảng 28–29, docs/03 Mục 18, docs/05 Mục 13, docs/06 Mục 11; không opcode mới):** lớp học có tab **Chuyên cần** (ma trận người × buổi, màu theo trạng thái, sửa ô → "Vắng có phép"…, cột tổng + tỉ lệ + "Cần chú ý" khi ≥ 3 buổi và vắng ≥ 3 hoặc tỉ lệ < 80 %, lọc, hồ sơ từng người: lịch sử buổi, điểm bài kiểm tra, bài tập đã nộp; xuất Excel) và tab **Thống kê** (biểu đồ SVG: tỉ lệ chuyên cần theo buổi với ngưỡng 80 %, điểm TB từng bài, sự kiện theo buổi); ghi đè chuyên cần áp cả vào báo cáo cuối buổi; báo cáo buổi có tab **Ứng dụng** (thời gian dùng từng ứng dụng cả phòng + từng máy, nhãn "Bị chặn") + thẻ "Ứng dụng dùng nhiều" + sheet Excel; **Kiểm soát ứng dụng**: mẫu soạn sẵn (Lập trình / Trình duyệt / Văn phòng / Mạng xã hội – game) + **ngoại lệ theo máy** (miễn hoàn toàn / cho phép thêm) – Server gửi mỗi máy chính sách hiệu lực của nó, huy hiệu "Ngoại lệ" trên thẻ máy. Sửa khi kiểm thử: ghi chú ngoại lệ Admin cho 200 ký tự nhưng CSDL 100 → thống nhất 100; cột ma trận nhiều buổi cùng ngày thêm giờ. Migration `db/migrations/v1_13_reports.sql` (đã chạy). Kiểm thật: giao thức 26/26, giao diện 12/12. Server 362, Admin 463 test (Agent không đổi – đã hỗ trợ WHITELIST từ v1.6).
> - **03/12 – Tách nghiệp vụ Admin / Giảng viên (v1.14, ADR-018, docs/03 quyền `TEACHING`, docs/05, docs/06 Mục 12, docs/07 §6.2):** Admin = quản trị toàn hệ thống (tài khoản, phòng, máy, cảnh báo, lịch vận hành, nhật ký, hỗ trợ kỹ thuật) + trang mới **Giám sát đào tạo** (`/training`, chỉ xem mọi phòng / mọi giảng viên: phiên làm việc, bài kiểm tra, bài tập, lớp; trang chi tiết ở "Chế độ giám sát – chỉ xem", vẫn xuất Excel/PDF/zip). Server chặn Admin (403 "Quản trị viên chỉ giám sát – thao tác giảng dạy do giảng viên thực hiện") ở 31 thao tác giảng dạy + lịch START/END_EXAM, START/END_SESSION, FOCUS_ON/OFF; Admin vẫn đọc mọi thứ, dừng khẩn trình chiếu, xóa lịch. Trang giám sát của Admin bỏ Kiểm soát ứng dụng / hội thoại / trình chiếu, giữ Điều khiển, Tiến trình, Khóa, Bật/Tắt máy, Nhật ký chặn. Kiểm thật 43/43. Server 371, Admin 478 test.
> - **05/12 – Chống gian lận: điểm rủi ro + ảnh bằng chứng + xem xét (v1.15, opcode `0x0025 VIOLATION_EVIDENCE`, `0x0026 CAPTURE_EVIDENCE`; docs/01, 02 bảng 30–31, 03 Mục 19, 04 Mục 18, 05 Mục 14, 06 Mục 13):** mỗi vi phạm trong giờ thi Agent tự chụp màn hình làm bằng chứng (vùng bài thi bị che đen, kèm tiến trình + tiêu đề cửa sổ chen lên; giới hạn 1 ảnh/loại/20 s, 40 ảnh/phiên; mất mạng giữ 5 ảnh mới nhất); điểm rủi ro 0–100 theo trọng số (máy ảo 40, thêm màn hình 25, USB 25, công cụ cấm 20, mất kết nối 10, rời cửa sổ 10; lần 2 +50 %, từ lần 3 tối đa gấp đôi; quét lúc phát đề không tính) → mức Thấp/Trung bình/Cao; tab **Giám sát gian lận** (bảng xếp theo rủi ro, cập nhật trực tiếp, ngăn chi tiết với dòng thời gian "Phút mm:ss", ảnh thu nhỏ + trình xem ảnh, Xác nhận / Bỏ qua (báo nhầm), kết luận Không vi phạm / Cảnh cáo / Gian lận + hủy điểm, Chụp màn hình ngay / tất cả máy); bảng điểm + Excel thêm Điểm rủi ro, Mức, Kết luận, Điểm sau xử lý, sheet "Gian lận"; thẻ máy hiện "Rủi ro cao/TB"; admin chỉ xem. Sửa khi kiểm thử: 1 lần mất kết nối bị tính 2 lần → chỉ tính 1; chi tiết rời cửa sổ tiếng Việt kèm tên chương trình; nền trình xem ảnh tối hẳn. Migration `db/migrations/v1_15_integrity.sql` (đã chạy). Kiểm thật: giao thức 48/48, giao diện 22/22, hồi quy bài thi 5/5, 5/5, 37/37, 18/18, phân quyền 43/43. Server 400, Agent 940, Admin 496 test.
> - **05/12 – Bài tập Java: chấm tự động + phân tích độ giống (v1.16, không opcode mới; docs/02 bảng 32–33, 03 Mục 20, 05 Mục 15, 06 Mục 14, ADR-019):** cấu hình chấm cho bài tập (thang điểm, thời gian mỗi test, cách so sánh Theo dòng / Theo từ / Chính xác, danh sách test có ẩn/điểm); **tự chấm khi thu bài** bằng javac/java thật trên Server (hàng đợi 2 luồng, thư mục tạm xóa sau khi chấm, tự tìm lớp main kể cả trong package; kết quả Đạt / Sai kết quả / Quá thời gian / Lỗi khi chạy / Lỗi biên dịch / Không có mã nguồn); **Chạy lời giải mẫu** để điền kết quả mong đợi; tab **Chấm điểm** (thống kê, bảng điểm cập nhật trực tiếp, ngăn chi tiết từng test với dữ liệu vào / mong đợi / thực tế tô dòng khác, sửa điểm tay + ghi chú, Chấm lại); cột Điểm ở bảng từng máy và DanhSach.csv. Tab **Độ giống**: chỉ là gợi ý – bỏ code mẫu của đề, bỏ bài quá ngắn, so với **mức giống chung của cả lớp** (bài đơn giản cả lớp viết giống nhau → chỉ "Giống ở mức thường gặp", không ai bị đưa lên), dấu hiệu mạnh là trùng chú thích / tên / chuỗi hiếm (từ 4 bài trở lên); màn so sánh 2 cột tô đoạn giống; giảng viên tự kết luận Không chép (giống do đề) / Nghi chép, không tự trừ điểm; admin chỉ xem. Sửa khi kiểm thử: cột trạng thái điểm VARCHAR(12) không chứa được `COMPILE_ERROR` → VARCHAR(16) (migration có ALTER idempotent); màn so sánh tô cả dòng code mẫu nằm giữa đoạn giống → tách đoạn; font code biến `<=`/`!=` thành ký hiệu ≤/≠ → tắt ligature cho mọi chữ đơn cách. Migration `db/migrations/v1_16_grading.sql` (đã chạy). Kiểm thật: giao thức 79/79, giao diện 36/36, hồi quy bài tập 34/34, 18/18, phân quyền 43/43. Server 443, Admin 525 test. **Lưu ý:** code sinh viên chạy với quyền tài khoản chạy Server (chỉ giới hạn thời gian/bộ nhớ/đầu ra) – chỉ dùng trong phòng lab.
> - **05/12 – Ngân hàng câu hỏi + ma trận đề + mã đề theo chỗ ngồi (v1.17, không opcode mới, Agent không đổi; docs/02 bảng 34–35, 03 Mục 21, 05 Mục 16, 06 Mục 15, ADR-020):** trang **Ngân hàng câu hỏi** – kho riêng của từng giảng viên, bật "Dùng chung" từng câu để giảng viên khác dùng khi tạo đề (chỉ người tạo sửa/xóa; admin chỉ xem); chủ đề + độ khó Dễ/Trung bình/Khó; soạn câu trên giao diện (4 loại, ảnh, xem trước như sinh viên thấy), chống trùng, tìm/lọc, thao tác hàng loạt, nhập từ file đề JSON hoặc **Excel theo mẫu** (xem trước từng dòng), xuất Excel. **Tạo ca thi từ ma trận** (chủ đề × độ khó × số câu × điểm/câu, hiện "Kho có N câu"): mọi máy cùng số câu Dễ/TB/Khó mỗi chủ đề; 2 cách phát – **mỗi máy 1 đề ngẫu nhiên** hoặc **K mã đề (101…) xếp theo sơ đồ chỗ ngồi** (K ≥ 4: 8 máy xung quanh kể cả chéo đều khác mã; máy chưa xếp chỗ nhận mã ít máy nhất; mã đã gán không đổi khi đổi chỗ / kết nối lại; tiêu đề trên máy "· Mã đề 102"). Chi tiết ca thi: thẻ Đề thi (nguồn, ma trận), tab **Mã đề** (sơ đồ tô màu, Xem đề từng mã có đáp án đúng thứ tự máy thấy), Xem đề của từng máy, cột Mã đề ở bảng điểm/CSV/Excel, phân tích **So sánh giữa các mã đề** (cảnh báo chênh ≥ 1,5 điểm) + **Theo chủ đề**. **Độ khó thực tế** tự cập nhật sau mỗi ca (tỉ lệ đúng, số lượt, cảnh báo "Gắn Dễ nhưng thực tế Khó"). Đề cũ chạy y hệt (test chốt kết quả xáo đề v1.16). Sửa khi kiểm thử: nhập file đề JSON (không có độ khó) báo lỗi mọi dòng → tự chọn sẵn "Trung bình"; dòng nhập lỗi không hiện nội dung câu → hiện; bảng ngân hàng cuộn ngang che nút Sửa/Xóa ở 1440 px → gộp loại câu + người tạo vào dòng phụ; bảng điểm ca thi gãy tên 3 dòng → gộp Họ tên + mã người dùng, không xuống dòng. Migration `db/migrations/v1_17_question_bank.sql` (đã chạy). Kiểm thật: giao thức 79/79, giao diện 34/34; hồi quy bài thi 5/5, 5/5, 37/37, 18/18, chống gian lận 48/48, 22/22, phân quyền 43/43, 86/86, quét mọi trang không lỗi JS. Server 478, Admin 553 test.
> - **06/12 – Việc nhỏ + Điều khiển từ xa thích ứng mạng (v1.18, opcode mới `0x001C REMOTE_QUALITY`; docs/01 Mục 3, 03 4.2/15.2/Mục 6/17.4, 04 Mục 5.3, 05 Mục 17, 06 Mục 16–17, ADR-021):** **Việc nhỏ:** (1) Server trả `createdByUsername` cho bài kiểm tra / bài tập → "Giám sát đào tạo" hiện đúng người tạo, trang chi tiết thêm "· Tạo bởi …"; (2) buổi trống (đã kết thúc, 0 người có mặt / tham gia) mặc định ẩn ở trang Buổi học + Giám sát đào tạo, nút "Hiện/Ẩn N buổi trống" (nhớ lựa chọn), dòng mờ + nhãn "Trống", ô "7 ngày qua" và dòng thời gian máy bỏ buổi trống; (3) ô chọn phòng mới có tìm kiếm (từ 6 phòng; không phân biệt dấu; khớp tên / dải IP / mô tả / giảng viên; phím ↑↓ Enter Esc) ở thanh bên và bộ lọc Giám sát đào tạo. **Điều khiển từ xa thích ứng mạng:** 5 mức (1920×1080 q70–85 20 fps → 800×450 q40–55 10 fps); Server đo độ trễ khứ hồi theo ack từng khung, mạng chậm (xếp hàng ≥ 150 ms) tự hạ 1 mức, khỏe lại tự nâng (3 cửa sổ 2 s tốt, 8 nếu vừa hạ); Agent tự hạn thêm theo thời gian ghi socket; cửa sổ in-flight theo băng thông × độ trễ đo được (VPN trễ cao → 4 khung, mạng chậm băng thông giữ 2). Admin: huy hiệu "~N ms" (xanh/vàng/đỏ, tooltip chi tiết), ô "Chất lượng" Tự động / Nét nhất / Cân bằng / Tiết kiệm băng thông (nhớ lựa chọn), chip "Tự giảm còn 1280×720" / "Máy trạm bản cũ". Tương thích: Agent cũ bỏ qua opcode lạ (chỉ giảm số khung); Admin cũ không ack → không đổi mức; Server cũ → cửa sổ như v1.17. Sửa khi kiểm thử: cửa sổ in-flight dùng fps mục tiêu 20 → mạng chậm băng thông bị nới 4 khung, độ trễ 1,1 s (test d17) → dùng fps đo được, còn ~0,8 s; chip "Máy trạm bản cũ" hiện cả vài giây đầu phiên → chỉ sau ≥ 4 s Agent im lặng; thanh trên cửa sổ Điều khiển gãy chữ 2–3 dòng ở 1440 px → không xuống dòng, nút phụ chỉ còn biểu tượng dưới 2xl. Kiểm thật: việc nhỏ 44/44, thích ứng giao thức 27/27 (LAN giữ nét nhất; 1,5 MB/s tự hạ 0→2–3, 4→13 khung/giây, trễ 722→24–42 ms; khỏe lại về mức 0; VPN 150 ms cửa sổ 4 không hạ mức), giao diện 23/23; hồi quy toàn bộ 37 bài đạt (riêng d32 5/6 như cũ – cần jar Server v1.11). Server 511, Agent 1034, Admin 581 test. **Cần build lại Agent** cho máy trạm (Agent cũ vẫn chạy được).
> - **07/12 – Mở web / chương trình, Gửi file, Đăng xuất Windows (v1.19, opcode mới `0x003A LAUNCH`, `0x003B LAUNCH_RESULT`, `0x003C FILE_PUSH`, `0x003D FILE_STATUS`, `0x003E LOGOFF`; docs/01, 03 Mục 22, 04 Mục 19, 06 Mục 18):** **Mở web / chương trình** trên các máy đã chọn (URL chỉ http/https; chương trình kiểu Win+R ≤ 260 ký tự, tham số ≤ 500, có mẫu soạn sẵn), bảng kết quả từng máy Đã mở / Lỗi (lý do tiếng Việt) / Chưa phản hồi (sau 20 s). **Gửi file** tối đa 50 MB: Admin tải lên Server (thanh tiến độ), Server báo máy trạm qua TCP, Agent tự tải về qua HTTP có token HMAC theo từng máy, kiểm SHA-256, lưu `Desktop\TaiLieu` không ghi đè ("tên (2).ext"), hiện thông báo "Đã nhận file"; Server giữ file 24 giờ. **Đăng xuất Windows** dùng chung luồng lệnh nguồn (chỉ ADMIN, đếm ngược, hủy được, sự kiện POWER_SCHEDULED/CANCELLED). Mở web / gửi file: quản trị viên + giảng viên được phân phòng; máy offline / đang thi bị bỏ qua (Agent cũng từ chối khi đang mở Kiosk thi). Lịch sử lệnh thêm LAUNCH / SEND_FILE / LOGOFF. Sửa khi kiểm thử: Server bỏ mất LAUNCH_RESULT khi máy trả lời trước lúc lưu phiên → đăng ký phiên trước khi gửi; Admin kẹt "Đang chờ…" khi kết quả về trước lúc hộp thoại đăng ký nhận → bộ đệm sự kiện 60 s + phát lại. Kiểm thật (jar thật + 6 máy giả lập + giao diện thật): 47/47; hồi quy d15 48/48, d7 25/27 (2 lỗi Bật máy cũ do bài test). Server 523, Agent 1072, Admin 590 test. Chưa làm: chuyển hình điều khiển từ xa sang H.264 (lớn, rủi ro, chưa cần). **Cần build lại Agent** cho máy trạm; cần thử trên máy thật: mở chương trình, đăng xuất, lưu file vào Desktop.
> - **08/12 – Đào sâu v1.19 (không opcode mới; docs/03 bảng lệnh, 04 Mục 19, 06 Mục 18):** (1) **Giảng viên được Đăng xuất Windows** máy trong phòng mình (menu thẻ, thanh chọn, trang chi tiết máy) và hủy lệnh đăng xuất; khởi động lại / tắt máy vẫn chỉ quản trị viên; máy đang chờ khởi động lại / tắt do quản trị viên đặt → giảng viên không đè / hủy được (403 cả yêu cầu, giao diện khóa mục kèm lý do); giảng viên không gửi CANCEL_POWER khi máy không có lệnh chờ. (2) **Gửi nhiều file một lần** (tối đa 10, mỗi file ≤ 50 MB, chọn nhiều lần, bỏ trùng, bỏ từng file, tải lên lần lượt có tiến độ "2/3 · 45%", bảng kết quả gộp "đã nhận đủ · 3 file" / "Đã nhận 1/3 file"); máy sinh viên gộp các file đến liền nhau vào 1 thông báo "Đã nhận 3 file: …". (3) **Lệnh mở hay dùng**: tự nhớ 6 lệnh gần đây theo tài khoản, ★ ghim tối đa 12, X xóa, bấm để điền lại. (4) Trang chi tiết máy thêm nút Mở web / CT, Gửi file, Đăng xuất. Sửa khi kiểm thử: chọn file lần 2 không thêm được (đọc FileList "sống" sau khi đã xóa ô chọn) → chép danh sách ngay; giảng viên gửi được CANCEL_POWER tới máy không có lệnh chờ → chặn. Kiểm thật: v1.19+ 41/41, v1.19 47/47, phân quyền d18 86/86, d36 43/43, d19 7/7, d15 48/48. Server 525, Agent 1073, Admin 595 test. **Cần build lại Agent** (thông báo gộp nhiều file).
> - **08/12 – Hoàn thiện đóng gói (Task 6.1):** `scripts\build_release.bat` (đóng gói riêng được: `agent | server | admin`) sinh `release\` gồm 4 thư mục, mỗi thư mục có `HUONG_DAN.txt`: **Server** tự đủ (jar + `start_server.bat` đọc `.env` cạnh jar qua `--spring.config.import`, tự tạo `.env` từ `.env.example`, kiểm Java; `setup_db_local.bat` + `db\init.sql` + migrations; tường lửa) – không cần mã nguồn / Maven; **Agent / AgentApp** 1 file `LabAgent.exe` self-contained, bỏ file gỡ lỗi `.pdb` / thư viện rời (bản cũ trong `release\Agent` là bản cần cài .NET); **AdminApp** `AdminApp-Setup.exe` (kèm âm thanh cảnh báo, đề mẫu). Sửa khi kiểm thử: electron-builder **không đóng gói được Admin App** trên Windows chưa bật Developer Mode (winCodeSign cần quyền tạo symlink) → `win.signAndEditExecutable = false` (ký số ngoài phạm vi); `call mvnw.cmd` không chạy khi Windows bật `NoDefaultCurrentDirectoryInExePath` → `call .\mvnw.cmd` (cả `run_server.bat`); bỏ `clean` để không lỗi khi Server đang giữ file jar; `setup_db_local.bat` chạy được cả ở `scripts\` và `release\Server\`; README Mục 6 viết lại, sửa đường dẫn hỏng `scripts\run_agent.bat`. Kiểm thật: build đủ 4 phần trên bản sao (Agent 140 MB, Server 52 MB, AdminApp 86 MB); `start_server.bat` trong thư mục phát hành chạy jar thật, đọc đúng cổng từ `.env`, đăng nhập 200; gói Admin có đủ main / preload / giao diện / âm thanh / đề mẫu, đường dẫn tương đối + HashRouter cho file://. Chưa thử: cài AdminApp-Setup.exe và install_agent.bat trên máy sạch (phòng lab).
> - **10/12 – Đo tài nguyên chính xác + Rà soát thuật toán + Tài liệu thuật toán (không opcode mới; docs/01 §7, 03 bảng /ack, 04 §1a/§5.3/§6, 05, 06, **docs/10_THUAT_TOAN.md** mới):** CPU dùng `% Processor Utility` (khớp Task Manager, trước thấp hơn 20–40 % khi turbo); RAM / ổ đĩa đã đúng (ổ đĩa = % dung lượng, không phải độ bận). Discovery xếp hạng câu trả lời (card thật > card ảo > loopback, chờ 300 ms) + MAC ưu tiên card vật lý (trước lấy nhầm VMnet → WOL hỏng). Rà soát 3 phần: sửa 19 lỗi thuật toán (ack theo `seq` – RTT giả / 2 người xem; mốc rời bài thi = gói cuối; dọn phiên trong khóa phòng; hẹn giờ thi; ráp UDP 500 ms từ mảnh cuối + nhớ khung đã bỏ; Agent giữ mức chất lượng vừa hỏng 60 s; đọc gói lớn từng 64 KB không bị coi là chết; cắt chữ không vỡ emoji; trình chiếu không kẹt khi 1 khung > ngân sách; cuộn touchpad cộng dồn pixel; gửi bù vị trí chuột cuối; điện thoại: hình đơ A→B→A, nút trái bị giữ khi thêm ngón, chạm 350–450 ms, cắt UTF-16). Server 534, Agent 1112, Admin 601, Mobile 29 test; e2e điện thoại 58/58 + 35/35 + 13/13. **Cần**: khởi động lại Agent, thay jar Server (`labmaster-server.new.jar`), cài lại Admin.
> - **11/12 – Database dùng chung trên Neon + rà soát lỗi đợt 2:** chuyển toàn bộ `hybrid_labmaster` lên Neon (PG 18, Singapore; 35/35 bảng khớp số dòng), `.env` gốc + `release/Server/.env` trỏ Neon (cấu hình cũ giữ dạng ghi chú), Server phát hành chạy trên Neon. Sửa 18 lỗi chức năng (docs/10 §9 #20–#37): máy bị tạo trùng khi Agent đổi MAC card ảo → thật (nhận lại máy cũ), bậc ảnh thu nhỏ không giảm, trung bình điểm Java trộn thang, giới hạn thời gian tính cả JVM, khóa hẹn giờ mất đếm ngược sau thi, đáp án điền Unicode tổ hợp; Agent: đồng hồ đơn điệu cho bộ đếm thi, phím bổ trợ bị kẹt sau khóa, màn hình kích thước lẻ bị nhòe, vi phạm oan do tiến trình Windows; Admin: ảnh thu nhỏ cũ đè ảnh mới, tìm kiếm bỏ dấu, dữ liệu phiên trước sau đăng xuất; điện thoại: gõ lặp chữ, con trỏ giật, chọn/bỏ chọn theo bộ lọc, bộ lọc cảnh báo, tìm bỏ dấu. Server 543, Agent 1134, Admin 607, Mobile 35 test; e2e điện thoại 58/58 + 35/35 + 13/13.
> - **29/11 – Đào sâu đợt 2: Giám sát chuyên sâu + Điều khiển nâng cao (v1.12, docs/01 `0x0003` v1.12 + `0x0017`–`0x001B` + `0x00A0`, docs/02 bảng 26–27, docs/03 Mục 17, docs/04 Mục 17, docs/05 Mục 12, docs/06 Mục 10):** thẻ máy hiện **ứng dụng đang dùng** ("▶ VS Code · main.cpp") + **"Rảnh N phút"** (≥ 5 phút không chạm chuột/phím), lọc "Đang rảnh", tìm theo ứng dụng / tiêu đề; **USB có phân loại** (HID chỉ ghi lại; ổ USB / điện thoại / Bluetooth cảnh báo vàng; USB mạng đỏ; đang thi → vi phạm `USB_DEVICE`; Agent không có quyền chặn – chỉ phát hiện), thông báo + huy hiệu + tab "Thiết bị USB"; **dòng thời gian từng máy** (bảng `activity_events` + `app_usage`, giữ 30 ngày): thanh màu theo ứng dụng / rảnh, tóm tắt, danh sách sự kiện, theo hôm nay hoặc từng buổi; **Điều khiển**: chọn màn hình (máy nhiều màn hình), clipboard 2 chiều (chặn khi thi). Lỗi thật sửa khi kiểm thử: (1) `AppPolicyService` 2 constructor không `@Autowired` → **Server không khởi động được** (thêm `BeanConstructorRulesTest` quét mọi bean); (2) sự kiện USB / vi phạm chờ lô ghi 3 s → nay WARN/CRIT ghi ngay; (3) Admin cũ với Server cũ thiếu `/topic/remote/{id}/info` sẽ đóng cửa sổ Điều khiển → nay chỉ ẩn tính năng mới; (4) giao diện dòng thời gian: thẻ bị cắt chữ, "Hôm nay" vẽ từ 00:00 nên hoạt động thành vạch mảnh → tự thu khung. Giới hạn khung STOMP vào nâng 64 KB → 512 KB (clipboard). Migration `db/migrations/v1_12_activity.sql` (đã chạy). Kiểm thật: giao thức 23/23, giao diện 16/16. Server 346, Agent 908, Admin 435 test. Chưa thử trên máy thật: phát hiện USB (WMI), máy 2 màn hình, clipboard Electron.
> - **29/11 – Đào sâu đợt 1: Tin nhắn 2 chiều, Giơ tay, Chọn cửa sổ trình chiếu, Bút vẽ (v1.11, docs/01 `0x0037`–`0x0039`, docs/02 bảng 24–25, docs/03 Mục 16, docs/04 Mục 16, docs/05 Mục 11, docs/06 Mục 9):** sinh viên **Nhắn giảng viên / Trả lời** (khay hệ thống + nút Trả lời trên hộp tin) và **Giơ tay** (huy hiệu "Đang chờ hỗ trợ · thứ N"); mọi tin 2 chiều lưu bảng `messages` theo buổi; Admin: bảng **Cần hỗ trợ (n)** theo thứ tự + thời gian chờ (Điều khiển / Nhắn / Hạ tay / Hạ hết), huy hiệu ✋ N trên thẻ máy, ngăn **Tin nhắn** (cả phòng gom theo tin / từng máy, trả lời, tự đánh dấu đã đọc, âm báo), báo cáo buổi thẻ + tab **Hội thoại** + sheet Excel; tự hạ tay khi máy offline / hết buổi / vào thi, đồng bộ khi kết nối lại; chặn spam 1 tin / 2 s; **chọn nguồn trình chiếu** (màn hình hoặc 1 cửa sổ, giữ tỉ lệ, cửa sổ đóng → tự dừng); **bút vẽ** trên lớp trong suốt phủ màn hình (thanh công cụ ẩn khỏi hình phát). Lỗi thật sửa khi kiểm thử: khung hội thoại `useEffect` trả về Promise của `scrollIntoView` (Chromium mới) → ngăn Tin nhắn văng lỗi. Migration `db/migrations/v1_11_messages.sql` (đã chạy). Kiểm thật: giao thức 29/29, giao diện 15/15. Server 317, Agent 820, Admin 396 test. Chưa thử trên Electron / Agent thật: hộp chọn cửa sổ, bút vẽ, cửa sổ chat của Agent.
> - **28/11 – Phát & thu bài tập thực hành (v1.10, docs/01 `0x0090`–`0x0093`, docs/02 bảng 22–23, docs/03 Mục 15, docs/04 Mục 15, docs/05 Mục 10, docs/06 Mục 8):** giảng viên chọn thư mục / file .zip đề + thời gian → **Phát đề** → máy tải đề qua HTTP (token HMAC riêng từng máy, kiểm sha256) về `Desktop\BaiTap\<Tên bài>` (không ghi đè bài đang làm khi phát lại / gia hạn / kết nối lại), đồng hồ nhỏ luôn nổi; **hết giờ không tự thu** (máy báo đỏ, vẫn sửa được); **Thu bài** → máy nén thư mục (bỏ bin/obj/node_modules/.git…, ≤ 50 MB) và nộp; Thu lại (cả lớp / từng máy), Gia hạn, Kết thúc, Xóa; máy offline tự nhận đề / tự nộp khi kết nối lại; tải từng bài / tải tất cả (`[MaSV]_[HoTen]_[TenBai].zip` + `DanhSach.csv`). Migration `db/migrations/v1_10_workspaces.sql` (đã chạy trên CSDL máy dev). Kiểm thật: giao thức 34/34, giao diện 18/18. Server 299 (+4 test CSDL), Agent 775, Admin 342 test. Chưa thử Agent thật (đồng hồ, giải nén / nén thư mục trên Windows).
> - **28/11 – Kiểm thử toàn bộ + sửa lỗi:** chạy lại 18 bài kiểm thử thật (Server jar + máy giả lập + giao diện thật). Lỗi thật đã sửa: `RemoteFrameFlow` không đếm các khung gửi trước ack đầu tiên → trên Wi-Fi chậm đường luôn dư 3–4 khung (Điều khiển trễ ~1,3 s); nay đếm mọi khung → trễ 524 ms ở 1,5 MB/s (cách cũ 3,5 s và tăng dần), thêm test `framesSentBeforeFirstAck_areCounted_noPermanentExtraQueue`. Công cụ kiểm thử: mỗi bài dùng tab Chrome mới (tab cũ sau nhiều lần chuyển trang ngừng nhận chuột/phím CDP), dải số máy giả lập riêng mỗi bài, bài đo độ trễ dùng đường mạng giả giới hạn băng thông + máy trạm ở tiến trình riêng, bỏ kiểm tra mục "Môi trường sử dụng" đã gỡ.
> - **28/11 – Bỏ mục "Môi trường sử dụng" khỏi trang Cài đặt** (người dùng thấy chỉ đổi chữ, thừa): xóa `components/TerminologySettings.tsx`, giữ bộ chữ đang lưu "Chung" (GENERAL). Server / máy trạm vẫn đọc bộ chữ như cũ (API `/system/terminology`, opcode SET_TERMS giữ nguyên, không ai đổi nữa). Admin 282 test.

> **Đã tick** các task có toàn bộ AC kiểm chứng được trên máy dev. **Còn lại cần nghiệm thu trên máy phòng lab thật** (Agent thật, Wireshark, 2 màn hình, VM…) trước khi tick.

## 🚀 SPRINT 1: Core Networking & Fail-Safe (07/11 – 11/11) — `tasks/sprint_1_core_networking/`
- [x] **1.1** Database & JPA – `db/init.sql`, 8 Entity, `ddl-auto=validate`
- [ ] **1.2** Java TCP Server & Packet Codec – Test Vectors 1–7 *(các AC sau đã đạt: 7 vector, Vector 6 đóng kết nối, `SERVER_FULL` < 1s. AC "gửi Vector 1 trước handshake nhận PONG" mâu thuẫn với luật handshake bắt buộc của 1.3: Server đóng kết nối. Cần Vũ xác nhận bỏ AC này.)*
- [x] **1.3** Server Handshake, đăng ký máy, phát hiện Offline
- [ ] **1.4** C# Agent khung WinForms .NET 8, TCP Client, PING 3s, Reconnect
- [ ] **1.5** Lock Screen + Fail-Safe Watchdog 15s + khôi phục trạng thái
- [ ] **QA (Vũ):** TC02 (đầy đủ); TC01, TC03(a), TC04 – **lần 1, một phần** (log Server + DB, Agent `--test-lock`; xem `docs/08` Mục 2)

## 🚀 SPRINT 2: Auth, Monitoring & Dashboard (12/11 – 16/11) — `tasks/sprint_2_metrics_monitoring/`
- [x] **2.1** Spring Security + JWT + phân quyền + định dạng lỗi
- [ ] **2.2** Agent thu thập CPU/RAM/Disk (2s) + specs phần cứng
- [x] **2.3** WebSocket STOMP relay + Rooms API + lưu metrics lấy mẫu 30s
- [ ] **2.4** Electron khung + Login + Dashboard Card Grid
- [ ] **2.5** Lệnh Khóa/Mở/Reboot/Shutdown + Task Manager từ xa + Audit log
- [ ] **QA (Vũ):** TC01 & TC03 (lần 2 – đầy đủ trên Dashboard), TC05, TC11, TC12 (lần 1), TC13, TC17 (mock 50 máy + SERVER_FULL)

## 🚀 SPRINT 3: Remote Desktop 1-1 (17/11 – 19/11) — `tasks/sprint_3_remote_desktop/`
- [ ] **3.1** Agent chụp màn hình JPEG 1280×720, 15 fps (`0x0012`)
- [ ] **3.2** Server relay Base64 qua STOMP + Admin Canvas viewer
- [ ] **3.3** Chuột/phím từ Canvas → Agent `SendInput` (`0x0013`)
- [ ] **QA (Vũ):** TC06

## 🚀 SPRINT 4: UDP Multicast Broadcast (20/11 – 22/11) — `tasks/sprint_4_multicast_broadcast/`
- [ ] **4.1** Electron bắt màn hình + chia chunk + phát Multicast + REST/opcode báo Agent
- [ ] **4.2** Agent nhận Multicast, ráp frame, hiển thị Fullscreen
- [ ] **QA (Vũ):** TC07 + Benchmark 1

## 🚀 SPRINT 5: Exam Kiosk Mode & Anti-cheat (23/11 – 27/11) — `tasks/sprint_5_exam_kiosk_mode/`
- [ ] **5.1** Server quản lý ca thi, phát đề Zero-Knowledge, chấm điểm, khôi phục ca thi *(mọi AC đã đạt bằng test và mock; mock không cảnh báo `correctAnswer`. Chỉ còn quan sát gói `0x0020` bằng Wireshark – TC14.)*
- [ ] **5.2** Win32 Low-Level Keyboard Hook
- [ ] **5.3** Anti-VM + giám sát đa màn hình
- [ ] **5.4** Kiosk Exam Form + nộp bài / tự nộp
- [ ] **5.5** Admin UI ca thi + còi báo động + bảng điểm realtime
- [ ] **QA (Vũ):** TC04 (lần 2 – đầy đủ: khóa từ Dashboard, hook, Kiosk, tự khóa lại sau khi Server bật lại), TC08, TC09, TC10, TC12 (lần 2 – bỏ qua máy IN_EXAM), TC14, TC15, TC16

## 🚀 SPRINT 6: Release, Acceptance & Report (28/11 – 30/11) — `tasks/sprint_6_release/`
- [ ] **6.1** Đóng gói `LabAgent.exe`, `AdminApp-Setup.exe`, Server JAR + script cài đặt/firewall *(08/12: `build_release.bat` đóng gói đủ 4 thư mục và đã chạy thử đạt; `release\Server` tự chạy được không cần mã nguồn. Chỉ còn AC trên máy Windows sạch ở phòng lab: cài Agent → tài khoản thường tự chạy; cài AdminApp-Setup.exe.)*
- [ ] **6.2** Nghiệm thu TC01–TC17 trên bản đóng gói, Benchmark, Báo cáo Word (≥ 20 trang), Slide tiếng Anh
- [ ] **Nộp đồ án trước 01/12/2026**

## 🌐 SPRINT 7 (v1.4 – NICE TO HAVE): Triển khai khác mạng — `tasks/sprint_7_remote_network/`
> Không bắt buộc cho nghiệm thu chính. Có thể làm song song khi chưa có phòng lab: thử và demo với máy ở nhà khác qua mạng LAN ảo ZeroTier (`docs/09`, ADR-014).
- [ ] **7.1** Kiến thức mạng & thiết kế triển khai khác mạng – `docs/09` *(đã soạn 12/11, chờ Vũ duyệt)*
- [ ] **7.2** Công cụ chẩn đoán `check_connection.bat` + gói Agent gửi máy bạn *(script đã chạy thử trên máy dev; còn thử gói zip trên máy sạch)*
- [ ] **7.3** Nghiệm thu khác mạng TC18–TC21 qua ZeroTier (2 mạng Internet khác nhau)
- [ ] **QA (Vũ):** TC18, TC19, TC20 (đo), TC21

---

## 🎓 SPRINT 8 (v1.6 – NICE TO HAVE): Tiện ích lớp học — `tasks/sprint_8_classroom_plus/`
> 5 chức năng mở rộng chọn ngày 13/11/2026 (ADR-015 → ADR-017). Opcode mới `0x0060 APP_POLICY`, `0x0061 APP_BLOCKED` đã đăng ký ở `docs/01`.
>
> **13/11/2026 – Đã viết xong cả 3 phần + kiểm thử thật:**
> - DB: `db/migrations/v1_6.sql` (đã áp DB local) – 5 bảng mới (`schedules`, `class_sessions`, `attendance_records`, `app_policies`, `app_block_events`) + cột chỗ ngồi / `windows_user` → 16 bảng.
> - Test tự động: Server 188/188, Agent 464/464 (0 cảnh báo), Admin 192/192 + tsc sạch.
> - Kiểm thử thật (`scratchpad/live/v16live.cjs`): jar mới + 4 mock + STOMP thật + UI thật → 46/46 (1 lần chạy đầu sai do regex của chính bài test, đã sửa; UI đúng theo ảnh chụp). Gồm: điểm danh (đúng tài khoản Windows, Vắng/Có mặt, máy rớt 9 s bị trừ thời gian), sơ đồ (lưu/trùng ô 400/ngoài lưới 400/STOMP), chế độ tập trung (chuẩn hóa tên, `notepad++.exe`, gửi lại khi kết nối lại, APP_BLOCKED → DB + STOMP), showcase (máy nguồn không bị khóa, nhãn showcase), hẹn giờ (lịch tự chạy đúng giờ, tự tắt lịch 1 lần, GV tạo lịch Tắt máy 403, Chạy ngay), xuất `.xlsx` 6 sheet thật. Xuất Excel chạy được dưới CSP của bản đóng gói.
> - **Còn phải nghiệm thu trên máy thật (TC23–TC27):** Agent thật tắt ứng dụng / không tắt Explorer / Fail-safe tạm ngưng; nhãn showcase trên máy sinh viên; chiếu showcase qua Multicast thật (Electron); xuất PDF qua Electron; kéo thả bằng chuột.
- [ ] **8.1** Chiếu màn hình sinh viên cho cả lớp (Student Showcase)
- [ ] **8.2** Bản đồ phòng máy (sơ đồ chỗ ngồi + lớp phủ)
- [ ] **8.3** Hẹn giờ tự động
- [ ] **8.4** Điểm danh & báo cáo cuối buổi (Excel/PDF)
- [ ] **8.5** Kiểm soát ứng dụng – chặn ứng dụng
- [ ] **QA (Vũ):** TC23–TC27

---

## ✅ BẢNG NGHIỆM THU (Vũ điền)

| TC | Kết quả | Ngày | Bằng chứng / Ghi chú |
| :---: | :---: | :---: | :--- |
| TC01 | | | |
| TC02 | | | |
| TC03 | | | |
| TC04 | | | |
| TC05 | | | |
| TC06 | | | |
| TC07 | | | |
| TC08 | | | |
| TC09 | | | |
| TC10 | | | |
| TC11 | | | |
| TC12 | | | |
| TC13 | | | |
| TC14 | | | |
| TC15 | | | |
| TC16 | | | |
| TC17 | | | |
| TC18 *(v1.4)* | | | |
| TC19 *(v1.4)* | | | |
| TC20 *(v1.4, chỉ đo)* | | | |
| TC21 *(v1.4)* | | | |
| TC22 *(v1.5)* | | | |
| TC23 *(v1.6)* | | | |
| TC24 *(v1.6)* | | | |
| TC25 *(v1.6)* | | | |
| TC26 *(v1.6)* | | | |
| TC27 *(v1.6)* | | | |

---

## 🐛 BẢNG GHI NHẬN LỖI CỦA VŨ (TESTER BUGS LOG)
*(Vũ ghi lỗi theo mẫu để Tiến nhờ Claude Code sửa)*

| # | TC / Task | Mô tả lỗi & bước tái hiện | Mức độ | Trạng thái |
| :---: | :---: | :--- | :---: | :---: |
| - | - | *(Hiện chưa có lỗi)* | - | - |
