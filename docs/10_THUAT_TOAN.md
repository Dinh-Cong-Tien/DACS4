# 10 – CÁC THUẬT TOÁN CỦA HYBRID LABMASTER (công thức · mã giả · độ phức tạp)

> Tài liệu dùng cho báo cáo DACS4. Mỗi thuật toán ghi: **vị trí trong mã**, **công thức**, **mã giả**, **độ phức tạp** và
> **lý do chọn**. Các hằng số khớp mã nguồn tại phiên bản v1.19 (10/12/2026). Mục cuối (§9) liệt kê các lỗi thuật
> toán phát hiện trong đợt rà soát v1.19 và cách đã sửa (kèm test).
>
> Ký hiệu: `N` = số byte, `n` = số phần tử, `W×H` = kích thước ảnh, `clamp(x,a,b) = min(b, max(a, x))`.
> Đồng hồ: mọi phép đo thời gian ở Agent dùng đồng hồ **đơn điệu** (`Environment.TickCount64` / `Stopwatch`) – không bị
> ảnh hưởng khi Windows chỉnh giờ.

---

## MỤC LỤC

1. Đo tài nguyên máy trạm (CPU / RAM / ổ đĩa / thời gian rảnh)
2. Giao thức mạng: đóng khung TCP, nhịp tim, phát hiện mất kết nối, Fail-safe 15 s
3. Tìm máy chủ trên LAN (UDP Discovery + HMAC) và chọn card mạng / địa chỉ MAC
4. Trình chiếu màn hình: phát hiện thay đổi, chia gói UDP + FEC XOR, ráp gói, điều tiết băng thông
5. Điều khiển từ xa thích ứng mạng: chụp – nén – kiểm soát luồng – chọn mức chất lượng
6. Điều khiển bằng điện thoại: ánh xạ chạm, gia tốc con trỏ, máy trạng thái cử chỉ, bàn phím, double buffer
7. Thi trắc nghiệm: xáo trộn đề, chia mã đề theo chỗ ngồi, chấm điểm, thống kê sau thi
8. Chống gian lận và chấm bài lập trình: điểm rủi ro, chấm Java, độ tương đồng mã nguồn, cảnh báo tài nguyên
9. Kết quả rà soát thuật toán v1.19 (lỗi tìm thấy → đã sửa → test)

---

## 1. ĐO TÀI NGUYÊN MÁY TRẠM

Mã: `agent/LabAgent/Monitoring/MetricCollector.cs`, gửi gói `METRICS` mỗi 2 s (`docs/01`).

### 1.1. CPU – `% Processor Utility` (giống Task Manager)

Windows có hai bộ đếm hiệu năng:

| Bộ đếm | Công thức | Ý nghĩa |
|---|---|---|
| `Processor\% Processor Time` | `100 × (1 − t_idle / Δt)` | Tỉ lệ **thời gian** CPU bận, không tính tần số |
| `Processor Information\% Processor Utility` | `100 × (1 − t_idle / Δt) × f_thực / f_danh_định` | Tỉ lệ **công việc** – nhân thêm tần số thực tế (Turbo Boost > 100 % danh định, tiết kiệm điện < 100 %) |

Task Manager (Windows 10 1903 trở lên, Windows 11) hiển thị **Utility**. Máy i7-1255U khi đo thử: Time 33 %, Utility 45 %
– lệch vì CPU đang chạy turbo cao hơn tần số danh định. Agent dùng Utility để khớp Task Manager, và giới hạn trong
0–100 % (Utility có thể vượt 100 khi turbo).

```
CpuCounters = [("Processor Information","% Processor Utility"), ("Processor","% Processor Time")]
khởi tạo: với từng bộ đếm theo thứ tự: thử tạo + NextValue() (lần đầu luôn = 0 → bỏ); được thì dùng, lỗi thì thử bộ sau
mỗi 2 s: v = counter.NextValue()      // trung bình từ lần đọc trước (≈ 2 s)
         cpu = round(clamp(isFinite(v) ? v : 0, 0, 100), 1)
```

- Độ phức tạp: O(1) mỗi lần đo.
- Vì là **trung bình 2 s**, số liệu mượt hơn Task Manager (cửa sổ 1 s); hai bên lệch vài % là bình thường do lệch pha lấy mẫu.

### 1.2. RAM – `GlobalMemoryStatusEx.dwMemoryLoad`

`ram% = round(100 × (TotalPhys − AvailPhys) / TotalPhys)` – Windows tự tính, số nguyên 0–100, đúng bằng "Memory"
của Task Manager (AvailPhys gồm cả vùng standby có thể giải phóng). O(1). Đo thử: Agent 92–93 %, Task Manager 93 %.

### 1.3. Ổ đĩa – phần trăm **dung lượng đã dùng** của ổ hệ thống

`disk% = round(100 × (TotalSize − AvailableFreeSpace) / TotalSize, 1)` trên ổ chứa `Environment.SystemDirectory` (thường
C:). **Không phải** "Disk active time" (độ bận đọc/ghi) mà Task Manager hiển thị ở tab Performance – đó là lý do hai con
số khác nhau. Đo thử: 68,8 % = đúng với Properties của ổ C:. O(1).

### 1.4. Thời gian rảnh (idle) của người dùng

`idle_s = (uint32(TickCount64) − LASTINPUTINFO.dwTime) / 1000` – phép trừ **không dấu 32 bit** nên đúng cả khi bộ đếm
32 bit của Windows quay vòng (49,7 ngày). O(1).

---

## 2. GIAO THỨC MẠNG

### 2.1. Đóng khung TCP (luật 8 byte)

Mã: `server/.../tcp/PacketDecoder.java`, `PacketEncoder.java`; `agent/LabAgent/Net/TcpPacket.cs`.

```
Khung = [Magic u16 = 0x4C4D][Opcode u16][Length u32] + Payload[Length]      (Big-Endian)

đọc:  header = readExactly(8)
      if magic ≠ 0x4C4D → lỗi giao thức, đóng kết nối
      if length > 8 MiB (handshake: > 64 KB) → lỗi, KIỂM TRA TRƯỚC KHI CẤP PHÁT bộ nhớ
      payload = readExactly(length)        // v1.19 Agent: đọc từng đoạn 64 KB, mỗi đoạn báo "còn sống"
ghi:  lock(socket) { write(header + payload) }   // 1 khóa ghi / socket – PING, METRICS, FRAME không xen nhau
```

- Độ phức tạp: O(N) thời gian và bộ nhớ cho mỗi khung.
- Không dùng `readLine()`: TCP là luồng byte, một lần `read` có thể trả thiếu dữ liệu.
- Server: mỗi kết nối 1 luồng đọc chặn, nhóm luồng có giới hạn (`ThreadPoolExecutor` + `SynchronousQueue`). Khi đầy, Server trả `SERVER_FULL`.

### 2.2. Nhịp tim và phát hiện mất kết nối

| Phía | Quy tắc |
|---|---|
| Agent | `PING` mỗi 3 s, `METRICS` mỗi 2 s (một bộ định thời 250 ms). Nếu `now − lastServerPacket > 9 s` → coi kết nối đã chết, kết nối lại sau 3 s + ngẫu nhiên 0–1 s (tránh 40 máy kết nối lại cùng lúc). |
| Server | `OfflineScanner` mỗi 2 s: `lastSeen < now − 10 s` → đóng phiên, đặt `OFFLINE`. Độ trễ phát hiện 10–12 s. |

- Độ phức tạp: O(số phiên) mỗi lượt quét.
- Dọn phiên chạy đúng 1 lần (`compareAndSet`). Xóa có điều kiện `map.remove(key, session)`, nên phiên cũ không xóa nhầm phiên mới của cùng máy.

### 2.3. Fail-safe 15 giây (luật an toàn)

Mã: `agent/LabAgent/Core/FailSafeWatchdog.cs`.

```
mỗi 1 s (luồng ThreadPool, KHÔNG phải luồng giao diện):
  if (đang khóa / Kiosk / đang xem trình chiếu) and (now − lastServerPacket) / 1000 ≥ 15:
      hook.Blocking = false; bỏ chặn Task Manager            // ngay trên luồng định thời
      if CAS(posted, 0 → 1): UI.Post { posted = 0
                               if (now − lastServerPacket) < 15: áp lại trạng thái (vừa kết nối lại)
                               else: FailSafeUnlock() }     // mỗi bước try/catch riêng
```

- O(1).
- `Post`, không dùng `Invoke`: luồng giao diện bị treo thì watchdog không bị treo theo.

---

## 3. TÌM MÁY CHỦ VÀ CHỌN CARD MẠNG

### 3.1. UDP Discovery có chứng minh HMAC

Mã: `agent/LabAgent/Net/ServerDiscovery.cs`, `server/.../tcp/DiscoveryProtocol.java`.

```
Agent:  nonce = 16 byte ngẫu nhiên (hex 32 ký tự)
        gửi {type:"LM_DISCOVER", v:1, nonce} tới 255.255.255.255, 127.0.0.1 và broadcast của từng card mạng (ip | ~mask)
Server: proof = hex(HMAC-SHA256(secret, nonce + "|" + tcpPort)); giới hạn ≤ 20 trả lời / IP / giây (tối đa 4096 IP / giây)
Agent:  chấp nhận khi FixedTimeEquals(proof, HMAC(secret, nonce|port))   // so sánh thời gian hằng
```

**Xếp hạng câu trả lời (v1.19):** máy có VMware/VirtualBox/Hyper-V nhận được trả lời qua card ảo trước (ví dụ
192.168.110.1 của VMnet1), nên trước đây Agent dùng nhầm IP ảo.

```
rank(host) = 2 nếu host là loopback
           = 1 nếu host chỉ cùng mạng con với card ẢO
           = 0 còn lại (card thật / máy chủ ở mạng khác qua VPN)
vòng tìm: nhận trả lời hợp lệ → rank 0 thì DÙNG NGAY
          rank 1, 2 → nhớ câu tốt nhất, mở 1 cửa sổ chờ 300 ms để đón câu tốt hơn; hết giờ → dùng câu tốt nhất
cùng mạng con: (a & mask) == (b & mask)
```

- Độ phức tạp O(số card mạng) mỗi câu trả lời.
- Gửi lại mỗi 2 s, mỗi vòng 6 s. Lùi dần `min(2·2^(k−1), 10) s` + ngẫu nhiên.

### 3.2. Chọn địa chỉ MAC (cho Wake-on-LAN)

```
1. card mang IP đang kết nối tới Server và KHÔNG phải card ảo → MAC của nó
2. card Ethernet / Wi-Fi vật lý đầu tiên đang Up              → MAC của nó
3. card khớp IP (dù là ảo)                                   → MAC của nó
4. không có                                                   → 00:00:00:00:00:00
card ảo: mô tả/tên chứa VMware, VirtualBox, Hyper-V, vEthernet, TAP, ZeroTier, Tailscale, …
```

O(số card mạng). Wake-on-LAN chỉ đánh thức được card vật lý.

---

## 4. TRÌNH CHIẾU MÀN HÌNH (Admin → cả lớp qua UDP Multicast)

### 4.1. Phát hiện màn hình thay đổi (lưới độ sáng 160×90)

Mã: `admin-app/src/lib/frameDiff.ts`; `agent/LabAgent/Remote/FrameChangeDetector.cs` (cùng thuật toán).

```
Y = (77·R + 150·G + 29·B) >> 8            // độ sáng BT.601 bằng số nguyên (77+150+29 = 256)
thu nhỏ khung về lưới 160×90 = 14 400 điểm
GỬI nếu: chưa có khung trước, HOẶC đã ≥ 1000 ms từ lần gửi cuối (keyframe), HOẶC ≥ 2 điểm có |Y − Y_trước| > 6
(dừng sớm ngay khi đủ 2 điểm khác)
```

- O(14 400) mỗi lượt, không phụ thuộc độ phân giải.
- Màn hình đứng yên gần như không tốn CPU nén JPEG và không tốn băng thông.

### 4.2. Chia khung JPEG thành gói UDP + sửa lỗi FEC XOR

Mã: `admin-app/electron/chunker.ts`.

```
Datagram = [0x4C42 u16][FrameId u32][ChunkIndex u16][ChunkCount u16][Reserved u16] + dữ liệu ≤ 1200 B
           (≤ 1212 B < MTU 1500 → không phân mảnh IP)
ChunkCount = ⌈N / 1200⌉;  nhóm FEC G = 8 mảnh → số nhóm = ⌈ChunkCount / 8⌉
parity_g = mảnh_8g ⊕ mảnh_8g+1 ⊕ … ⊕ mảnh_8g+7   (đệm 0 tới 1200 B)
  ChunkIndex(parity_g) = ChunkCount + g;  Reserved = độ dài mảnh dữ liệu CUỐI
byte trên dây = N + 12·n + ⌈n/8⌉·1212
```

- Độ phức tạp O(N).
- Chi phí thêm ≈ 12,5 % băng thông. Mỗi nhóm 8 mảnh chịu được mất 1 mảnh bất kỳ.

### 4.3. Ráp khung ở máy trạm

Mã: `agent/LabAgent/Broadcast/FrameAssembler.cs`.

```
loại bỏ: datagram ≤ 12 B, magic sai, Count = 0, Index ≥ Count + nhóm, mảnh > 1200 B, Count·1200 > 4 MiB
if FrameId == khung vừa hoàn tất hoặc thuộc 4 khung VỪA BỎ → bỏ qua          (v1.19)
if đang ráp và (500 ms không có mảnh mới hoặc > 3 s từ mảnh đầu) → bỏ khung   (v1.19)
if đang ráp và (FrameId khác hoặc Count khác) → bỏ khung đang ráp
lưu mảnh (trùng → bỏ qua)
khôi phục nhóm g: nếu thiếu ĐÚNG 1 mảnh dữ liệu và đã có parity_g:
     mảnh_thiếu = parity_g ⊕ (các mảnh còn lại của nhóm), cắt theo độ dài (mảnh cuối dùng Reserved)
đủ Count mảnh → nối lại → JPEG
```

- Độ phức tạp: O(1200) mỗi datagram; khôi phục O(8·1200).
- Bộ nhớ tối đa 1 khung (≤ 4 MiB).

### 4.4. Điều tiết băng thông trình chiếu (AIMD) và chất lượng JPEG

Mã: `admin-app/src/lib/broadcastRate.ts`, `admin-app/src/store/broadcastStore.ts`.

**Cổng ngân sách 1 s** (mỗi tick 50 ms):

```
sent = byte trên dây đã gửi trong 1 s gần nhất;  inflight = byte các khung đang nén
admitFrame: (sent = 0 và inflight = 0) → CHO ĐI           // v1.19: luôn ≥ 1 khung/s, không kẹt
            ngược lại sent + inflight + dự_kiến ≤ ngân sách
ngân sách = min(trần, ngân_sách_AIMD);  trần = 2,5 MB/s (LAN) hoặc 1 MB/s (có máy khác mạng)
```

**AIMD theo báo cáo của máy nhận** (mỗi 2 s, chỉ lấy báo cáo < 5 s tuổi và không phải NO_SIGNAL):

```
XẤU: có máy mất > 3 % gói, hoặc nhận < 60 % số khung đã gửi (khi gửi ≥ 3 khung/s)
     → ngân sách = max(150 KB/s, 0,6 × ngân sách); chờ 4 s cho số liệu mới      (giảm nhân)
TỐT: mọi máy mất < 1 % và nhận ≥ 85 % → ngân sách = min(trần, 1,15 × ngân sách)  (tăng dần)
ngân sách < 700 KB/s → khung 1280×720, ngược lại 1920×1080
```

**Chất lượng JPEG**: khung > 200 KB → `q −= 0,05` (≥ 0,60); khung < 100 KB → `q += 0,05` (≤ 0,85).

- Độ phức tạp O(số máy nhận) mỗi 2 s.
- AIMD (Additive/Multiplicative Increase – Multiplicative Decrease) là cùng ý tưởng với điều khiển tắc nghẽn của TCP. UDP multicast không có cơ chế này nên ứng dụng phải tự làm.
- Thống kê ở máy nhận (`BroadcastReception.cs`): `fps = Δkhung/Δt`, `mất% = Δbỏ·100/(Δkhung + Δbỏ)`. Trạng thái: NO_SIGNAL khi ≥ 5 s không có khung; DEGRADED khi mất ≥ 20 %.

---

## 5. ĐIỀU KHIỂN TỪ XA THÍCH ỨNG MẠNG

### 5.1. Bảng mức chất lượng (Agent `RemoteQualityProfile.cs`)

| Mức | Khung tối đa | JPEG (bắt đầu) | fps | Ngân sách |
|---|---|---|---|---|
| 0 | 1920×1080 | 70–85 (80) | 20 | 2560 KB/s |
| 1 | 1600×900 | 65–80 (75) | 15 | 1600 KB/s |
| 2 | 1280×720 | 60–75 (70) | 15 | 900 KB/s |
| 3 | 1024×576 | 50–65 (60) | 12 | 450 KB/s |
| 4 | 800×450 | 40–55 (50) | 10 | 220 KB/s |

Chế độ người dùng chọn: HIGH = mức 0, BALANCED = mức 2, LOW = mức 4, AUTO = tự động.

Thu nhỏ giữ tỉ lệ:

```
scale = min(1, boxW/sw, boxH/sh)
w = max(2, round(sw·scale) & ~1)        // kích thước chẵn
h = max(2, round(sh·scale) & ~1)
```

Nếu kích thước đích bằng đúng màn hình thì nén thẳng, không vẽ lại, để chữ không bị nhòe.

Chất lượng JPEG trong mức:

```
mốc cao HW = clamp(360 KB · diện_tích / (1920·1080), 24 KB, 360 KB)
mốc thấp LW = clamp(180 KB · diện_tích / (1920·1080), 12 KB, 180 KB)
khung > HW → q − 5
khung < LW → q + 5
```

Ngân sách byte tính theo cửa sổ 1 s: `chờ = max(khoảng_khung − đã_tốn, vượt_ngân_sách ? 1000 − (now − đầu_cửa_sổ) : 0)`.

### 5.2. Kiểm soát luồng khung ở Server (cửa sổ in-flight + RTT)

Mã: `server/.../service/RemoteFrameFlow.java`. Mục tiêu: **không xếp hàng khung cũ**. Mạng chậm thì giảm fps, không để độ trễ tăng.

```
tryForward(khung seq):
   if chưa nhận ack nào: inFlight++ ; nhớ {t, seq}; GỬI                       // Admin cũ: luôn gửi
   if inFlight ≥ window:
        if now − lastProgress < 1000 ms: BỎ khung (đếm dropped)
        else: inFlight = 0; xóa hàng chờ                                         // ack bị mất → không đứng hình
   inFlight++; hàng_chờ.addLast({t = now, seq}); GỬI
ack(seq):                                                                         // v1.19: khớp theo seq
   tìm seq trong hàng_chờ; KHÔNG thấy → BỎ QUA (ack trễ / ack trùng của người xem thứ 2)
   lấy ra mọi khung từ đầu hàng tới khung đó (khung cũ hơn = client đã bỏ qua)
   inFlight −= số khung lấy ra;  RTT = now − t(khung seq)
```

Cửa sổ theo **tích băng thông × độ trễ (BDP)** đo được:

```
minRtt20s   = RTT nhỏ nhất trong 20 s (4 xô × 5 s, mỗi xô giữ min)
deliveredFps = (n − 1)·1000 / (t_ack_mới − t_ack_cũ) trên các ack trong 2 s gần nhất (< 3 ack → 0)
window = clamp(1 + ⌈deliveredFps × minRtt20s / 1000 − 0,25⌉, 2, 4)        // chưa có mẫu → 2
```

- LAN (RTT vài ms): window = 2.
- VPN 150 ms, đủ băng thông: window tự tăng lên 3–4.
- Mạng chậm băng thông: window giữ ở 2.
- Độ phức tạp: `tryForward` O(1); `ack` O(số khung chờ ≤ 64); window O(48).

### 5.3. Chọn mức chất lượng ở Server (AUTO)

Mã: `server/.../service/RemoteQualityController.java`. Đánh giá mỗi cửa sổ 2 s. Cửa sổ đầu tiên sau khi bắt đầu hoặc đổi mức bị bỏ.

```
q    = round(avgRtt − minRtt20s)               // độ trễ XẾP HÀNG (RTT nền không tính)
drop = dropped / (forwarded + dropped)
XẤU : q ≥ 150 ms  hoặc  (drop ≥ 50 % và q ≥ 60 ms)
      → failedAt[level] = now; level = min(4, level + 1); good = 0
TỐT : q ≤ 40 ms và drop ≤ 20 %
      → good++ ; cần = (failedAt[level − 1] trong 60 s) ? 8 : 3
        good ≥ cần → level − 1
còn lại → good = 0;  không có mẫu RTT → không đổi
```

O(1). Dùng **độ trễ xếp hàng** thay cho RTT tuyệt đối, nên VPN có RTT nền 150 ms nhưng không nghẽn vẫn giữ được mức cao.

### 5.4. Bộ tự điều chỉnh phía máy trạm

Mã: `agent/LabAgent/Remote/RemoteQualityGovernor.cs`. Server không nhìn thấy chiều lên (upload) của máy trạm. Agent đo thời gian `stream.Write`:

```
cửa sổ 2 s; < 4 lần gửi → không kết luận
XẤU : avgWriteMs ≥ 70 hoặc tỉ_lệ_bỏ ≥ 0,3 → failedAt[L] = now; L + 1
TỐT : avgWriteMs ≤ 20 và tỉ_lệ_bỏ ≤ 0,05 → good++; good ≥ (failedAt[L−1] trong 60 s ? 8 : 3) → L − 1   (v1.19)
mức hiệu lực: AUTO → max(mức Server, mức máy trạm); chế độ cố định → mức Server
```

O(1), có khóa nhỏ.

---

## 6. ĐIỀU KHIỂN BẰNG ĐIỆN THOẠI (app `mobile/`)

Mã: `mobile/src/lib/remoteInput.ts` (hàm thuần, có test), `mobile/src/components/RemoteControl.tsx`.

### 6.1. Ánh xạ điểm chạm → tọa độ chuẩn hóa (có phóng to)

```
fitRect (contain): s = min(boxW/imgW, boxH/imgH); w = imgW·s; h = imgH·s; căn giữa
viewRect (zoom z, điểm tập trung f):
   w' = w·z ; mỗi trục: vị_trí = (kích_thước ≤ hộp) ? (hộp − kích_thước)/2
                                 : clamp(hộp/2 − f·kích_thước, hộp − kích_thước, 0)
toNorm(p) = clamp01((p − gốc) / kích_thước), làm tròn 4 chữ số
Agent: px = L + round(x·(W − 1)) ; abs = round(clamp(px − vL, 0, vW − 1) · 65535 / (vW − 1))   (SendInput VIRTUALDESK)
```

O(1). Kích thước ảnh gốc đọc từ đoạn SOF của JPEG (`jpegSize`, duyệt các marker).

### 6.2. Gia tốc con trỏ (chế độ touchpad)

```
v    = hypot(dx, dy) / dt                      (px / ms)
gain = clamp(0,5 + 1,2·v, 0,5, 2,5) × {chậm 0,6 | vừa 1 | nhanh 1,6}
con_trỏ += (dx·gain / rộng_hiển_thị, dy·gain / cao_hiển_thị), kẹp 0–1
gửi tối đa 1 lần / 33 ms, gửi nốt vị trí cuối khi nhấc ngón
```

Vuốt chậm thì di chuyển ít, để chọn chính xác. Vuốt nhanh thì đi xa. Đang phóng to thì di chuyển mịn hơn, vì chia cho kích thước hiển thị.

### 6.3. Máy trạng thái cử chỉ

```
chạm xuống: đặt lại; hẹn 450 ms → nếu chưa rê và 1 ngón: long = true (nhấn giữ)
ngón thứ 2: maxTouches = 2; hủy nhấn giữ; đang kéo → NHẢ chuột trái ngay                  (v1.19)
rê: 2 ngón → cuộn: acc += Δy_trung_điểm; nấc = trunc(acc / 40); gửi ±120 mỗi nấc; giữ phần dư
    1 ngón trong vùng chết (touchpad 8 dp / chạm thẳng 14 dp) → bỏ qua (chống "bôi chữ" khi vừa chạm)
    long → lần rê đầu gửi move + down(trái) → kéo thả / bôi đen
    touchpad → di con trỏ (6.2);  chạm thẳng + phóng to → dời khung nhìn
nhả: 2 ngón, quãng < 12 dp, < 500 ms → chuột PHẢI
     đang kéo → up;  long và không rê → chuột phải
     không rê và < 450 ms → click TRÁI                                                    (v1.19: trước 350 ms)
```

O(1) mỗi sự kiện chạm.

### 6.4. Bàn phím (gõ được tiếng Việt Telex/VNI)

Bộ gõ trên điện thoại có thể sửa lại ký tự vừa gõ (ví dụ "a" + "a" → "â"), nên app so sánh nội dung ô nhập trước và sau.

```
i = độ dài tiền tố chung (theo điểm mã)
backspace = |trước| − i ;  chèn = sau[i..]
gửi Backspace × backspace, rồi chèn theo đoạn ≤ 500 ĐƠN VỊ UTF-16, không cắt đôi emoji     (v1.19)
ô nhập dài > 60 điểm mã → cắt còn 20 điểm mã cuối
```

O(n).

### 6.5. Hiển thị không trễ: ack sau khi vẽ + double buffer

```
nhận khung (seq): pending++; lastSeq = seq
   trùng khung đang hiện → ack NGAY {seq}
   ngược lại: setFrame; hẹn ack dự phòng 400 ms
FrameImage (2 lớp <Image>):
   khung mới, không lớp nào đang giải mã: lớp kia đã giữ đúng ảnh này → ĐỔI LỚP NGAY    (v1.19, chống đơ A→B→A)
                                          ngược lại → nạp vào lớp sau (ẩn)
   đang giải mã → chỉ nhớ khung MỚI NHẤT (next)
   giải mã xong → đổi lớp trước/sau, báo "đã vẽ" → 1 ack {seq: lastSeq}
```

- O(1) mỗi khung, cộng chi phí giải mã JPEG.
- Ack sau khi đã vẽ: Server không gửi nhanh hơn tốc độ điện thoại vẽ kịp. Kết quả đo: RTT giảm từ 319–729 ms xuống ≈ 7 ms trong mạng LAN.

---

## 7. THI TRẮC NGHIỆM

### 7.1. Xáo trộn đề tất định theo máy

Mã: `server/.../service/ExamShuffler.java`.

```
seed = SplitMix64((examId << 32) ⊕ (seedKey & 0xFFFFFFFF) ⊕ 0x4C4D4558414D)     // seedKey = computerId hoặc −mã đề
câu hỏi: Fisher–Yates với SplittableRandom(seed); chọn k câu = k phần tử đầu của hoán vị
phương án câu q: Fisher–Yates với seed_q = mix(seed ⊕ mix(q.id))
phần (section) s: seed_s = mix(seed ⊕ mix(1000 + s)), lấy pick câu
```

Fisher–Yates:

```
for i = n−1 .. 1: j = random(0..i); swap(a[i], a[j])
```

- O(n) mỗi hoán vị. Mỗi hoán vị có xác suất đều 1/n!.
- **Tất định:** cùng máy và cùng ca luôn ra cùng đề. Vì vậy Server chấm lại được mà không cần lưu đề của từng máy, và máy kết nối lại vẫn nhận đúng đề cũ.

### 7.2. Chia mã đề theo chỗ ngồi (tô màu lưới)

Mã: `server/.../service/SeatVariants.java`.

- **K ≥ 4:** `mã(r, c) = (c + 2r) mod K`. Hai máy kề nhau (kể cả chéo, 8 hướng) có hiệu `±1, ±2, ±3 ≢ 0 (mod K)`, nên luôn khác mã đề.
- **K = 3:** `(c + 2r) mod 3`. **K = 2:** `(r + c) mod 2` (bàn cờ). Hai trường hợp này chỉ bảo đảm khác mã theo 4 hướng ngang–dọc.
- Máy chưa có chỗ ngồi: gán mã đang ít máy nhất (hòa thì lấy mã nhỏ hơn).
- Độ phức tạp: O(M·K) với M máy.

### 7.3. Chấm điểm (Server chấm, đề gửi máy KHÔNG kèm đáp án)

Mã: `server/.../service/ExamScoring.java`.

```
bộ câu = ExamShuffler.questionsFor(…)                    // đúng bộ máy đó đã nhận
bỏ đáp án của câu không có trong bộ; ≤ 500 đáp án; mỗi câu lấy đáp án ĐẦU TIÊN
đổi chữ cái hiển thị → chữ cái gốc (đã xáo), bỏ trùng, sắp xếp
ĐÚNG khi: SINGLE / TRUE_FALSE / MULTIPLE → chuỗi bằng nhau (MULTIPLE: đúng hết mới có điểm)
          SHORT → trim, gộp khoảng trắng, chữ thường; khớp 1 trong ≤ 10 đáp án chấp nhận
điểm = ROUND_HALF_UP(10 × Σ điểm_câu_đúng / Σ điểm_câu, 2)      (Σ = 0 → 0,00)
```

O(Q + A).

### 7.4. Thống kê sau thi

| Chỉ số | Cách tính |
|---|---|
| Mỗi câu | số lượt làm, số đúng, số bỏ trống, phân bố phương án, 5 đáp án sai phổ biến nhất. Sắp theo tỉ lệ đúng tăng dần. |
| Phổ điểm | 10 cột: `cột = clamp(⌊điểm⌋, 0, 9)` (điểm 10 nằm cột 9) |
| Trung vị | trung bình 2 giá trị giữa khi số phần tử chẵn |
| Chuyên cần | `tỉ_lệ = (có_mặt + muộn) / (số_buổi − có_phép)`. Cảnh báo khi ≥ 3 buổi và (vắng ≥ 3 hoặc tỉ lệ < 80 %). "Muộn" = vào lớp hơn 15 phút sau giờ bắt đầu. |

Độ phức tạp: O(n log n) (do sắp xếp).

---

## 8. CHỐNG GIAN LẬN · CHẤM BÀI LẬP TRÌNH · CẢNH BÁO TÀI NGUYÊN

### 8.1. Điểm rủi ro gian lận

Mã: `server/.../service/IntegrityScorer.java`.

```
trọng số w: VM 40, nhiều màn hình 25, USB 25, mở công cụ cấm 20, mất kết nối 10, rời cửa sổ thi 10
chỉ đếm vi phạm WARN, chưa bị giảng viên bác bỏ (DISMISSED)
điểm_loại = w × (1 + 0,5 × (min(n, 3) − 1))           // lặp lại tăng dần, tối đa ×2
điểm = min(100, round(Σ điểm_loại))
mức: 0 KHÔNG · 1–29 THẤP · 30–59 TRUNG BÌNH · ≥ 60 CAO
```

O(V). Lặp lại có trần (tối đa 3 lần), nên một sự cố kéo dài không đẩy điểm lên vô hạn.

**Thời gian rời bài thi (v1.19):** mốc mất kết nối là **lúc nhận gói cuối** từ máy, không phải lúc Server phát hiện (Server phát hiện chậm 10–12 s). Khi máy kết nối lại: `N = now − mốc`. Nếu N ≥ 15 s (Agent đã tự mở Kiosk theo Fail-safe) thì ghi "RỜI bài thi N giây".

Chống máy ảo (Agent, `AntiCheatDetector.cs`): Manufacturer hoặc Model trong WMI chứa một chuỗi trong danh sách (VMware, VirtualBox, QEMU, …). Hyper-V chỉ tính khi Manufacturer = Microsoft **và** Model chứa "virtual".

### 8.2. Chấm bài Java

Mã: `server/.../service/grading/JavaGrader.java`, `OutputComparator.java`.

```
biên dịch: javac (≤ 30 s) → lỗi: COMPILE_ERROR, 0 điểm
mỗi test: java -Xmx256m -Xss64m Main < input   (giới hạn 500–10 000 ms, stdout ≤ 1 MiB, stderr ≤ 64 KiB)
   quá giờ → TIME_LIMIT (giết cả cây tiến trình) ; quá output → OUTPUT_LIMIT ; exit ≠ 0 → RUNTIME_ERROR
   so sánh (sau khi đổi \r\n → \n): LINES (bỏ khoảng trắng cuối dòng + dòng trống cuối) | TOKENS (tách \s+) | EXACT
điểm = ROUND_HALF_UP(điểm_tối_đa × Σ trọng_số(test ĐẠT) / Σ trọng_số, 2)     // có điểm từng phần
tổng ngân sách 60 s / bài; 2 luồng chấm song song
```

Độ phức tạp: O(T × thời gian chạy).

### 8.3. Độ tương đồng mã nguồn (Winnowing)

Mã: `server/.../service/grading/SimilarityAnalyzer.java`.

```
1. bỏ các dòng của mã khởi đầu (starter code); tách token cấu trúc (đổi tên biến không thoát được)
2. băm k-gram (K = 6 token, SplitMix) → winnowing cửa sổ W = 4: giữ băm NHỎ NHẤT mỗi cửa sổ → tập dấu vân tay
3. structural(A, B) = |A ∩ B| / min(|A|, |B|)      (độ chứa); verbatim = như trên nhưng giữ tên định danh
4. nền của lớp: trung vị, p90 mọi cặp;  bất_thường = structural ≥ max(0,6; trung_vị + 0,25)
5. CAO: bất thường và (verbatim ≥ 0,8 hoặc ≥ 3 đặc điểm hiếm chung)
   XEM LẠI: bất thường hoặc ≥ 2 đặc điểm hiếm;  THẤP: structural ≥ 0,5
```

- Độ phức tạp: O(n²·F), với F là cỡ tập dấu vân tay. Bài dưới 40 token bị bỏ qua.
- Winnowing (Schleimer et al., 2003) là thuật toán của hệ thống MOSS. So với lớp (trung vị + 0,25) giúp tránh báo động giả khi bài tập quá dễ, mọi bài đều giống nhau.

### 8.4. Cảnh báo tài nguyên có trễ (hysteresis)

Mã: `server/.../service/AlertTracker.java`.

```
mỗi mẫu v (CPU / RAM / ổ đĩa), ngưỡng T (50–100), thời gian d (0–3600 s):
chưa mở: v ≥ T → nhớ lúc bắt đầu vượt; vượt LIÊN TỤC ≥ d giây → MỞ cảnh báo; 1 mẫu < T → đặt lại
đang mở: theo dõi đỉnh; chỉ ĐÓNG khi v < T − 5      (vùng [T − 5, T) giữ nguyên trạng thái)
```

O(1) mỗi mẫu. Có dải trễ 5 %, nên CPU dao động quanh ngưỡng (ví dụ 89 ↔ 91 với T = 90) không làm cảnh báo bật tắt liên tục.

### 8.5. Giới hạn tần suất

| Bộ giới hạn | Thuật toán | Quy tắc |
|---|---|---|
| Đăng nhập | cửa sổ trượt (log thời điểm) | Khóa theo `user\|ip`: ≥ 5 lần trong 5 phút → khóa đến khi lần cũ nhất hết hạn. Mỗi khóa lưu tối đa 5 mốc. |
| Tin nhắn sinh viên | 2 điều kiện | Cách nhau ≥ 2 s, và ≤ 30 tin trong 10 phút |
| APP_BLOCKED | cửa sổ cố định | 30 lần / 60 s / máy |

---

## 9. KẾT QUẢ RÀ SOÁT THUẬT TOÁN v1.19

Đọc lại toàn bộ thuật toán ở Server, Agent, Admin và app điện thoại. Mỗi lỗi bên dưới đều được kiểm chứng bằng tình huống cụ thể, đã sửa và có test.

| # | Thành phần | Lỗi | Cách sửa | Test |
|---|---|---|---|---|
| 1 | Agent – đo CPU | Dùng `% Processor Time`, thấp hơn Task Manager 20–40 % khi CPU chạy turbo | `% Processor Utility`; nếu không có thì quay về Time; kẹp 0–100 | `MetricsAndNicSelectionTests` |
| 2 | Agent – Discovery | Nhận câu trả lời đầu tiên, nên máy có VMware dùng IP / MAC của card ảo (WOL hỏng) | Xếp hạng câu trả lời + cửa sổ chờ 300 ms; MAC ưu tiên card vật lý | `MetricsAndNicSelectionTests` |
| 3 | Server – luồng khung | Ack trễ sau khi "mở lại" lấy mốc của khung mới, tạo RTT giả ≈ 50 ms trong minRtt 20 s và hạ chất lượng oan | Ack kèm `seq`, khớp đúng khung; ack lạ bị bỏ qua | `RemoteFrameFlowSeqAckTest` |
| 4 | Server – luồng khung | 2 người xem cùng máy thì mỗi khung có 2 ack, cửa sổ in-flight mất tác dụng | Như #3 (ack trùng seq bị bỏ qua) | `RemoteFrameFlowSeqAckTest` |
| 5 | Server – thi | Mốc mất kết nối là lúc phát hiện (+10–12 s), nên đếm thiếu thời gian rời bài và học sinh rời Kiosk thật vẫn ghi "chưa rời" | Mốc = gói cuối (`lastSeen`) | `V119AlgorithmFixesTest` |
| 6 | Server – dọn phiên | Dọn bộ nhớ ngoài khóa, nên máy kết nối lại đúng lúc đó bị xóa số đo / cảnh báo | Dọn trong khóa phòng, sau khi kiểm tra máy chưa kết nối lại | bộ test cũ (`AlertService*`, `V112Activity`) |
| 7 | Server – hẹn giờ thi | Mốc đã qua: tác vụ gỡ khỏi map trước khi `put`, hoặc gỡ nhầm hẹn giờ mới hơn | `remove(examId, chính_nó)` | `V119AlgorithmFixesTest` |
| 8 | Agent – ráp UDP | Hết 500 ms tính từ mảnh đầu, nên trên đường unicast mọi khung lớn bị bỏ rồi ráp lại từ giữa | 500 ms tính từ mảnh **cuối**, trần 3 s; nhớ 4 khung vừa bỏ | `AlgorithmFixesV119Tests` |
| 9 | Agent – ráp UDP | Bản sao trễ của khung N làm hỏng khung N+1 | Như #8 | `AlgorithmFixesV119Tests` |
| 10 | Agent – chất lượng | Dao động 2 → 1 → 2 mỗi ≈ 8 s | Ghi nhớ mức vừa hỏng 60 s; cần 8 cửa sổ tốt để quay lại | `AlgorithmFixesV119Tests` |
| 11 | Agent – TCP | Gói vài MB qua VPN chậm mất hơn 9 s, nên bị coi là chết giữa chừng và Server gửi lại mãi | Đọc từng đoạn 64 KB, mỗi đoạn tính là "còn sống" | `TcpProgressV119Tests` |
| 12 | Agent – gõ chữ | Cắt 500 ký tự có thể cắt đôi emoji | Lùi 1 đơn vị nếu cuối đoạn là nửa đầu cặp surrogate | `AlgorithmFixesV119Tests` |
| 13 | Admin – trình chiếu | 1 khung lớn hơn ngân sách/giây thì không bao giờ được gửi nữa, trình chiếu đứng vĩnh viễn | `admitFrame`: cửa sổ trống thì luôn cho 1 khung; chất lượng giảm theo cả khung bị bỏ | `broadcastRate.test.ts` |
| 14 | Admin – điều khiển | Mỗi sự kiện wheel = 1 nấc, nên touchpad cuộn quá xa (40 sự kiện = 40 nấc) | Cộng dồn pixel, 100 px = 1 nấc | `wheel.test.ts` |
| 15 | Admin – điều khiển | Lần rê cuối bị bộ giới hạn 33 ms bỏ mất | Gửi bù vị trí cuối sau 33 ms | (giao diện) |
| 16 | Điện thoại – hiển thị | Khung lặp A → B → A làm hình đơ hẳn (ảnh không tải lại nguồn y hệt) | Lớp kia đã có ảnh thì đổi lớp ngay | `frameBuffer.test.ts` |
| 17 | Điện thoại – cử chỉ | Đặt ngón thứ 2 khi đang kéo thì nút chuột trái bị giữ mãi | Nhả chuột ngay khi có ngón thứ 2 | (giao diện) |
| 18 | Điện thoại – cử chỉ | Chạm 350–450 ms không ra click | Ngưỡng click = ngưỡng nhấn giữ (450 ms) | (giao diện) |
| 19 | Điện thoại – bàn phím | Cắt theo điểm mã, trong khi Agent cắt theo UTF-16, nên dán emoji bị mất chữ | `chunkUtf16` | `remoteInput.test.ts` |

**Đợt 2 (11/12/2026) – rà soát lỗi chức năng toàn dự án:**

| # | Thành phần | Lỗi | Cách sửa | Test |
|---|---|---|---|---|
| 20 | Server – nhận diện máy | Agent đổi từ MAC card ảo sang MAC thật → Server tạo **máy thứ 2 trùng tên** (mất chỗ ngồi, lịch sử) – thấy thật trên Neon | MAC lạ + máy cùng tên OFFLINE có MAC card ảo (OUI VMware/VirtualBox/Hyper-V/…) → nhận lại máy cũ | `ComputerMacAdoptTest` |
| 21 | Server – ảnh thu nhỏ | Bậc nhịp chụp không giảm khi máy rời phòng | Xét lại bậc khi máy mất kết nối / chuyển phòng | `ThumbnailServiceTest` |
| 22 | Server – chấm Java | Điểm trung bình trộn 2 thang khi đổi điểm tối đa | Quy mọi dòng về thang hiện tại | `GradingServiceTest` |
| 23 | Server – chấm Java | Giới hạn 500 ms tính cả khởi động JVM → bài đúng bị TIME_LIMIT | Cộng 1 s khởi động JVM | `JavaGraderTest` |
| 24 | Server – thi | Khóa có hẹn giờ đặt lúc thi → hết thi khóa lại mất đếm ngược | Gửi `autoUnlockSeconds` / `autoUnlockAt` còn lại | `ExamServiceFlowTest` |
| 25 | Server – chấm trắc nghiệm | Câu điền "Hà Nội" gõ bằng Unicode tổ hợp bị chấm sai | Chuẩn hóa NFC trước khi so | `ExamLogicTest` |
| 26 | Agent – đồng hồ | Bộ đếm thi dùng giờ hệ thống: Windows chỉnh giờ → Kiosk kẹt 1 giờ / bỏ cuộc ngay | Đồng hồ đơn điệu `MonotonicClock` | `MonotonicClockTests` |
| 27 | Agent – bàn phím | Phím Shift/Ctrl đang giữ lúc khóa máy → sau mở khóa bị kẹt | Cho nhả phím đi qua (trừ Win, PrtSc, Esc) | `FreezeLockTests` |
| 28 | Agent – chụp màn hình | Màn hình kích thước lẻ (1365×767) bị vẽ lại → chữ nhòe | Đường nén thẳng chấp nhận lệch ≤ 1 điểm ảnh | `RemoteV17Tests` |
| 29 | Agent – khóa tiến trình thi | Tiến trình trợ giúp Windows tự bật lại → vi phạm oan liên tục | Thêm vào danh sách bảo vệ | `StrictExamTests` |
| 30 | Admin – ảnh thu nhỏ | Ảnh cũ của snapshot đè ảnh mới khi giờ Server lệch | So theo lúc gửi GET | `thumbnailStore.test.ts` |
| 31 | Admin – tìm kiếm | Tìm "nguyen" không ra "Nguyễn" ở 5 bảng | Bỏ dấu khi so (`textSearch.ts`) | `textSearch.test.ts`, `appNames.test.ts` |
| 32 | Admin – đăng xuất | Tài khoản sau thấy bảng "đã xem" / Wake-on-LAN của tài khoản trước | Xóa khi đăng xuất | 2 test store |
| 33 | Điện thoại – bàn phím | Gõ nhanh gửi lặp chữ ("ab" → "aab") | Giữ nội dung ô gõ trong ref + `pickDiffBase` | `remoteInput.test.ts` |
| 34 | Điện thoại – con trỏ | Con trỏ giật khi máy bận (Δt ≈ 0) | Tốc độ theo dấu thời gian sự kiện chạm | `remoteInput.test.ts` |
| 35 | Điện thoại – chọn máy | "Bỏ chọn" xóa cả máy đã chọn đang bị lọc ẩn | Chọn/bỏ theo máy đang hiện | `lib.test.ts` |
| 36 | Điện thoại – cảnh báo | Đổi bộ lọc nhanh → danh sách của bộ lọc cũ đè lên | Chỉ nhận kết quả yêu cầu mới nhất | (giao diện) |
| 37 | Điện thoại – tìm kiếm | Tìm không bỏ dấu | `fold` | `lib.test.ts` |

**Các điểm đã rà soát và kết luận ĐÚNG** (không sửa):

- Bộ đọc TCP kiểm tra kích thước trước khi cấp phát.
- Dải trễ cảnh báo không dao động.
- Cửa sổ trượt đăng nhập.
- Giới hạn chỉ số Fisher–Yates.
- Chứng minh tô màu chỗ ngồi với K ≥ 4.
- Làm tròn HALF_UP và trường hợp Σ = 0.
- Trung vị và phổ điểm.
- Khôi phục FEC cho mọi vị trí mảnh, kể cả mảnh cuối ngắn.
- `IdleSeconds` khi bộ đếm quay vòng.
- Ánh xạ 65535 của SendInput.
- `wheelSteps` với số dư âm.
- Tiêu đề gói UDP khớp `docs/01` §7.

**Ghi nhận nhưng không sửa ở đợt này** (thiết kế hoặc rủi ro thấp, cần đo trên phòng máy thật):

- (Các mục còn lại của đợt 1 đã được sửa ở đợt 2 – #21 đến #29.)
