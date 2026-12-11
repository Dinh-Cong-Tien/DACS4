package vn.edu.vku.labmaster.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import vn.edu.vku.labmaster.dto.ApiException;
import vn.edu.vku.labmaster.repository.ComputerRoomRepository;
import vn.edu.vku.labmaster.tcp.ClientSession;
import vn.edu.vku.labmaster.tcp.Opcode;
import vn.edu.vku.labmaster.tcp.SessionRegistry;
import vn.edu.vku.labmaster.websocket.ComputerStatusPublisher;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Lưới giám sát màn hình (v1.2 – docs/03 Mục 2.7, docs/01 opcode 0x0014–0x0016).
 *
 * <p>Mỗi Admin ({@code clientId}) xem lưới của tối đa 1 phòng. Phòng chuyển 0 → 1 người xem → gửi
 * {@code START_THUMBNAILS} cho các máy online của phòng; về 0 → {@code STOP_THUMBNAILS}. Ảnh mới nhất của mỗi máy
 * được giữ trong bộ nhớ (1 ảnh / máy, ≤ 64 KB) để Dashboard vừa mở hiện hình ngay.
 *
 * <p>Mọi thay đổi người xem + gửi lệnh chạy trong {@code lock} (thao tác hiếm, gửi TCP nhanh) để START/STOP của
 * cùng một phòng không đảo thứ tự. Lock này không bao giờ lấy lock phòng hay lock khác → không deadlock.
 */
@Service
public class ThumbnailService {

    private static final Logger log = LoggerFactory.getLogger(ThumbnailService.class);
    public static final int MAX_BYTES = 64 * 1024;
    /** Tham số mặc định (phòng 11–30 máy), giữ để tương thích. */
    public static final Map<String, Object> START_PARAMS = Map.of("intervalMs", 2000, "width", 320);

    /**
     * v1.7 – nhịp chụp / độ rộng ảnh thích ứng theo số máy đang online của phòng để băng thông Server ↔ Admin không
     * tăng tuyến tính: ≤ 10 máy → 1,5 s / 360 px (nét, mượt); 11–30 → 2 s / 320 px; &gt; 30 → 3 s / 288 px
     * (≈ 30 KB/s cho 40 máy thay vì ≈ 60 KB/s). Agent kẹp lại 1000–10000 ms, 160–480 px (docs/01 §3).
     */
    public static Map<String, Object> paramsFor(int onlineInRoom) {
        if (onlineInRoom <= 10) return Map.of("intervalMs", 1500, "width", 360);
        if (onlineInRoom <= 30) return START_PARAMS;
        return Map.of("intervalMs", 3000, "width", 288);
    }

    /** Tham số hiện tại của phòng (theo số phiên TCP đang mở). */
    public Map<String, Object> paramsForRoom(Integer roomId) {
        return paramsFor(registry.inRoom(roomId).size());
    }

    /** Bậc tham số đã gửi cho từng phòng đang được xem (để gửi lại khi số máy vượt ngưỡng). */
    private final ConcurrentHashMap<Integer, Map<String, Object>> sentParams = new ConcurrentHashMap<>();

    public record Thumb(Integer computerId, Integer roomId, String jpegBase64, LocalDateTime timestamp) {}

    private final SessionRegistry registry;
    private final ComputerRoomRepository rooms;
    private final ComputerStatusPublisher publisher;

    private final Object lock = new Object();
    private final ConcurrentHashMap<String, Integer> watching = new ConcurrentHashMap<>(); // clientId → roomId
    private final ConcurrentHashMap<String, Integer> owners = new ConcurrentHashMap<>();   // clientId → userId (v1.5)
    private final ConcurrentHashMap<Integer, Thumb> latest = new ConcurrentHashMap<>();   // computerId → ảnh

    private final AuditService audit;

    public ThumbnailService(SessionRegistry registry, ComputerRoomRepository rooms, ComputerStatusPublisher publisher,
                            AuditService audit) {
        this.registry = registry;
        this.rooms = rooms;
        this.publisher = publisher;
        this.audit = audit;
    }

    /**
     * userId = người gọi (đã qua kiểm tra phân công phòng). Audit THUMBNAILS_START khi user BẮT ĐẦU xem lưới phòng này
     * (user đã có một cửa sổ khác cùng xem phòng đó → không ghi lặp; không bao giờ ghi theo frame).
     */
    public void start(Integer roomId, String clientId, Integer userId) {
        if (!rooms.existsById(roomId)) throw ApiException.notFound("Phòng máy " + roomId + " không tồn tại");
        Integer stoppedRoom = null;
        Integer prevOwner;
        boolean audited;
        synchronized (lock) {
            prevOwner = owners.get(clientId);
            boolean userAlreadyWatching = userWatches(userId, roomId);
            Integer prev = watching.put(clientId, roomId);
            if (userId != null) owners.put(clientId, userId);
            if (roomId.equals(prev) && java.util.Objects.equals(prevOwner, userId)) return; // idempotent
            audited = !userAlreadyWatching;
            if (prev != null && !roomId.equals(prev)) {
                if (!isWatched(prev)) stopRoom(prev);
                if (!userWatches(prevOwner, prev)) stoppedRoom = prev;
            }
            if (watcherCount(roomId) == 1) {
                int n = sendToRoom(roomId, true);
                log.info("Lưới giám sát phòng {}: có người xem → gửi START_THUMBNAILS {} máy", roomId, n);
            }
        }
        if (stoppedRoom != null && prevOwner != null) audit.log(prevOwner, null, "THUMBNAILS_STOP", "roomId=" + stoppedRoom);
        if (audited && userId != null) audit.log(userId, null, "THUMBNAILS_START", "roomId=" + roomId);
    }

    public void stop(Integer roomId, String clientId) {
        Integer owner;
        boolean removed;
        synchronized (lock) {
            owner = owners.get(clientId);
            removed = watching.remove(clientId, roomId);
            if (removed) {
                owners.remove(clientId);
                if (!isWatched(roomId)) stopRoom(roomId);
            }
        }
        if (removed && owner != null && !userWatchesUnlocked(owner, roomId)) {
            audit.log(owner, null, "THUMBNAILS_STOP", "roomId=" + roomId);
        }
    }

    /** Admin ngắt WebSocket → bỏ lượt xem của clientId. */
    public void removeClient(String clientId) {
        Integer prev, owner;
        synchronized (lock) {
            owner = owners.remove(clientId);
            prev = watching.remove(clientId);
            if (prev != null && !isWatched(prev)) stopRoom(prev);
        }
        if (prev != null && owner != null && !userWatchesUnlocked(owner, prev)) {
            audit.log(owner, null, "THUMBNAILS_STOP", "roomId=" + prev + ", WebSocket ngắt");
        }
    }

    /**
     * Thu hồi quyền (v1.5): bỏ mọi lượt xem mà {@code allowed(userId, roomId)} = false (kể cả lượt xem không rõ chủ).
     * @return số lượt xem đã bỏ.
     */
    public int revokeIf(java.util.function.BiPredicate<Integer, Integer> allowed) {
        List<Integer[]> revoked = new ArrayList<>();
        synchronized (lock) {
            for (Map.Entry<String, Integer> e : List.copyOf(watching.entrySet())) {
                Integer owner = owners.get(e.getKey());
                if (owner != null && allowed.test(owner, e.getValue())) continue;
                if (watching.remove(e.getKey(), e.getValue())) {
                    owners.remove(e.getKey());
                    if (!isWatched(e.getValue())) stopRoom(e.getValue());
                    revoked.add(new Integer[]{owner, e.getValue()});
                }
            }
        }
        for (Integer[] r : revoked) {
            if (r[0] != null) audit.log(r[0], null, "THUMBNAILS_STOP", "roomId=" + r[1] + ", REVOKED");
            log.warn("Thu hồi quyền: dừng lưới giám sát phòng {} của user {}", r[1], r[0]);
        }
        return revoked.size();
    }

    private boolean userWatches(Integer userId, Integer roomId) {
        if (userId == null) return false;
        return watching.entrySet().stream()
                .anyMatch(e -> roomId.equals(e.getValue()) && userId.equals(owners.get(e.getKey())));
    }

    private boolean userWatchesUnlocked(Integer userId, Integer roomId) {
        synchronized (lock) {
            return userWatches(userId, roomId);
        }
    }

    public boolean isWatched(Integer roomId) {
        return roomId != null && watching.containsValue(roomId);
    }

    /** THUMBNAIL_FRAME từ Agent. */
    public void onFrame(ClientSession session, byte[] jpeg) {
        Integer id = session.computerId();
        Integer roomId = session.roomId();
        if (id == null || jpeg.length == 0 || jpeg.length > MAX_BYTES || !isWatched(roomId)) return;
        Thumb t = new Thumb(id, roomId, Base64.getEncoder().encodeToString(jpeg), LocalDateTime.now());
        latest.put(id, t);
        publisher.send("/topic/rooms/" + roomId + "/thumbnails", roomId, toMap(t));
    }

    /** Ảnh mới nhất của các máy đang online trong phòng. */
    public List<Map<String, Object>> snapshot(Integer roomId) {
        List<Map<String, Object>> out = new ArrayList<>();
        for (ClientSession s : registry.inRoom(roomId)) {
            Thumb t = latest.get(s.computerId());
            if (t != null && roomId.equals(t.roomId())) out.add(toMap(t));
        }
        return out;
    }

    /** Máy mất kết nối → bỏ ảnh cũ. */
    public void forget(Integer computerId) {
        if (computerId != null) latest.remove(computerId);
    }

    /**
     * v1.7: máy vừa kết nối (StateRestorer) vào phòng đang được xem. Gửi START với tham số theo số máy hiện tại; nếu
     * số máy vừa vượt ngưỡng sang bậc khác → gửi lại START (idempotent, chỉ đổi tham số) cho cả phòng.
     */
    public void onComputerOnline(ClientSession session) {
        Integer roomId = session.roomId();
        if (!isWatched(roomId)) return;
        synchronized (lock) {
            if (!isWatched(roomId)) return;
            Map<String, Object> p = paramsForRoom(roomId);
            if (!p.equals(sentParams.get(roomId))) {
                int n = sendToRoom(roomId, true);
                log.info("Lưới giám sát phòng {}: số máy đổi bậc → gửi lại START_THUMBNAILS {} máy ({})", roomId, n, p);
            } else {
                session.sendJson(Opcode.START_THUMBNAILS, p);
            }
        }
    }

    /**
     * v1.19: máy của phòng vừa mất kết nối (ComputerService.onDisconnect, sau khi đã gỡ khỏi registry). Trước đây bậc
     * tham số chỉ được xét lại khi có máy VÀO → phòng 31 máy rơi về 5 máy vẫn chụp 3 s / 288 px mãi. Số máy online
     * đổi bậc → gửi lại START (idempotent, chỉ đổi tham số) cho các máy còn lại.
     */
    public void onComputerOffline(Integer roomId) {
        if (!isWatched(roomId)) return;
        synchronized (lock) {
            if (!isWatched(roomId)) return;
            Map<String, Object> p = paramsForRoom(roomId);
            if (!p.equals(sentParams.get(roomId))) {
                int n = sendToRoom(roomId, true);
                log.info("Lưới giám sát phòng {}: máy rời phòng, số máy đổi bậc → gửi lại START_THUMBNAILS {} máy ({})", roomId, n, p);
            }
        }
    }

    private void stopRoom(Integer roomId) {
        sentParams.remove(roomId);
        int n = sendToRoom(roomId, false);
        latest.values().removeIf(t -> roomId.equals(t.roomId()));
        log.info("Lưới giám sát phòng {}: không còn người xem → gửi STOP_THUMBNAILS {} máy", roomId, n);
    }

    private int sendToRoom(Integer roomId, boolean start) {
        int n = 0;
        Map<String, Object> params = start ? paramsForRoom(roomId) : null;
        if (start) sentParams.put(roomId, params);
        for (ClientSession s : registry.inRoom(roomId)) {
            boolean ok = start ? s.sendJson(Opcode.START_THUMBNAILS, params) : s.send(Opcode.STOP_THUMBNAILS);
            if (ok) n++;
        }
        return n;
    }

    private long watcherCount(Integer roomId) {
        return watching.values().stream().filter(roomId::equals).count();
    }

    private static Map<String, Object> toMap(Thumb t) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("computerId", t.computerId());
        m.put("jpegBase64", t.jpegBase64());
        m.put("timestamp", t.timestamp());
        return m;
    }
}
