package vn.edu.vku.labmaster.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import vn.edu.vku.labmaster.tcp.ClientSession;
import vn.edu.vku.labmaster.tcp.Opcode;
import vn.edu.vku.labmaster.tcp.SessionRegistry;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.BiPredicate;

/**
 * Người xem remote theo cặp (clientId, computerId) – docs/03 Mục 2.6.
 * Gắn với Admin, KHÔNG gắn với kết nối Agent: Agent rớt rồi nối lại vẫn được gửi lại START_REMOTE.
 * v1.5: mỗi người xem nhớ userId sở hữu → chặn INPUT_EVENT của người không mở phiên, và thu hồi phiên khi mất quyền.
 */
@Service
public class RemoteSessionManager {

    private static final Logger log = LoggerFactory.getLogger(RemoteSessionManager.class);

    /** Một phiên remote đang mở (để thu hồi / ghi audit). */
    public record Viewer(String clientId, Integer computerId, Integer userId) {}

    private final ConcurrentHashMap<Integer, Map<String, Integer>> viewers = new ConcurrentHashMap<>(); // computerId → clientId → userId
    private final SessionRegistry registry;
    private ShowcaseState showcase = new ShowcaseState();

    private ActivityLog activity;

    /** v1.12 (setter – giữ test cũ): REMOTE_START / REMOTE_STOP vào dòng thời gian (detail = người xem). */
    @org.springframework.beans.factory.annotation.Autowired
    public void setV112(ActivityLog activity) {
        this.activity = activity;
    }

    private RemoteQualityController quality;

    /** v1.18 (setter – giữ test cũ): REMOTE_QUALITY ngay sau START_REMOTE, quên mức chất lượng khi hết người xem. */
    @org.springframework.beans.factory.annotation.Autowired
    public void setV118(RemoteQualityController quality) {
        this.quality = quality;
    }

    /** v1.12: requestId CLIPBOARD_GET đang chờ – khóa "computerId:requestId" → hạn (ms). */
    private final ConcurrentHashMap<String, Long> clipboardRequests = new ConcurrentHashMap<>();
    static final long CLIPBOARD_REQUEST_TTL_MS = 30_000;
    private static final java.security.SecureRandom RANDOM = new java.security.SecureRandom();

    public RemoteSessionManager(SessionRegistry registry) {
        this.registry = registry;
    }

    /** v1.6: máy nguồn của buổi chiếu màn hình sinh viên nhận START_REMOTE {"showcase":true} (setter: giữ test cũ). */
    @org.springframework.beans.factory.annotation.Autowired
    public void setShowcase(ShowcaseState showcase) {
        this.showcase = showcase;
    }

    /**
     * Gọi khi máy đã được kiểm tra online. Idempotent với cùng cặp.
     * @return true nếu cặp (clientId, computerId) MỚI được thêm (để ghi audit REMOTE_START).
     */
    public boolean addViewer(String clientId, Integer computerId, ClientSession session, Integer userId) {
        boolean[] added = {false};
        // Thêm trong compute (nguyên tử) – tránh thêm vào tập vừa bị removeViewer gỡ khỏi map
        viewers.compute(computerId, (k, map) -> {
            if (map == null) map = new ConcurrentHashMap<>();
            Integer prev = map.put(clientId, userId == null ? -1 : userId);
            added[0] = prev == null;
            return map;
        });
        showcase.sendStartRemote(session, computerId);
        if (quality != null && session != null) quality.onStartRemote(session); // v1.18: mức chất lượng của phiên
        if (added[0] && activity != null) {
            activity.recordViewer(computerId, session == null ? null : session.roomId(),
                    vn.edu.vku.labmaster.entity.ActivityType.REMOTE_START, userId);
        }
        return added[0];
    }

    /** @return true nếu cặp tồn tại và đã được gỡ. */
    public boolean removeViewer(String clientId, Integer computerId) {
        boolean[] nowEmpty = {false};
        boolean[] removed = {false};
        Integer[] removedUser = {null};
        viewers.computeIfPresent(computerId, (k, map) -> {
            removedUser[0] = map.remove(clientId);
            removed[0] = removedUser[0] != null;
            if (map.isEmpty()) {
                nowEmpty[0] = true;
                return null;
            }
            return map;
        });
        ClientSession s = registry.get(computerId);
        if (nowEmpty[0]) {
            if (s != null) s.send(Opcode.STOP_REMOTE);
            clipboardRequests.keySet().removeIf(key -> key.startsWith(computerId + ":"));
            if (quality != null) quality.reset(computerId); // v1.18: phiên sau bắt đầu lại ở mức 0 / mức của chế độ
        }
        if (removed[0] && activity != null) {
            activity.recordViewer(computerId, s == null ? null : s.roomId(),
                    vn.edu.vku.labmaster.entity.ActivityType.REMOTE_STOP, removedUser[0]);
        }
        return removed[0];
    }

    /** Admin ngắt STOMP → xóa mọi phiên remote của clientId này. */
    public void removeClient(String clientId) {
        List<Integer> ids = viewers.entrySet().stream()
                .filter(e -> e.getValue().containsKey(clientId))
                .map(Map.Entry::getKey)
                .toList();
        for (Integer id : ids) {
            removeViewer(clientId, id);
        }
        if (!ids.isEmpty()) log.info("Admin {} ngắt WebSocket → dừng remote {} máy", clientId, ids.size());
    }

    /**
     * Thu hồi quyền (v1.5): gỡ mọi phiên mà {@code allowed(userId, computerId)} = false.
     * @return các phiên đã gỡ.
     */
    public List<Viewer> revokeIf(BiPredicate<Integer, Integer> allowed) {
        List<Viewer> out = new ArrayList<>();
        for (Viewer v : snapshot()) {
            if (!allowed.test(v.userId(), v.computerId()) && removeViewer(v.clientId(), v.computerId())) out.add(v);
        }
        return out;
    }

    public List<Viewer> snapshot() {
        List<Viewer> out = new ArrayList<>();
        viewers.forEach((cid, map) -> map.forEach((client, uid) -> out.add(new Viewer(client, cid, uid))));
        return out;
    }

    /** userId đang mở phiên remote (clientId, computerId), null nếu không có. */
    public Integer viewerUser(String clientId, Integer computerId) {
        if (clientId == null || computerId == null) return null;
        Map<String, Integer> m = viewers.get(computerId);
        return m == null ? null : m.get(clientId);
    }

    /** v1.12: sinh requestId cho CLIPBOARD_GET (docs/03 17.4) và nhớ 30 s để chỉ nhận CLIPBOARD_DATA trả lời đúng yêu cầu. */
    public String newClipboardRequest(Integer computerId) {
        long now = System.currentTimeMillis();
        clipboardRequests.values().removeIf(exp -> exp < now); // dọn yêu cầu quá hạn
        String id = "c-" + Long.toHexString(RANDOM.nextLong() & 0xFFFFFFFFFFFFL);
        clipboardRequests.put(computerId + ":" + id, now + CLIPBOARD_REQUEST_TTL_MS);
        return id;
    }

    /** @return true (và xóa) nếu requestId đang chờ của máy này, chưa quá hạn. */
    public boolean takeClipboardRequest(Integer computerId, String requestId) {
        if (computerId == null || requestId == null) return false;
        Long exp = clipboardRequests.remove(computerId + ":" + requestId);
        return exp != null && exp >= System.currentTimeMillis();
    }

    public boolean hasViewers(Integer computerId) {
        Map<String, Integer> s = viewers.get(computerId);
        return s != null && !s.isEmpty();
    }
}
