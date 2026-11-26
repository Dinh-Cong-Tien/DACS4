package vn.edu.vku.labmaster.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.scheduling.TaskScheduler;
import org.springframework.stereotype.Service;
import vn.edu.vku.labmaster.config.LabmasterProperties;
import vn.edu.vku.labmaster.dto.ApiException;
import vn.edu.vku.labmaster.repository.ComputerRoomRepository;
import vn.edu.vku.labmaster.security.AuthUser;
import vn.edu.vku.labmaster.security.RoomAccessService;
import vn.edu.vku.labmaster.tcp.ClientSession;
import vn.edu.vku.labmaster.tcp.Opcode;
import vn.edu.vku.labmaster.tcp.SessionRegistry;
import vn.edu.vku.labmaster.websocket.ComputerStatusPublisher;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDateTime;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.TreeSet;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ScheduledFuture;

/**
 * Trạng thái buổi phát bài giảng (trong bộ nhớ, docs/03 Mục 3). Cả Server chỉ 1 buổi phát tại một thời điểm.
 * Server KHÔNG chuyển tiếp hình – chỉ báo Agent mở/đóng cửa sổ xem (ADR-001).
 *
 * <p>v1.6 (F1 – Student Showcase): nguồn hình có thể là màn hình của MỘT máy sinh viên trong phòng
 * ({@code sourceComputerId}). Admin App lấy hình qua luồng Remote của máy đó rồi phát lại bằng pipeline Multicast như
 * thường; Server chỉ (1) loại máy nguồn khỏi danh sách nhận và (2) đổi nhãn minh bạch trên máy nguồn qua
 * {@code START_REMOTE {"showcase":true|false}}.
 */
@Service
public class BroadcastService {

    private static final Logger log = LoggerFactory.getLogger(BroadcastService.class);
    static final Duration OWNER_GRACE = Duration.ofSeconds(30);

    /** Máy nguồn của buổi chiếu màn hình sinh viên (đã kiểm thuộc phòng + online ở controller). */
    public record Source(Integer computerId, String computerName) {}

    /**
     * @param targets  v1.6: chỉ chiếu cho các máy này (đã chọn trên Dashboard); {@code null} = mọi máy trong phòng.
     * @param excluded v1.6: máy KHÔNG BAO GIỜ nhận (máy nguồn của showcase); áp cả cho máy kết nối lại. Rỗng = không loại.
     * @param source   v1.6: null = màn hình giáo viên (TEACHER), khác null = màn hình sinh viên (STUDENT).
     */
    public record Active(Integer roomId, String ownerClientId, String ownerUsername, Integer ownerUserId, Set<Integer> targets,
                         Set<Integer> excluded, Source source) {
        public Active(Integer roomId, String ownerClientId, String ownerUsername, Integer ownerUserId, Set<Integer> targets) {
            this(roomId, ownerClientId, ownerUsername, ownerUserId, targets, Set.of(), null);
        }

        public boolean includes(Integer computerId) {
            if (computerId != null && excluded != null && excluded.contains(computerId)) return false;
            return targets == null || (computerId != null && targets.contains(computerId));
        }

        public Integer sourceComputerId() {
            return source == null ? null : source.computerId();
        }
    }

    /**
     * v1.8.1: địa chỉ IPv4 + cổng UDP của máy Admin đang phát (docs/01 Mục 7.2). Gửi kèm BROADCAST_START để máy trạm ở
     * mạng khác (Tailscale, khác subnet – không có multicast) gửi gói chào ngược về → tường lửa Windows của máy trạm cho
     * hình gửi thẳng (unicast) đi vào. null = Admin không gửi → payload như cũ.
     */
    public record Senders(java.util.List<String> hosts, int port) {}

    private volatile Senders senders;

    private volatile Active active;
    private final Object stateLock = new Object();
    private final ConcurrentHashMap<String, ScheduledFuture<?>> autoStops = new ConcurrentHashMap<>();

    private final SessionRegistry registry;
    private final RoomLocks roomLocks;
    private final ComputerRoomRepository rooms;
    private final ComputerStatusPublisher publisher;
    private final AuditService audit;
    private final TaskScheduler scheduler;
    private final LabmasterProperties props;
    private final RoomAccessService access;
    private final RemoteSessionManager remote;
    private final ShowcaseState showcase;

    /** Giữ cho test cũ (không có showcase). */
    public BroadcastService(SessionRegistry registry, RoomLocks roomLocks, ComputerRoomRepository rooms,
                            ComputerStatusPublisher publisher, AuditService audit, TaskScheduler scheduler,
                            LabmasterProperties props, RoomAccessService access) {
        this(registry, roomLocks, rooms, publisher, audit, scheduler, props, access, new RemoteSessionManager(registry),
                new ShowcaseState());
    }

    @Autowired
    public BroadcastService(SessionRegistry registry, RoomLocks roomLocks, ComputerRoomRepository rooms,
                            ComputerStatusPublisher publisher, AuditService audit, TaskScheduler scheduler,
                            LabmasterProperties props, RoomAccessService access, RemoteSessionManager remote,
                            ShowcaseState showcase) {
        this.access = access;
        this.registry = registry;
        this.roomLocks = roomLocks;
        this.rooms = rooms;
        this.publisher = publisher;
        this.audit = audit;
        this.scheduler = scheduler;
        this.props = props;
        this.remote = remote;
        this.showcase = showcase;
    }

    /**
     * start / stop / autoStop chạy tuần tự trọn vẹn (kể cả bước gửi TCP + publish) – nếu không, một start chạy
     * xen với stop có thể gửi BROADCAST_START / publish active=true SAU khi stop đã xóa trạng thái.
     * Không phương thức nào được gọi lại vào đây từ trong lock phòng (startPayload/isActiveForRoom không dùng opLock).
     */
    private final Object opLock = new Object();

    public Map<String, Object> start(Integer roomId, String clientId, AuthUser user) {
        return start(roomId, null, clientId, user);
    }

    /** @param targets máy được chọn (đã kiểm thuộc phòng ở controller); null/rỗng = cả phòng. */
    public Map<String, Object> start(Integer roomId, Set<Integer> targets, String clientId, AuthUser user) {
        return start(roomId, targets, null, clientId, user);
    }

    /**
     * @param source v1.6: máy nguồn (showcase) – đã kiểm thuộc phòng + online ở controller; null = màn hình giáo viên.
     *               Máy nguồn luôn bị loại khỏi tập nhận; tập {@code targets} rỗng sau khi loại → 400.
     */
    public Map<String, Object> start(Integer roomId, Set<Integer> targets, Source source, String clientId, AuthUser user) {
        return start(roomId, targets, source, clientId, user, null);
    }

    /** v1.8.1: như trên + {@code senders} (địa chỉ máy Admin, có thể null) đưa vào payload BROADCAST_START. */
    public Map<String, Object> start(Integer roomId, Set<Integer> targets, Source source, String clientId, AuthUser user,
                                     Senders senders) {
        Set<Integer> t = targets == null || targets.isEmpty() ? null : new LinkedHashSet<>(targets);
        Set<Integer> excluded = Set.of();
        if (source != null) {
            excluded = Set.of(source.computerId());
            if (t != null) {
                t.remove(source.computerId());
                if (t.isEmpty()) throw ApiException.badRequest("Không còn máy nhận nào ngoài máy nguồn");
            }
        }
        Set<Integer> frozen = t == null ? null : Set.copyOf(t);
        synchronized (opLock) {
            Senders before = this.senders;
            this.senders = senders;
            try {
                return doStart(roomId, frozen, excluded, source, clientId, user);
            } catch (RuntimeException e) {
                this.senders = before; // 409 / 404: buổi phát đang chạy (của người khác) giữ nguyên địa chỉ của họ
                throw e;
            }
        }
    }

    public void stop(String clientId, boolean force, AuthUser user) {
        synchronized (opLock) {
            doStop(clientId, force, user);
        }
    }

    private Map<String, Object> doStart(Integer roomId, Set<Integer> targets, Set<Integer> excluded, Source source,
                                        String clientId, AuthUser user) {
        if (!rooms.existsById(roomId)) throw ApiException.notFound("Phòng máy " + roomId + " không tồn tại");
        Active previous;
        Active next = new Active(roomId, clientId, user.username(), user.id(), targets, excluded, source);
        synchronized (stateLock) {
            previous = active;
            if (previous != null && !previous.ownerClientId().equals(clientId)) {
                throw conflict(previous, "Đang có " + vn.edu.vku.labmaster.service.Terms.current().manager() + " " + previous.ownerUsername() + " trình chiếu ở phòng " + previous.roomId());
            }
            active = next;
        }
        cancelAutoStop(clientId);
        // Cùng chủ chuyển sang phòng khác → đóng cửa sổ xem ở phòng cũ
        if (previous != null && !previous.roomId().equals(roomId)) sendTo(previous, false);
        // Cùng chủ, cùng phòng nhưng đổi tập máy / đổi nguồn → máy không còn nhận phải thôi xem (và được mở khóa)
        else if (previous != null) sendStopToDropped(previous, next);
        // Đổi / bỏ máy nguồn → trả nhãn thường cho nguồn cũ (nếu còn người xem Remote)
        if (previous != null && !Objects.equals(previous.sourceComputerId(), next.sourceComputerId())) {
            releaseSource(previous);
        }
        showcase.set(next.sourceComputerId());
        if (source != null) sendShowcase(source.computerId(), true);
        int dispatched = sendTo(next, true);
        boolean isNew = previous == null || !previous.roomId().equals(roomId) || !Objects.equals(previous.targets(), targets)
                || !Objects.equals(previous.sourceComputerId(), next.sourceComputerId());
        if (isNew) {
            audit.log(user.id(), null, "BROADCAST_START", "roomId=" + roomId + ", dispatched=" + dispatched
                    + (targets == null ? "" : ", computers=" + new TreeSet<>(targets))
                    + (source == null ? "" : ", source=" + source.computerName()));
            log.info("Bắt đầu phát bài giảng phòng {} bởi {} (nguồn {}) → gửi BROADCAST_START {} máy", roomId, user.username(),
                    source == null ? "giáo viên" : source.computerName(), dispatched);
        } else {
            log.info("Gọi lại broadcast/start phòng {} (idempotent) → gửi lại BROADCAST_START {} máy", roomId, dispatched);
        }
        publish(true, next);
        Map<String, Object> r = new LinkedHashMap<>();
        r.put("dispatched", dispatched);
        r.put("computerIds", targets == null ? null : new TreeSet<>(targets));
        r.put("group", props.multicast().group());
        r.put("port", props.multicast().port());
        putSource(r, next);
        return r;
    }

    private void doStop(String clientId, boolean force, AuthUser user) {
        Active prev;
        synchronized (stateLock) {
            prev = active;
            if (prev == null) return; // không có buổi phát → idempotent
            // v1.5: phải được phân công phòng CỦA BUỔI PHÁT HIỆN TẠI (không phải roomId trên URL)
            if (!access.canAccessRoom(user, prev.roomId())) throw access.forbidden(user, "broadcast/stop roomId=" + prev.roomId());
            if (!prev.ownerClientId().equals(clientId) && !force) {
                throw conflict(prev, "Phiên trình chiếu đang do " + vn.edu.vku.labmaster.service.Terms.current().manager() + " " + prev.ownerUsername() + " phát. Gửi force=true để dừng.");
            }
            active = null;
        }
        cancelAutoStop(prev.ownerClientId());
        int n = sendTo(prev, false);
        releaseSource(prev);
        audit.log(user.id(), null, "BROADCAST_STOP", "roomId=" + prev.roomId() + (force && !prev.ownerClientId().equals(clientId) ? ", FORCE" : ""));
        log.info("Dừng phát bài giảng phòng {} bởi {} → gửi BROADCAST_STOP {} máy", prev.roomId(), user.username(), n);
        publish(false, prev);
    }

    /** STOMP CONNECT mang clientId → hủy hẹn tự dừng (Admin nối lại trong 30s). */
    public void onClientConnected(String clientId) {
        cancelAutoStop(clientId);
    }

    /** Chủ buổi phát mất STOMP → hẹn 30s tự dừng (Admin App crash không khóa vĩnh viễn). */
    public void onClientDisconnected(String clientId) {
        Active a = active;
        if (a == null || !a.ownerClientId().equals(clientId)) return;
        ScheduledFuture<?> f = scheduler.schedule(() -> autoStop(clientId), Instant.now().plus(OWNER_GRACE));
        ScheduledFuture<?> old = autoStops.put(clientId, f);
        if (old != null) old.cancel(false);
        log.info("Chủ buổi phát ({}) mất WebSocket → tự dừng sau {}s nếu không kết nối lại", a.ownerUsername(), OWNER_GRACE.toSeconds());
    }

    private void autoStop(String clientId) {
        synchronized (opLock) {
            doAutoStop(clientId);
        }
    }

    private void doAutoStop(String clientId) {
        autoStops.remove(clientId);
        Active prev;
        synchronized (stateLock) {
            prev = active;
            if (prev == null || !prev.ownerClientId().equals(clientId)) return;
            active = null;
        }
        sendTo(prev, false);
        releaseSource(prev);
        audit.log(null, null, "BROADCAST_STOP", "roomId=" + prev.roomId() + ", AUTO");
        log.warn("Tự dừng phát bài giảng phòng {}: Admin {} mất kết nối > {}s", prev.roomId(), prev.ownerUsername(), OWNER_GRACE.toSeconds());
        publish(false, prev);
    }

    /**
     * Thu hồi quyền (v1.5): chủ buổi phát không còn được phân công phòng đang phát → dừng như auto-stop.
     * @return true nếu đã dừng.
     */
    public boolean revokeIfOwnerLostAccess() {
        synchronized (opLock) {
            Active prev;
            synchronized (stateLock) {
                prev = active;
                if (prev == null || prev.ownerUserId() == null || access.canAccessRoom(prev.ownerUserId(), prev.roomId())) return false;
                active = null;
            }
            cancelAutoStop(prev.ownerClientId());
            sendTo(prev, false);
            releaseSource(prev);
            audit.log(prev.ownerUserId(), null, "BROADCAST_STOP", "roomId=" + prev.roomId() + ", REVOKED");
            log.warn("Thu hồi quyền: dừng phát bài giảng phòng {} của {}", prev.roomId(), prev.ownerUsername());
            publish(false, prev);
            return true;
        }
    }

    public boolean isActiveForRoom(Integer roomId) {
        Active a = active;
        return a != null && a.roomId().equals(roomId);
    }

    /** Máy này đang thuộc buổi chiếu (đúng phòng, nằm trong tập máy được chọn nếu có, không phải máy nguồn). */
    public boolean isActiveFor(Integer roomId, Integer computerId) {
        Active a = active;
        return a != null && a.roomId().equals(roomId) && a.includes(computerId);
    }

    /** Buổi phát hiện tại (null nếu không có) – chỉ đọc. */
    public Active current() {
        return active;
    }

    public Map<String, Object> startPayload() {
        Senders s = senders;
        if (s == null || s.hosts() == null || s.hosts().isEmpty()) {
            return Map.of("group", props.multicast().group(), "port", props.multicast().port());
        }
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("group", props.multicast().group());
        m.put("port", props.multicast().port());
        m.put("senderHosts", s.hosts());
        m.put("senderPort", s.port());
        return m;
    }

    /**
     * Gửi tới mọi máy đang kết nối trong phòng (hoặc chỉ các máy được chọn), kể cả LOCKED/IN_EXAM
     * (Agent ghi nhớ BroadcastRequested). Máy nguồn của showcase không bao giờ nhận.
     */
    private int sendTo(Active a, boolean start) {
        return roomLocks.call(a.roomId(), () -> {
            int n = 0;
            for (ClientSession s : registry.inRoom(a.roomId())) {
                if (!a.includes(s.computerId())) continue;
                boolean ok = start ? s.sendJson(Opcode.BROADCAST_START, startPayload()) : s.send(Opcode.BROADCAST_STOP);
                if (ok) n++;
            }
            return n;
        });
    }

    /** Máy có trong buổi chiếu cũ nhưng không có trong buổi chiếu mới (cùng phòng) → BROADCAST_STOP. */
    private void sendStopToDropped(Active previous, Active next) {
        if (previous.targets() == null && next.targets() == null && Objects.equals(previous.excluded(), next.excluded())) return;
        roomLocks.run(previous.roomId(), () -> {
            for (ClientSession s : registry.inRoom(previous.roomId())) {
                if (previous.includes(s.computerId()) && !next.includes(s.computerId())) s.send(Opcode.BROADCAST_STOP);
            }
        });
    }

    /**
     * Kết thúc vai trò máy nguồn: nếu máy còn người xem Remote → {@code START_REMOTE {"showcase":false}} (nhãn trở lại
     * "Giáo viên đang xem…"); không còn ai xem → không gửi gì (Admin App tự gọi remote/stop).
     */
    private void releaseSource(Active prev) {
        Integer src = prev.sourceComputerId();
        if (src == null) return;
        if (showcase.isSource(src)) showcase.set(null);
        if (remote.hasViewers(src)) sendShowcase(src, false);
    }

    private void sendShowcase(Integer computerId, boolean on) {
        ClientSession s = registry.get(computerId);
        if (s != null && !s.isClosed()) s.sendJson(Opcode.START_REMOTE, ShowcaseState.payload(on));
    }

    private void cancelAutoStop(String clientId) {
        ScheduledFuture<?> f = autoStops.remove(clientId);
        if (f != null) f.cancel(false);
    }

    private static void putSource(Map<String, Object> m, Active a) {
        m.put("source", a.source() == null ? "TEACHER" : "STUDENT");
        m.put("sourceComputerId", a.sourceComputerId());
        m.put("sourceComputerName", a.source() == null ? null : a.source().computerName());
    }

    private void publish(boolean isActive, Active a) {
        Map<String, Object> ev = new LinkedHashMap<>();
        ev.put("active", isActive);
        ev.put("roomId", a.roomId());
        ev.put("ownerUsername", a.ownerUsername());
        ev.put("computerIds", a.targets() == null ? null : new TreeSet<>(a.targets()));
        putSource(ev, a);
        ev.put("timestamp", LocalDateTime.now());
        publisher.send("/topic/broadcast", a.roomId(), ev);
    }

    private static ApiException conflict(Active a, String msg) {
        return new ApiException(HttpStatus.CONFLICT, "INVALID_STATE", msg,
                Map.of("ownerUsername", a.ownerUsername(), "roomId", a.roomId()));
    }
}
