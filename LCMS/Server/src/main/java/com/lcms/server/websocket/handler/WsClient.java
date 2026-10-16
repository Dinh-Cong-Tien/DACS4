package com.lcms.server.websocket.handler;

import com.lcms.server.security.AuthUser;
import com.lcms.server.security.PermissionService;
import java.util.Set;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.handler.ConcurrentWebSocketSessionDecorator;

/** Một kết nối WebSocket của Dashboard đã xác thực. */
public class WsClient {
    private static final long PERMISSION_TTL_MS = 15_000;
    private static final int DROP_THRESHOLD_BYTES = 768 * 1024;

    private final String id;
    private final ConcurrentWebSocketSessionDecorator session;
    private final AuthUser user;
    private volatile Set<Long> allowed;
    private volatile long allowedAt;

    public WsClient(String id, ConcurrentWebSocketSessionDecorator session, AuthUser user) {
        this.id = id;
        this.session = session;
        this.user = user;
    }

    public String id() { return id; }

    public AuthUser user() { return user; }

    public boolean isOpen() { return session.isOpen(); }

    public void invalidatePermissions() { allowedAt = 0; }

    public boolean canSee(long deviceId, PermissionService perms) {
        if (user.isAdmin()) return true;
        if (System.currentTimeMillis() - allowedAt > PERMISSION_TTL_MS || allowed == null) {
            allowed = perms.allowedDeviceIds(user);
            allowedAt = System.currentTimeMillis();
        }
        return allowed != null && allowed.contains(deviceId);
    }

    /** Gửi bình thường. Lỗi/quá tải → đóng kết nối (client sẽ tự kết nối lại). */
    public void send(String json) {
        if (!session.isOpen()) return;
        try {
            session.sendMessage(new TextMessage(json));
        } catch (Exception e) {
            try { session.close(); } catch (Exception ignored) { }
        }
    }

    /** Gửi có thể bỏ qua (frame màn hình): nếu client đang chậm thì bỏ frame thay vì dồn bộ đệm. */
    public void sendDroppable(String json) {
        if (!session.isOpen() || session.getBufferSize() > DROP_THRESHOLD_BYTES) return;
        send(json);
    }
}
