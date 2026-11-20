package vn.edu.vku.labmaster.security;

import org.springframework.stereotype.Component;

import java.util.concurrent.ConcurrentHashMap;

/**
 * stompSessionId → userId (v1.5). Ghi lúc CONNECT đã xác thực (StompAuthInterceptor), xóa lúc DISCONNECT
 * (WsEventListener – SessionDisconnectEvent luôn bắn, kể cả khi mất mạng). Bộ lọc chiều ra tra user ở đây vì frame
 * MESSAGE của SimpleBroker không mang Principal. Session không có trong bảng → mọi frame MESSAGE bị bỏ (fail-closed).
 */
@Component
public class StompSessionUsers {

    private final ConcurrentHashMap<String, Integer> users = new ConcurrentHashMap<>();

    public void put(String sessionId, Integer userId) {
        if (sessionId != null && userId != null) users.put(sessionId, userId);
    }

    public Integer get(String sessionId) {
        return sessionId == null ? null : users.get(sessionId);
    }

    public void remove(String sessionId) {
        if (sessionId != null) users.remove(sessionId);
    }

    public int size() {
        return users.size();
    }
}
