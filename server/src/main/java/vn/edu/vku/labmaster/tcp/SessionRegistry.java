package vn.edu.vku.labmaster.tcp;

import org.springframework.stereotype.Component;

import java.util.Collection;
import java.util.List;
import java.util.concurrent.ConcurrentHashMap;

/** Phiên Agent đang kết nối, tra theo MAC và theo computerId. */
@Component
public class SessionRegistry {

    private final ConcurrentHashMap<String, ClientSession> byMac = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<Integer, ClientSession> byComputerId = new ConcurrentHashMap<>();

    /**
     * Đăng ký phiên đã handshake. Cùng MAC còn phiên cũ → đánh dấu replaced, thay bằng phiên mới rồi đóng phiên cũ.
     * @return phiên cũ (đã bị đóng) hoặc null
     */
    public ClientSession register(ClientSession session) {
        ClientSession old = byMac.put(session.mac(), session);
        ClientSession oldById = byComputerId.put(session.computerId(), session);
        if (oldById != null && oldById != old && oldById != session) {
            oldById.markReplaced();
            oldById.close();
        }
        if (old != null && old != session) {
            old.markReplaced();
            old.close();
            return old;
        }
        return null;
    }

    /**
     * Xóa CÓ ĐIỀU KIỆN – chỉ xóa nếu map vẫn trỏ tới đúng phiên này.
     * @return true nếu phiên này vẫn là phiên đã đăng ký (chưa bị thay thế)
     */
    public boolean unregister(ClientSession session) {
        boolean removed = false;
        if (session.mac() != null) removed |= byMac.remove(session.mac(), session);
        if (session.computerId() != null) removed |= byComputerId.remove(session.computerId(), session);
        return removed && !session.isReplaced();
    }

    public ClientSession get(Integer computerId) {
        return computerId == null ? null : byComputerId.get(computerId);
    }

    public boolean isOnline(Integer computerId) {
        ClientSession s = get(computerId);
        return s != null && !s.isClosed();
    }

    public Collection<ClientSession> all() {
        return byComputerId.values();
    }

    public List<ClientSession> inRoom(Integer roomId) {
        return byComputerId.values().stream()
                .filter(s -> roomId.equals(s.roomId()) && !s.isClosed())
                .toList();
    }

    public int size() {
        return byComputerId.size();
    }
}
