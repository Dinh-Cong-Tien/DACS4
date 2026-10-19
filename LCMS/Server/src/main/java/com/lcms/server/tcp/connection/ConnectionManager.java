package com.lcms.server.tcp.connection;

import java.util.Collection;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.stereotype.Component;

/** DeviceID → ClientConnection. Mỗi Agent đúng một connection. */
@Component
public class ConnectionManager {
    private final ConcurrentHashMap<Long, ClientConnection> byDevice = new ConcurrentHashMap<>();

    /** Đăng ký connection; nếu thiết bị đã có connection cũ thì đóng connection cũ. */
    public void register(ClientConnection conn) {
        ClientConnection old = byDevice.put(conn.deviceId(), conn);
        if (old != null && old != conn) old.close();
    }

    /** @return true nếu conn vẫn là connection hiện hành (và đã được gỡ). */
    public boolean remove(ClientConnection conn) {
        return conn.deviceId() != null && byDevice.remove(conn.deviceId(), conn);
    }

    public ClientConnection get(long deviceId) {
        ClientConnection c = byDevice.get(deviceId);
        return c != null && !c.isClosed() ? c : null;
    }

    public boolean isOnline(long deviceId) { return get(deviceId) != null; }

    public Collection<ClientConnection> all() { return byDevice.values(); }

    public int size() { return byDevice.size(); }

    public void disconnect(long deviceId) {
        ClientConnection c = byDevice.get(deviceId);
        if (c != null) c.close();
    }
}
