package com.lcms.server.websocket.handler;

import java.util.Collection;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.stereotype.Component;

@Component
public class WsSessionRegistry {
    private final ConcurrentHashMap<String, WsClient> clients = new ConcurrentHashMap<>();

    public void add(WsClient c) { clients.put(c.id(), c); }

    public void remove(String id) { clients.remove(id); }

    public WsClient get(String id) { return clients.get(id); }

    public Collection<WsClient> all() { return clients.values(); }

    public void invalidateAllPermissions() { clients.values().forEach(WsClient::invalidatePermissions); }

    public int count() { return clients.size(); }
}
