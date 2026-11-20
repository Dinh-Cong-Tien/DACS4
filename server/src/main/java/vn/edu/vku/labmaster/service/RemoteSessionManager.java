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
        return added[0];
    }

    /** @return true nếu cặp tồn tại và đã được gỡ. */
    public boolean removeViewer(String clientId, Integer computerId) {
        boolean[] nowEmpty = {false};
        boolean[] removed = {false};
        viewers.computeIfPresent(computerId, (k, map) -> {
            removed[0] = map.remove(clientId) != null;
            if (map.isEmpty()) {
                nowEmpty[0] = true;
                return null;
            }
            return map;
        });
        if (nowEmpty[0]) {
            ClientSession s = registry.get(computerId);
            if (s != null) s.send(Opcode.STOP_REMOTE);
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

    public boolean hasViewers(Integer computerId) {
        Map<String, Integer> s = viewers.get(computerId);
        return s != null && !s.isEmpty();
    }
}
