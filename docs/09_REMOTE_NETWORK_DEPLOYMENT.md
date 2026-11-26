# SPECIFICATION: TRIỂN KHAI KHÁC MẠNG (REMOTE / CROSS-NETWORK DEPLOYMENT) – v1.4

> **Mục tiêu:** Máy Server (giáo viên) và máy Agent (sinh viên) **không cùng mạng LAN** vẫn kết nối được với nhau, ví dụ hai máy ở hai nhà khác nhau, hoặc hai phòng ở hai subnet khác nhau trong trường.
> **Phạm vi:** v1.4, mức NICE TO HAVE. Dùng để thử nghiệm và demo khi chưa có phòng lab. Nghiệm thu chính thức (TC01–TC17) vẫn làm trong LAN của phòng lab theo `docs/08`.
> **Nguyên tắc:** **không sửa giao thức, không thêm opcode, không thêm dịch vụ đám mây vào hệ thống** (Luật No Over-Engineering). Hệ thống vẫn là phần mềm LAN. Trường hợp khác mạng được giải quyết **ở tầng mạng**: dùng mạng LAN ảo (VPN overlay) để hai máy "nhìn thấy nhau như trong cùng một LAN". Quyết định: ADR-014 trong `DECISIONS.md`.

---

## 0. TÓM TẮT NHANH

| Hai máy đang ở đâu? | Có chạy được không? | Cách làm |
| :--- | :--- | :--- |
| Cùng Wi-Fi / cùng switch (cùng subnet) | Đầy đủ chức năng | Không cần làm gì. Agent tự tìm Server. |
| Khác subnet/VLAN nhưng **cùng hệ thống mạng có định tuyến** (vd. 2 phòng trong trường) | Gần đủ. Không tự tìm Server, không phát bài giảng, không Wake-on-LAN. | `run_agent.bat --server <IP Server>` |
| Khác hẳn mạng, qua **Internet** (2 nhà, 4G…) | Gần đủ, nếu dùng **ZeroTier** (mạng LAN ảo tầng 2) | Mục 5: hai máy cùng tham gia 1 mạng ZeroTier |
| Qua Internet bằng Tailscale / WireGuard (mạng ảo tầng 3) | Chỉ các chức năng đi bằng TCP | `--server <IP Tailscale>` |
| Mở port router ra Internet (port forwarding) | Kỹ thuật thì được | **Không dùng** (Mục 8) |

---

## 1. KIẾN THỨC NỀN

### 1.1 LAN, subnet, gateway
- **LAN (Local Area Network):** các máy nối chung một switch hoặc một Wi-Fi. Trong một LAN, các máy gửi gói cho nhau **trực tiếp ở tầng 2 (Ethernet)**, dùng địa chỉ MAC. Địa chỉ MAC lấy được bằng ARP.
- **Subnet (mạng con):** dải IP xác định bởi địa chỉ mạng + mặt nạ (subnet mask). Ví dụ `192.168.1.0/24` gồm `192.168.1.1`–`192.168.1.254`, địa chỉ broadcast là `192.168.1.255`. Thường một LAN/VLAN tương ứng một subnet.
- **Default gateway (router):** máy muốn gửi tới IP **ngoài** subnet của mình thì gửi cho router. Router chuyển gói ở **tầng 3 (IP)** sang mạng khác.
- **VLAN:** chia một switch vật lý thành nhiều LAN logic. Hai VLAN khác nhau giống như hai LAN tách biệt, phải đi qua router.

### 1.2 Unicast, Broadcast, Multicast – vì sao router chặn
| Kiểu | Gửi tới | Ví dụ trong LabMaster | Có đi qua router không? |
| :--- | :--- | :--- | :--- |
| **Unicast** | Đúng 1 máy (1 IP) | Toàn bộ kết nối TCP 8888 (Agent ↔ Server), HTTP/WebSocket 8080 (Admin ↔ Server), phản hồi discovery | **Có**, nếu có đường định tuyến |
| **Broadcast** | Mọi máy trong subnet (`255.255.255.255` hoặc `x.x.x.255`) | Gói hỏi tìm Server UDP 8889 (`docs/01` §8), Wake-on-LAN magic packet | **Không.** Router chặn để broadcast của một mạng không làm ngập mạng khác. |
| **Multicast** | Các máy đã "đăng ký" (join) nhóm `239.255.42.99` | Phát bài giảng UDP 5005 (`docs/01` §7) | **Mặc định không.** Cần router hỗ trợ định tuyến multicast (PIM); TTL=2 của Admin App chỉ cho đi qua tối đa 1 router. |

Hệ quả: chỉ những chức năng dùng **unicast TCP** mới tự nhiên đi qua được nhiều mạng. Ba chức năng dựa vào broadcast/multicast (tự tìm Server, phát bài giảng, Wake-on-LAN) chỉ chạy trong một mạng tầng 2.

### 1.3 NAT – vì sao hai máy ở hai nhà không kết nối thẳng được
- Router gia đình dùng **NAT** (Network Address Translation). Các máy trong nhà có IP riêng (private: `192.168.x.x`, `10.x.x.x`, `172.16–31.x.x`) **không định tuyến được trên Internet**. Ra Internet, tất cả dùng chung **một IP công cộng** của router.
- NAT chỉ cho **phản hồi** của kết nối do máy trong nhà mở đi. Một kết nối **đi vào** (vd. Agent nhà bạn → `IP-công-cộng-nhà-anh:8888`) không biết đi tới máy nào bên trong, nên bị router bỏ.
- Nhiều nhà mạng còn dùng **CGNAT** (NAT 2 lớp, phổ biến với 4G và một số gói cáp quang). Khi đó router nhà anh **không có** IP công cộng thật, và port forwarding cũng không cứu được.

### 1.4 Port forwarding và rủi ro
- **Port forwarding:** cấu hình router "mọi kết nối tới cổng 8888 của IP công cộng thì chuyển vào `192.168.1.10:8888`".
- Kỹ thuật thì làm được, nhưng **mở cổng Server ra cho cả Internet**. Giao thức TCP của LabMaster **không mã hóa** và chỉ bảo vệ bằng `SecretToken` dùng chung (`docs/07` §2). REST có JWT nhưng chạy HTTP thường. Ai bắt được gói là đọc được token. Bot quét cổng sẽ tìm ra Server trong vài giờ. → **Không dùng** (Mục 8).

### 1.5 VPN overlay – tạo "LAN ảo" trên Internet
Mỗi máy cài một phần mềm tạo **card mạng ảo** với IP riêng. Mọi gói gửi tới IP ảo được **mã hóa, đóng gói trong UDP**, rồi gửi qua Internet tới máy kia. NAT được vượt bằng kỹ thuật **UDP hole punching**: hai máy cùng gửi gói ra một máy chủ điều phối để mở "lỗ" NAT. Không đục được thì đi vòng qua máy chủ **relay**. Với ứng dụng, hai máy giống như nối chung một switch.

Có hai loại, và khác biệt này **quyết định chức năng nào của LabMaster chạy được**:

| | **Tầng 2 (L2) – Ethernet ảo** | **Tầng 3 (L3) – IP ảo** |
| :--- | :--- | :--- |
| Ví dụ | **ZeroTier**, Radmin VPN, SoftEther | Tailscale, WireGuard thuần, OpenVPN (chế độ `tun`) |
| Truyền gì | Khung Ethernet đầy đủ: unicast, **broadcast, multicast**, ARP | Chỉ gói IP unicast |
| Tự tìm Server (UDP broadcast 8889) | **Được** (broadcast tới `x.x.x.255` của mạng ảo) | Không → dùng `--server` |
| Phát bài giảng (multicast 5005) | **Được** (ZeroTier hỗ trợ multicast; giật hơn LAN thật) | Không |
| Wake-on-LAN | Không. Máy đã tắt thì không chạy phần mềm VPN. | Không |

→ **Chọn ZeroTier** làm phương án chuẩn của dự án. Lý do:
- Miễn phí cho mạng nhỏ.
- Là mạng L2 nên giữ được nhiều chức năng nhất.
- Cài đặt bằng giao diện, không cần cấu hình router.
- Có bản Windows.

### 1.6 ZeroTier hoạt động thế nào (đủ để giải thích khi bảo vệ)
- **Network ID** (16 ký tự hex): định danh một mạng ảo. Mạng do một **controller** quản lý; dùng controller miễn phí tại `my.zerotier.com`.
- **Node ID** (10 ký tự hex): định danh từng máy, sinh từ cặp khóa công khai/bí mật của máy.
- **Private network + Authorize:** máy join vào sẽ ở trạng thái chờ. Chủ mạng phải tick *Auth* thì máy mới nhận IP ảo và nói chuyện được với các máy khác. Đây là lớp kiểm soát truy cập đầu tiên.
- **IP ảo:** controller cấp tự động trong dải đã chọn, ví dụ `10.147.17.0/24`. Windows thấy một card mạng mới tên *ZeroTier One [network id]*.
- **Kết nối:** các máy hỏi máy chủ gốc (root/"planet") của ZeroTier để tìm nhau, rồi thử nối **trực tiếp** bằng UDP hole punching. Thành công → `DIRECT` (độ trễ thấp). Thất bại, ví dụ do NAT đối xứng hoặc CGNAT → `RELAY` qua máy chủ của ZeroTier (chậm hơn).
- **Mã hóa đầu cuối:** gói được mã hóa giữa hai máy. Máy chủ relay không đọc được nội dung, nên kênh TCP không mã hóa của LabMaster được bảo vệ khi đi qua Internet.
- **Multicast/Broadcast:** ZeroTier mô phỏng Ethernet nên chuyển được broadcast và multicast. Có giới hạn số máy nhận mỗi nhóm multicast (mặc định 32), đủ cho demo.

### 1.7 MTU và phân mảnh
- **MTU:** kích thước gói IP lớn nhất đi qua được một đường mạng mà không phải cắt. Ethernet là 1500 byte. Card ảo ZeroTier mặc định 2800 byte (ZeroTier tự chia nhỏ khi gửi ra Internet). Tailscale là 1280 byte.
- Datagram phát bài giảng của LabMaster ≤ 1212 byte payload. Cộng 8 byte header UDP và 20 byte IP là ≤ 1240 byte, **nhỏ hơn cả MTU 1280**, nên không bị phân mảnh trên mọi loại VPN nêu trên (thiết kế `docs/01` §7).
- Gói hỏi discovery ≤ 512 byte, phản hồi ≤ 1024 byte. TCP tự xử lý MSS.

### 1.8 Tường lửa Windows và Network Profile
- Mỗi card mạng có **profile**: *Public* (mạng lạ, chặn nhiều kết nối đến) hoặc *Private* (mạng tin cậy).
- Card ZeroTier mới thường là **Public**. Khi Windows hỏi *"Allow your PC to be discoverable by other PCs on this network?"* thì chọn **Yes** để chuyển thành Private. Hoặc vào *Settings → Network & Internet → (mạng ZeroTier) → Private network*.
- Các rule do `setup_server_firewall.bat` / `install_agent.bat` tạo **không chỉ định profile** nên áp dụng cho mọi profile. Profile Private vẫn nên đặt, vì một số phần mềm diệt virus / chính sách công ty chặn toàn bộ profile Public.
- Lần đầu chạy `LabAgent.exe` không qua `install_agent.bat`, Windows có thể hiện hộp thoại *Windows Defender Firewall has blocked some features*. Chọn **Allow** (tick Private) để Agent nhận được phản hồi discovery và luồng bài giảng.

---

## 2. BẢN ĐỒ CỔNG & GIAO THỨC CỦA LABMASTER

| Luồng | Cổng | Giao thức / kiểu | Chiều mở kết nối | Router định tuyến | VPN L3 (Tailscale) | VPN L2 (ZeroTier) |
| :--- | :---: | :--- | :--- | :---: | :---: | :---: |
| Agent ↔ Server: handshake, PING/PONG, metrics, lệnh, Remote, thumbnail, thi | TCP **8888** | Unicast, khung 8 byte `docs/01` | Agent → Server | ✅ | ✅ | ✅ |
| Admin App ↔ Server: REST + STOMP WebSocket | TCP **8080** | Unicast HTTP/WS | Admin → Server | ✅ | ✅ | ✅ |
| Agent tìm Server | UDP **8889** | Broadcast hỏi, unicast trả lời | Agent → (broadcast) | ❌ | ❌ | ✅ |
| Phát bài giảng | UDP **5005**, nhóm `239.255.42.99` | Multicast, TTL 2 | Admin → nhóm | ❌* | ❌ | ✅ (giật hơn) |
| Wake-on-LAN | UDP 9 và 7 | Broadcast magic packet | Server → (broadcast) | ❌ | ❌ | ❌ |
| Server ↔ PostgreSQL | TCP 5432 | Unicast | Server → DB | (thường cùng máy) | – | – |

\* Trừ khi router có cấu hình định tuyến multicast. Mạng trường thường không có.

**Kết luận:** chỉ cần **TCP 8888** (Agent) và **TCP 8080** (Admin App) tới được máy Server là có các chức năng chính: giám sát, khóa/mở, tin nhắn, Remote, lưới màn hình, Task Manager, thi, cảnh báo, lịch sử.

---

## 3. MA TRẬN CHỨC NĂNG THEO KỊCH BẢN MẠNG

| Chức năng | A. Cùng LAN | B. Khác subnet (định tuyến) | C. Internet + ZeroTier | D. Internet + Tailscale |
| :--- | :---: | :---: | :---: | :---: |
| Agent tự tìm Server | ✅ | ❌ (`--server`) | ✅ (dự phòng `--server`) | ❌ (`--server`) |
| Handshake, Online/Offline, CPU/RAM/Disk, biểu đồ, cảnh báo | ✅ | ✅ | ✅ | ✅ |
| Khóa/Mở khóa, Fail-safe 15s | ✅ | ✅ | ✅ | ✅ |
| Gửi tin nhắn, Reboot/Shutdown, Task Manager | ✅ | ✅ | ✅ | ✅ |
| Lưới màn hình (thumbnail) | ✅ | ✅ | ✅ (chậm hơn nếu mạng yếu) | ✅ |
| Remote Desktop 1-1 | ✅ ≥10 fps | ✅ | ⚠️ fps và độ trễ phụ thuộc tốc độ **upload** nhà sinh viên | ⚠️ như C |
| Phát bài giảng (Multicast) | ✅ | ⚠️ v1.8.1: gửi thẳng (unicast) – `docs/01` Mục 7.2 | ⚠️ chạy được, giật hơn; phụ thuộc upload nhà giáo viên | ⚠️ v1.8.1: gửi thẳng (unicast) + gói chào mở tường lửa – `docs/01` Mục 7.2; mỗi máy tốn ~1,5–3 Mbps upload của máy giảng viên |
| Thi Kiosk, chống gian lận, chấm điểm | ✅ | ✅ | ✅ | ✅ |
| Wake-on-LAN | ✅ | ❌ | ❌ | ❌ |
| Admin App ở máy khác máy Server | ✅ | ✅ | ✅ | ✅ |

Chỉ tiêu hiệu năng của `docs/08` (TC06 < 300 ms, TC07 < 250 ms, ≥ 10 fps) **chỉ cam kết trong LAN**. Qua Internet, ghi lại số đo thực tế làm tư liệu, không tính PASS/FAIL.

---

## 4. CÁC LUỒNG HOẠT ĐỘNG

### 4.1 Luồng thiết lập mạng ảo ZeroTier (làm 1 lần)
```mermaid
sequenceDiagram
    participant GV as Máy giáo viên (Server)
    participant ZT as my.zerotier.com (controller)
    participant SV as Máy sinh viên (Agent)
    GV->>ZT: Tạo Network (Private), ghi lại Network ID
    GV->>GV: Cài ZeroTier, Join Network ID
    SV->>SV: Cài ZeroTier, Join Network ID (GV gửi qua Zalo/Messenger)
    GV->>ZT: Tick "Auth" cho cả 2 Node ID
    ZT-->>GV: Cấp IP ảo 10.147.17.5
    ZT-->>SV: Cấp IP ảo 10.147.17.8
    GV->>SV: ping 10.147.17.8 (kiểm tra 2 chiều)
    Note over GV,SV: Từ đây 2 máy như cùng 1 switch: 10.147.17.0/24
```

### 4.2 Luồng Agent tự tìm Server qua mạng ảo (discovery)
```mermaid
sequenceDiagram
    participant A as Agent (10.147.17.8)
    participant N as Mạng ảo ZeroTier
    participant S as Server (10.147.17.5)
    A->>A: Liệt kê card IPv4 đang Up (Wi-Fi + ZeroTier)
    A->>N: LM_DISCOVER {nonce} → 255.255.255.255:8889, 10.147.17.255:8889, 192.168.1.255:8889, 127.0.0.1:8889
    N->>S: Broadcast tới mọi máy trong 10.147.17.0/24
    S->>S: Rate-limit 20/s/IP, tính proof = HMAC(secret, nonce|8888)
    S-->>A: LM_SERVER {nonce, tcpPort:8888, proof} (unicast)
    A->>A: So proof (hằng thời gian) → hợp lệ → host = IP nguồn 10.147.17.5
    A->>S: TCP connect 10.147.17.5:8888 → Handshake (Mục 4.4)
```
- Mỗi vòng gửi lại mỗi 2 s và kết thúc sau 6 s. Giữa các vòng nghỉ tăng dần tới tối đa 10 s, lặp mãi. Agent nhớ host lần trước; mất kết nối thì thử lại host đó trước, thất bại 3 lần liên tiếp mới dò lại (`docs/01` §8, `docs/04` §1a).
- Không tìm thấy, thường do broadcast bị chặn hoặc tường lửa Server thiếu UDP 8889 → dùng luồng 4.3.

### 4.3 Luồng chỉ định IP Server (khác subnet / VPN tầng 3 / dự phòng)
```mermaid
flowchart LR
    A[run_agent.bat --server 10.147.17.5 --room 1] --> B{Kết nối TCP 10.147.17.5:8888}
    B -- được --> C[Handshake → ONLINE]
    B -- lỗi --> D[Thử lại sau 3s + jitter 0–1s, mãi mãi]
    D --> B
```
Có thể ghi cố định vào `appsettings.json`: `"ServerHost": "10.147.17.5"`. Không dùng IPv6, không ghi `ip:port` vào `ServerHost` (cổng để ở `ServerPort`).

### 4.4 Luồng kết nối, giữ kết nối, gửi số liệu (giống hệt trong LAN)
```mermaid
sequenceDiagram
    participant A as Agent
    participant S as Server
    participant DB as PostgreSQL
    participant AD as Admin App
    A->>S: HANDSHAKE_REQ {mac, hostname, specs, secretToken, roomId}
    S->>S: So secretToken (hằng thời gian)
    S->>DB: Upsert computers theo MAC, status=ONLINE
    S-->>A: HANDSHAKE_RES {accepted, computerId}
    S-->>AD: STOMP /topic/computers/status (ONLINE)
    S->>A: StateRestorer: gửi lại LOCK / BROADCAST_START / START_EXAM nếu đang có
    loop mỗi 3s
        A->>S: PING
        S-->>A: PONG
    end
    loop mỗi 2s
        A->>S: METRICS_REPORT {cpu, ram, disk}
        S-->>AD: /topic/rooms/{id}/metrics
        S->>DB: lưu mẫu 30s + kiểm tra ngưỡng cảnh báo
    end
```
Ngưỡng thời gian và ảnh hưởng của mạng Internet:

| Ngưỡng | Giá trị | Qua VPN cần lưu ý |
| :--- | :---: | :--- |
| Agent coi kết nối chết khi không nhận gì | 9 s | Mạng chập chờn hơn 9 s → Agent tự kết nối lại (jitter 0–1 s) |
| Server đánh dấu OFFLINE | > 10 s không nhận gì | Thẻ máy có thể nháy OFFLINE → ONLINE khi mạng 4G yếu |
| **Fail-safe mở khóa** | ≥ 15 s không nhận gói từ Server | Mất mạng lâu → máy **tự mở khóa** (đúng thiết kế an toàn). Server bật lại / mạng có lại → tự khóa lại theo `lock_requested` |

### 4.5 Luồng ra lệnh từ xa (vd. Khóa máy) qua mạng ảo
```mermaid
sequenceDiagram
    participant AD as Admin App (bất kỳ đâu trong mạng ảo)
    participant S as Server
    participant A as Agent
    AD->>S: POST /api/v1/computers/commands {LOCK_SCREEN} + JWT
    S->>S: Kiểm quyền, lock phòng, ghi lock_requested=true, audit_logs
    S->>A: LOCK_MACHINE (0x0030) qua TCP 8888
    A->>A: Hiện LockScreen + hook bàn phím
    S-->>AD: 200 {dispatched:[id]} + STOMP status LOCKED
    Note over A,S: Mạng ảo rớt ≥15s → Agent Fail-safe mở khóa;<br/>kết nối lại → StateRestorer gửi lại LOCK_MACHINE
```

### 4.6 Luồng phát bài giảng qua ZeroTier (chỉ kịch bản C)
```mermaid
sequenceDiagram
    participant AD as Admin App (máy GV)
    participant S as Server
    participant N as ZeroTier (L2 ảo)
    participant A as Agent
    Note over AD: Cài đặt → Card mạng phát = IP ZeroTier (10.147.17.5)
    AD->>S: POST /rooms/{id}/broadcast/start
    S->>A: BROADCAST_START {group 239.255.42.99, port 5005} (TCP)
    A->>A: JoinMulticastGroup(group, IP cục bộ của kết nối TCP = IP ZeroTier)
    loop ~10 fps
        AD->>N: Chunk UDP ≤1212B (+ parity FEC) → 239.255.42.99:5005, TTL 2
        N->>A: ZeroTier nhân bản multicast tới các máy đã join
    end
```
- **Bắt buộc** chọn đúng card ZeroTier trong *Cài đặt → Card mạng phát bài giảng*. Chọn card Wi-Fi thì gói đi ra mạng nhà, Agent bên kia không nhận được.
- Agent tự join trên đúng card ZeroTier, vì nó join theo IP cục bộ của kết nối TCP tới Server (`docs/04` §11).
- Multicast qua ZeroTier được nhân bản và gửi unicast tới từng máy nhận ở tầng dưới. Vì vậy băng thông upload của máy giáo viên tăng theo số máy nhận. Ưu điểm O(1) của Benchmark 1 **chỉ đúng trong LAN thật**.

### 4.7 Luồng Admin App ở máy khác máy Server
Admin App chỉ cần tới được `http://<IP Server>:8080`: *Cài đặt → Địa chỉ Server* = `http://10.147.17.5:8080`. STOMP dùng cùng địa chỉ (`ws://…/ws-lab`). CSP của Admin App đã cho phép `http:`/`ws:` tới mọi host.

---

## 5. HƯỚNG DẪN TỪNG BƯỚC (KỊCH BẢN C – ZEROTIER)

### 5.1 Máy giáo viên (Server + Admin App)
1. Tạo tài khoản tại `https://my.zerotier.com` → **Create A Network**. Giữ *Access Control = Private*. Ghi lại **Network ID**.
2. Cài *ZeroTier One* cho Windows → biểu tượng khay → **Join New Network** → dán Network ID. Windows hỏi "discoverable" → **Yes**.
3. Trên trang mạng (my.zerotier.com) → mục *Members* → tick **Auth** cho máy mình. Ghi lại **Managed IP**, ví dụ `10.147.17.5`.
4. Chạy `scripts\setup_server_firewall.bat` bằng quyền Administrator (TCP 8888, 8080, UDP 8889).
5. Chạy Server: `scripts\run_server.bat`.
6. Admin App → *Cài đặt*:
   - **Địa chỉ Server** = `http://localhost:8080` (cùng máy) hoặc `http://10.147.17.5:8080`;
   - **Card mạng phát bài giảng** = `10.147.17.5`.
7. Gửi cho bạn: Network ID và thư mục `release\Agent\`. Thư mục này sinh ra bằng `scripts\build_release.bat` và chứa `LabAgent.exe` self-contained (không cần .NET) + `appsettings.json` có đúng `SecretToken`.

### 5.2 Máy sinh viên (Agent)
1. Cài *ZeroTier One* → **Join New Network** bằng Network ID được gửi → **Yes** cho "discoverable".
2. Báo giáo viên tick **Auth**. Đợi card ZeroTier có IP `10.147.17.x`: `ipconfig`, hoặc biểu tượng khay → network → *Managed Addresses*.
3. Kiểm tra đường tới Server: `scripts\check_connection.bat 10.147.17.5`. Phải thấy `ping OK` và `TCP 8888 OK`.
4. Chạy Agent:
   - Có mã nguồn: `scripts\run_agent.bat` (tự tìm Server). Không thấy sau khoảng 15 s → `scripts\run_agent.bat --server 10.147.17.5 --room 1`.
   - Chỉ có bản release: chạy `LabAgent.exe` (có thể thêm `--server 10.147.17.5`). Windows Firewall hỏi → **Allow**.
5. Trên Admin App của giáo viên, thẻ máy mang tên máy sinh viên hiện **ONLINE** trong ≤ 3 s sau khi kết nối.

> ⚠️ **Đồng ý trước khi chạy:** máy sinh viên sẽ chịu điều khiển thật (khóa màn hình, chặn phím khi thi, tắt máy, xem màn hình). Chỉ chạy trên máy phụ hoặc máy ảo của người đã đồng ý. Muốn dừng: Task Manager → kết thúc `LabAgent.exe`. Mất kết nối 15 s → tự mở khóa.

### 5.3 Kết thúc buổi thử
- Tắt `LabAgent.exe` trên máy sinh viên.
- Trên my.zerotier.com: bỏ *Auth* hoặc xóa member, hoặc xóa luôn Network.
- Nếu đã gửi `SecretToken` ra ngoài nhóm: đổi `AGENT_HANDSHAKE_SECRET` trong `.env` và `SecretToken` trong `appsettings.json` của các Agent.

### 5.4 Kịch bản B (khác subnet trong trường) và D (Tailscale)
- **B:** không cần cài gì thêm. Chỉ cần router cho phép TCP 8888/8080 giữa hai subnet. Agent chạy `--server <IP thật của Server>`. Hỏi bộ phận mạng nếu bị chặn.
- **D:** cả hai máy đăng nhập Tailscale cùng tài khoản/tailnet. Agent `--server <IP 100.x.y.z của Server>`. Multicast không đi qua Tailscale (Mục 1.5); từ v1.8.1 Admin App tự gửi thẳng hình tới máy khác mạng (`docs/01` Mục 7.2).

---

## 6. CHẨN ĐOÁN LỖI

### 6.1 Công cụ
- `scripts\check_connection.bat <IP Server>`, chạy trên máy Agent. Script làm các việc sau:
  - liệt kê card IPv4 và profile mạng;
  - kiểm tra ZeroTier;
  - `ping`;
  - kiểm tra TCP 8888 và TCP 8080 (`Test-NetConnection`).
- `zerotier-cli listnetworks` / `zerotier-cli peers` (Administrator), để xem trạng thái `OK` và đường kết nối `DIRECT` / `RELAY`.
- Log Agent: `%LOCALAPPDATA%\HybridLabMaster\logs\agent-yyyyMMdd.log`. Tìm các dòng chứa `Discovery` (dò tìm) và `Handshake` (bắt tay / bị từ chối).
- Log Server: dòng `Agent connected: <tên> [<MAC>] from <IP>`.

### 6.2 Bảng triệu chứng → nguyên nhân → cách xử lý
| Triệu chứng | Nguyên nhân thường gặp | Cách xử lý |
| :--- | :--- | :--- |
| Card ZeroTier không có IP | Chưa tick *Auth* | Tick Auth trên my.zerotier.com, đợi 10–30 s |
| `ping` không thông | Card ZeroTier đang ở profile Public, ICMP bị chặn; hoặc chưa Auth | Đổi Private; ping không thông nhưng TCP 8888 thông thì vẫn dùng được |
| `TCP 8888` FAIL | Server chưa chạy; thiếu rule tường lửa; phần mềm diệt virus chặn | Chạy `run_server.bat`, `setup_server_firewall.bat`; tạm tắt tường lửa của antivirus để thử |
| Agent mãi "Đang tìm máy chủ trong mạng LAN..." | Broadcast không qua (L3 VPN, khác subnet); thiếu UDP 8889 trên Server; tường lửa máy Agent chặn phản hồi | Dùng `--server <IP>`; chạy lại `setup_server_firewall.bat`; Allow `LabAgent.exe` |
| Kết nối được rồi bị ngắt ngay, log Server báo token sai | `SecretToken` khác `AGENT_HANDSHAKE_SECRET` | Chép đúng `appsettings.json` từ thư mục release |
| Máy hiện ONLINE rồi OFFLINE liên tục | Mạng chập chờn hơn 9–10 s; ZeroTier đang `RELAY` | Dùng mạng ổn định hơn (dây / Wi-Fi gần router), kiểm tra `zerotier-cli peers` |
| Thẻ máy có IP `10.147.x` nhưng MAC lạ | Đúng thiết kế: Agent lấy MAC của card dùng để nối Server (card ảo ZeroTier) | Không ảnh hưởng chức năng, chỉ Wake-on-LAN vô dụng (vốn không chạy qua Internet) |
| Agent tìm thấy Server qua IP lạ (`192.168.56.1`, `192.168.59.1`…) | Agent và Server **cùng một máy**, có card ảo VMware/VirtualBox | Chỉ xảy ra khi thử trên 1 máy. Dùng `--server 127.0.0.1` hoặc thử trên 2 máy thật |
| Không thấy bài giảng trên máy sinh viên | Admin App chọn sai card phát (Wi-Fi thay vì ZeroTier); Tailscale không có multicast; tường lửa Agent chặn UDP 5005 | Chọn card ZeroTier ở Cài đặt; `install_agent.bat` mở UDP 5005 hoặc Allow khi được hỏi |
| Remote Desktop rất giật | Upload nhà sinh viên thấp (Remote ~3–8 Mbps) | Giới hạn của Internet; ghi nhận số đo, không phải lỗi |

---

## 7. HIỆU NĂNG QUA INTERNET (ƯỚC TÍNH ĐỂ LẬP KẾ HOẠCH)

| Luồng | Băng thông ước tính / máy | Ghi chú |
| :--- | :--- | :--- |
| PING/PONG + METRICS | < 1 kbps | Chạy được cả trên 4G yếu |
| Lưới màn hình (thumbnail) | Trung bình ≤ ~250 kbps khi màn hình thay đổi, ~0 khi đứng yên | Mỗi ảnh ≤ 64 KB, khoảng 2 s/ảnh, bỏ ảnh không đổi |
| Remote Desktop 1-1 (JPEG 1280×720, ≤ 15 fps) | ~3–8 Mbps lúc màn hình chuyển động | Dùng **upload** của máy sinh viên. Bỏ frame tĩnh (ADR-013) nên lúc đứng yên gần 0 |
| Phát bài giảng | ≤ 5 Mbps **× số máy nhận** qua ZeroTier | Dùng **upload** của máy giáo viên. Trong LAN thì chỉ ≤ 5 Mbps tổng |

Số liệu ở bảng trên là ước tính từ thiết kế. Khi nghiệm thu TC20 phải đo lại bằng Task Manager → tab *Performance* → card ZeroTier, hoặc bằng Wireshark trên card đó.

---

## 8. BẢO MẬT KHI RA NGOÀI LAN

| Rủi ro | Biện pháp |
| :--- | :--- |
| Kênh TCP 8888 và HTTP 8080 không mã hóa | Chỉ đi qua VPN mã hóa đầu cuối (ZeroTier/Tailscale). **Cấm port forwarding** ra Internet. |
| Người lạ vào mạng ảo | Mạng ZeroTier để **Private**, chỉ tick Auth máy đã biết Node ID; xóa member sau buổi thử |
| Lộ `SecretToken` khi gửi thư mục Agent | Chỉ gửi trong nhóm. Lộ thì đổi secret (Mục 5.3); discovery dùng HMAC nên secret không đi trên mạng ở bước dò tìm (`docs/01` §8.4) |
| Server giả mạo trong mạng ảo | Agent kiểm `proof` HMAC trước khi gửi token (`docs/01` §8.4). Dùng `--server` thì Agent tin IP được chỉ định. |
| Tài khoản Admin mặc định `admin/Password@123` | **Đổi mật khẩu** (Admin App → menu tài khoản → Đổi mật khẩu) trước khi cho máy khác vào mạng |
| Máy sinh viên bị khóa cứng do mạng Internet rớt | Fail-safe 15 s (`docs/07` §1) mở khóa. Đã kiểm chứng trong LAN; TC21 kiểm lại qua VPN |
| Điều khiển máy người khác khi chưa đồng ý | Bắt buộc báo trước. `run_agent.bat` hiện cảnh báo và hỏi Y/N trước khi chạy |

---

## 9. GIỚI HẠN ĐÃ BIẾT
- Wake-on-LAN không chạy khác mạng (máy tắt không có VPN, router chặn broadcast).
- Phát bài giảng qua Internet không giữ được ưu điểm O(1) của multicast. Không dùng kết quả đo qua VPN cho Benchmark 1.
- Agent không hỗ trợ `ServerHost` là IPv6 (`docs/04` §1a). Tailscale/ZeroTier đều có IPv4 nên không ảnh hưởng.
- Thời gian hiển thị trên Admin App giả định cùng múi giờ với Server.
- Server không kiểm tra Agent ở cùng mạng hay khác mạng. Mọi kết nối có `SecretToken` đúng đều được nhận. Đây là chủ ý, để không cần cấu hình gì thêm.

---

## 10. KIỂM THỬ NGHIỆM THU KHÁC MẠNG (BỔ SUNG `docs/08`)

| Mã | Tính năng | Các bước & tiêu chuẩn ĐẠT |
| :---: | :--- | :--- |
| **TC18** | Kết nối khác mạng qua ZeroTier | Hai máy ở **hai mạng Internet khác nhau** (ví dụ Wi-Fi nhà + 4G hotspot), cùng mạng ZeroTier. `check_connection.bat <IP ZT Server>` → TCP 8888 và 8080 OK. Agent chạy **không tham số** → tự tìm Server (log Agent có IP `10.147.x`), thẻ máy ONLINE ≤ 3 s sau khi kết nối, CPU/RAM/Disk lệch ≤ 10 điểm % so với Task Manager của máy Agent. Đổi sang `--server <IP>` → cũng ONLINE. |
| **TC19** | Lệnh điều khiển khác mạng | Qua kịch bản TC18: Khóa → LockScreen hiện ≤ 3 s; Mở khóa; Gửi tin nhắn hiện popup; mở lưới màn hình thấy ảnh màn hình máy Agent; Task Manager từ xa liệt kê tiến trình; có bản ghi trong *Lịch sử lệnh*. |
| **TC20** | Hiệu năng qua Internet (đo, không chấm PASS/FAIL theo ngưỡng LAN) | Remote Desktop: ghi fps và độ trễ (đo như TC06). Phát bài giảng (card phát = IP ZeroTier): Agent hiện bài giảng, ghi fps / độ trễ / băng thông upload. Ghi `zerotier-cli peers` là `DIRECT` hay `RELAY`. Ghi kết quả vào bảng Mục 7 để đưa vào báo cáo. |
| **TC21** | Fail-safe khi mạng Internet rớt | Đang khóa máy Agent → máy Agent **ngắt Internet** (tắt Wi-Fi) 20 s → màn hình tự mở khóa trong 15–16 s; bật lại Wi-Fi → Agent tự kết nối lại (≤ 15 s sau khi ZeroTier có lại IP) và **tự khóa lại**. |

---

## 11. GỢI Ý ĐƯA VÀO BÁO CÁO
- **Chương 2 (Cơ sở lý thuyết):** Mục 1.1–1.7 (LAN/subnet, unicast–broadcast–multicast, NAT/CGNAT, VPN overlay L2 vs L3, UDP hole punching, MTU).
- **Chương 3 (Thiết kế):** bản đồ cổng (Mục 2), ma trận chức năng (Mục 3), sơ đồ luồng 4.2, 4.4, 4.6.
- **Chương 4 (Thực nghiệm):** kết quả TC18–TC21 và bảng hiệu năng Mục 7. So sánh multicast trong LAN (Benchmark 1) với qua ZeroTier để minh họa vì sao multicast chỉ hiệu quả trong LAN.
- **Hướng phát triển:** TLS cho kênh TCP/HTTP, HMAC challenge–response cho handshake (NICE TO HAVE còn lại), relay qua Server khi không có multicast (unicast fallback cho phát bài giảng).
