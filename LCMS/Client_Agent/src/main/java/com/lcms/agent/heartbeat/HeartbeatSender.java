package com.lcms.agent.heartbeat;

import com.lcms.agent.lifecycle.LifecycleManager;
import com.lcms.agent.lockdown.LockdownManager;
import com.lcms.agent.network.connection.ServerConnection;
import java.util.LinkedHashMap;
import java.util.Map;

/** Tạo và gửi HEARTBEAT. */
public final class HeartbeatSender {
    private final LifecycleManager lifecycle;
    private final LockdownManager lockdown;

    public HeartbeatSender(LifecycleManager lifecycle, LockdownManager lockdown) {
        this.lifecycle = lifecycle;
        this.lockdown = lockdown;
    }

    public void send(ServerConnection conn) throws java.io.IOException {
        Map<String, Object> p = new LinkedHashMap<>();
        p.put("state", lifecycle.get().name());
        p.put("locked", lockdown.isLocked());
        conn.send("HEARTBEAT", null, p);
    }
}
