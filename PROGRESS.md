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
- [ ] **6.1** Đóng gói `LabAgent.exe`, `AdminApp-Setup.exe`, Server JAR + script cài đặt/firewall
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
