package vn.edu.vku.labmaster.service;

import com.fasterxml.jackson.databind.JsonNode;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import vn.edu.vku.labmaster.config.LabmasterProperties;
import vn.edu.vku.labmaster.dto.ApiException;
import vn.edu.vku.labmaster.dto.ComputerDtos.ComputerDto;
import vn.edu.vku.labmaster.dto.ComputerDtos.MetricsDto;
import vn.edu.vku.labmaster.dto.ComputerDtos.RoomDto;
import vn.edu.vku.labmaster.entity.Computer;
import vn.edu.vku.labmaster.entity.ComputerStatus;
import vn.edu.vku.labmaster.repository.ComputerRepository;
import vn.edu.vku.labmaster.repository.ComputerRoomRepository;
import vn.edu.vku.labmaster.tcp.ClientSession;
import vn.edu.vku.labmaster.tcp.SessionRegistry;
import vn.edu.vku.labmaster.websocket.ComputerStatusPublisher;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import java.util.Set;
import vn.edu.vku.labmaster.security.AuthUser;
import vn.edu.vku.labmaster.security.RoomAccessService;

/** Phòng máy, máy trạm, đăng ký máy khi handshake và dọn phiên khi mất kết nối. */
@Service
public class ComputerService {

    private static final Logger log = LoggerFactory.getLogger(ComputerService.class);

    private final ComputerRepository computers;
    private final ComputerRoomRepository rooms;
    private final SessionRegistry registry;
    private final MetricService metrics;
    private final RoomLocks roomLocks;
    private final ComputerStatusPublisher publisher;
    private final ExamService examService;
    private final LabmasterProperties props;
    private final ThumbnailService thumbnails;
    private final AlertService alerts;
    private RoomAccessService access;
    private ClassSessionService classSessions;
    private AppPolicyService appPolicies;

    /** v1.6 (setter – giữ test cũ): điểm danh khi máy ngắt kết nối; quên hạn mức APP_BLOCKED của máy. */
    @org.springframework.beans.factory.annotation.Autowired
    public void setV16(ClassSessionService classSessions, AppPolicyService appPolicies) {
        this.classSessions = classSessions;
        this.appPolicies = appPolicies;
    }

    private HandService hands;

    /** v1.11 (setter – giữ test cũ): máy bị đánh dấu OFFLINE → hạ tay (OFFLINE). */
    @org.springframework.beans.factory.annotation.Autowired
    public void setV111(HandService hands) {
        this.hands = hands;
    }

    private LockTimers lockTimers;
    private PowerTracker power;
    private ActivityTracker activityTracker;
    private ActivityLog activityLog;

    /** v1.12 (setter – giữ test cũ): activeApp / idleSeconds trong ComputerDto; OFFLINE + đóng đoạn ứng dụng khi mất kết nối. */
    @org.springframework.beans.factory.annotation.Autowired
    public void setV112(ActivityTracker activityTracker, ActivityLog activityLog) {
        this.activityTracker = activityTracker;
        this.activityLog = activityLog;
    }

    /** v1.7 (setter – giữ test cũ): hẹn tự mở khóa + lệnh nguồn đang đếm ngược, hiện trong ComputerDto. */
    @org.springframework.beans.factory.annotation.Autowired
    public void setV17(LockTimers lockTimers, PowerTracker power) {
        this.lockTimers = lockTimers;
        this.power = power;
    }

    /** Setter (không thêm vào constructor) để các test cũ dựng ComputerService không phải đổi. */
    @org.springframework.beans.factory.annotation.Autowired
    public void setRoomAccess(RoomAccessService access) {
        this.access = access;
    }

    public ComputerService(ComputerRepository computers, ComputerRoomRepository rooms, SessionRegistry registry,
                           MetricService metrics, RoomLocks roomLocks, ComputerStatusPublisher publisher,
                           ExamService examService, LabmasterProperties props,
                           ThumbnailService thumbnails, AlertService alerts) {
        this.computers = computers;
        this.rooms = rooms;
        this.registry = registry;
        this.metrics = metrics;
        this.roomLocks = roomLocks;
        this.publisher = publisher;
        this.examService = examService;
        this.props = props;
        this.thumbnails = thumbnails;
        this.alerts = alerts;
    }

    // ------------------------------------------------------------------ REST

    /**
     * v1.5: chỉ phòng được phân công (teacher không có phòng → []); ADMIN thấy tất cả kèm teacherUsernames
     * (teacher nhận null → không có trường này trong JSON).
     */
    public List<RoomDto> rooms(AuthUser user) {
        Set<Integer> allowed = access.accessibleRoomIds(user);
        Map<Integer, List<String>> teachers = allowed == null ? access.teacherUsernamesByRoom() : null;
        return rooms.findAll().stream()
                .filter(r -> allowed == null || allowed.contains(r.getId()))
                .sorted((a, b) -> a.getId().compareTo(b.getId()))
                .map(r -> new RoomDto(r.getId(), r.getRoomName(), r.getIpSubnet(), r.getDescription(),
                        computers.countByRoomId(r.getId()),
                        computers.countByRoomIdAndStatusNot(r.getId(), ComputerStatus.OFFLINE),
                        teachers == null ? null : teachers.getOrDefault(r.getId(), List.of()),
                        r.getLayoutRows(), r.getLayoutCols()))
                .toList();
    }

    public List<ComputerDto> computersInRoom(Integer roomId) {
        if (!rooms.existsById(roomId)) throw ApiException.notFound("Phòng máy " + roomId + " không tồn tại");
        return computers.findByRoomIdOrderByComputerNameAsc(roomId).stream().map(this::toDto).toList();
    }

    /** GET /computers/{id} (v1.3): cùng dạng với phần tử của GET /rooms/{roomId}/computers; không có → 404. */
    public ComputerDto computer(Integer id) {
        return toDto(require(id));
    }

    public Computer require(Integer id) {
        return computers.findById(id).orElseThrow(() -> ApiException.notFound("Không tìm thấy máy #" + id));
    }

    /** Máy phải đang có phiên TCP, ngược lại 409 COMPUTER_OFFLINE. */
    public ClientSession requireOnline(Computer c) {
        ClientSession s = registry.get(c.getId());
        if (s == null || s.isClosed()) {
            throw ApiException.conflict("COMPUTER_OFFLINE", "Máy " + c.getComputerName() + " đang offline");
        }
        return s;
    }

    private ComputerDto toDto(Computer c) {
        boolean online = registry.isOnline(c.getId());
        MetricService.Latest m = online ? metrics.latest(c.getId()) : null;
        // v1.12: null khi máy offline hoặc Agent cũ (docs/03 Mục 17.1)
        ActivityTracker.Latest act = online && activityTracker != null ? activityTracker.latest(c.getId()) : null;
        return new ComputerDto(c.getId(), c.getRoomId(), c.getComputerName(), c.getIpAddress(), c.getMacAddress(),
                c.getStatus(), c.getSpecsInfo(), c.getAgentVersion(), c.getLastHeartbeat(),
                m == null ? null : new MetricsDto(m.cpuPercent(), m.ramPercent(), m.diskPercent()),
                c.getSeatRow() == null ? null : c.getSeatRow().intValue(), c.getSeatCol() == null ? null : c.getSeatCol().intValue(),
                c.getWindowsUser(),
                lockTimers == null ? null : lockTimers.unlockAtLocal(c.getId()),
                power == null ? null : power.get(c.getId())
                        .map(p -> new vn.edu.vku.labmaster.dto.ComputerDtos.PendingPowerDto(p.action(), p.executeAtLocal()))
                        .orElse(null),
                c.isLockRequested(), // v1.8.4: ý định khóa (máy ngoại tuyến → "Sẽ khóa khi bật")
                act == null ? null : act.activeApp(), act == null ? null : act.idleSeconds(),
                act == null ? null : act.openApps()); // v1.22
    }

    // ------------------------------------------------------------------ TCP

    /** Upsert theo MAC. room_id chỉ gán khi đăng ký lần đầu (phòng không tồn tại → DEFAULT_ROOM_ID + WARN). */
    public Computer upsertOnHandshake(String mac, String name, String ip, Integer requestedRoom, String version, JsonNode specs) {
        return upsertOnHandshake(mac, name, ip, requestedRoom, version, specs, null);
    }

    /** @param windowsUser v1.6: tài khoản Windows đang chạy Agent (null = Agent cũ / không gửi). */
    public Computer upsertOnHandshake(String mac, String name, String ip, Integer requestedRoom, String version, JsonNode specs,
                                      String windowsUser) {
        Computer c = computers.findByMacAddress(mac).orElse(null);
        if (c == null) c = adoptByName(mac, name);
        if (c == null) {
            c = new Computer();
            c.setMacAddress(mac);
            Integer room = requestedRoom;
            if (room == null || !rooms.existsById(room)) {
                log.warn("Máy mới {} [{}] khai báo roomId={} không tồn tại → gán phòng mặc định {}",
                        name, mac, requestedRoom, props.defaultRoomId());
                room = props.defaultRoomId();
            }
            c.setRoomId(room);
            c.setStatus(ComputerStatus.OFFLINE);
        }
        c.setComputerName(name);
        c.setIpAddress(ip);
        if (specs != null && specs.isObject()) c.setSpecsInfo(specs);
        if (version != null) c.setAgentVersion(version.length() > 20 ? version.substring(0, 20) : version);
        c.setLastHeartbeat(LocalDateTime.now());
        c.setWindowsUser(windowsUser);
        return computers.save(c);
    }

    /**
     * v1.19: MAC chưa biết nhưng đã có máy CÙNG TÊN đang ngoại tuyến mà MAC cũ là của card ẢO (VMware / VirtualBox /
     * Hyper-V / Parallels / QEMU) hoặc toàn 0 → đó là CÙNG một máy: Agent cũ đã báo nhầm MAC card ảo (lỗi chọn card mạng,
     * đã sửa ở Agent v1.19), nay báo MAC card thật. Nhận lại máy cũ (giữ chỗ ngồi, phòng, lịch sử, phân công) và đổi MAC,
     * thay vì tạo máy thứ 2 trùng tên. Nhiều máy khớp → id nhỏ nhất (máy gốc). Máy đang online / MAC cũ là card thật → không
     * nhận (2 máy thật trùng tên vẫn là 2 máy).
     */
    private Computer adoptByName(String mac, String name) {
        if (name == null || name.isBlank() || isVirtualMac(mac)) return null;
        for (Computer old : computers.findByComputerNameIgnoreCaseOrderByIdAsc(name)) {
            if (old.getStatus() != ComputerStatus.OFFLINE || registry.get(old.getId()) != null) continue;
            if (!isVirtualMac(old.getMacAddress())) continue;
            log.info("Máy {} đổi MAC {} → {} (MAC cũ là card ảo) → nhận lại máy #{}", name, old.getMacAddress(), mac, old.getId());
            old.setMacAddress(mac);
            return old;
        }
        return null;
    }

    /** v1.19 (thuần): MAC của card mạng ảo theo OUI của hãng ảo hóa, hoặc toàn 0 / rỗng. */
    public static boolean isVirtualMac(String mac) {
        if (mac == null) return true;
        String m = mac.trim().toUpperCase().replace('-', ':');
        if (m.isEmpty() || m.equals("00:00:00:00:00:00")) return true;
        for (String oui : VIRTUAL_OUIS) if (m.startsWith(oui)) return true;
        return false;
    }

    private static final String[] VIRTUAL_OUIS = {
            "00:50:56", "00:0C:29", "00:05:69", "00:1C:14", // VMware
            "08:00:27", "0A:00:27",                         // VirtualBox
            "00:15:5D",                                     // Hyper-V / vEthernet
            "00:1C:42",                                     // Parallels
            "52:54:00",                                     // QEMU / KVM
    };

    /**
     * Dọn phiên (EOF/IOException ở luồng đọc hoặc OfflineScanner). Chạy đúng 1 lần mỗi phiên.
     * Phiên đã bị thay thế (cùng MAC nối lại) → không đụng DB.
     */
    public void onDisconnect(ClientSession session, String reason) {
        if (!session.markCleanedUp()) return;
        session.close();
        if (session.computerId() == null) return; // chưa handshake
        boolean current = registry.unregister(session);
        if (!current) return;
        Integer id = session.computerId();
        if (activityLog != null) activityLog.record(session, vn.edu.vku.labmaster.entity.ActivityType.OFFLINE,
                vn.edu.vku.labmaster.entity.ActivitySeverity.INFO, reason);
        LocalDateTime lostAt = LocalDateTime.ofInstant(session.lastSeen(), java.time.ZoneId.systemDefault());
        roomLocks.run(session.roomId(), () -> {
            if (registry.get(id) != null) return; // máy vừa kết nối lại trong lúc chờ lock
            // v1.19: dọn trạng thái trong bộ nhớ SAU khi chắc chắn máy chưa kết nối lại (trước đây dọn ngoài lock → phiên
            // mới vừa handshake trong khe hở bị xóa số đo / đoạn ứng dụng / cảnh báo / hạn mức APP_BLOCKED)
            metrics.forget(id);
            thumbnails.forget(id);
            thumbnails.onComputerOffline(session.roomId()); // v1.19: số máy giảm → có thể hạ bậc nhịp chụp
            if (activityTracker != null) activityTracker.onDisconnect(id, session.roomId()); // v1.12: đóng đoạn ứng dụng / IDLE
            alerts.onDisconnect(id); // v1.3: đóng cảnh báo tài nguyên OPEN của máy
            if (appPolicies != null) appPolicies.forget(id);
            Computer c = computers.findById(id).orElse(null);
            if (c == null) return;
            ComputerStatus previous = c.getStatus();
            computers.setStatus(id, ComputerStatus.OFFLINE);
            if (previous == ComputerStatus.IN_EXAM) examService.recordDisconnect(c, lostAt); // v1.19: mốc = gói cuối
            publisher.publishStatus(c, ComputerStatus.OFFLINE);
            if (classSessions != null) classSessions.onComputerOffline(id); // v1.6: đóng interval điểm danh
            if (hands != null) hands.onComputerOffline(id); // v1.11: hạ tay, cập nhật thứ tự hàng chờ
        });
        log.info("Agent disconnected: {} ({})", session.describe(), reason);
    }

    public void heartbeat(ClientSession s) {
        long now = System.currentTimeMillis();
        if (now - s.lastHeartbeatDbWriteMs() >= 10_000) { // ghi DB tối đa 1 lần / 10s / máy
            s.setLastHeartbeatDbWriteMs(now);
            computers.updateHeartbeat(s.computerId(), LocalDateTime.now());
        }
    }
}
