package com.lcms.server.websocket.event;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.lcms.server.security.PermissionService;
import com.lcms.server.websocket.handler.WsClient;
import com.lcms.server.websocket.handler.WsSessionRegistry;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

/** Cửa duy nhất để đẩy sự kiện realtime xuống Dashboard. Sự kiện theo thiết bị chỉ gửi cho người có quyền xem thiết bị đó. */
@Component
public class EventPublisher {
    private static final Logger log = LoggerFactory.getLogger(EventPublisher.class);
    private final WsSessionRegistry registry;
    private final PermissionService perms;
    private final ObjectMapper mapper;

    public EventPublisher(WsSessionRegistry registry, PermissionService perms, ObjectMapper mapper) {
        this.registry = registry;
        this.perms = perms;
        this.mapper = mapper;
    }

    public String serialize(String event, Object data) {
        try {
            return mapper.writeValueAsString(new WsEvent(event, data));
        } catch (Exception e) {
            log.warn("Không serialize được event {}", event, e);
            return null;
        }
    }

    /** Admin + người dùng có quyền xem thiết bị. */
    public void toDevice(String event, long deviceId, Object data) {
        String json = serialize(event, data);
        if (json == null) return;
        for (WsClient c : registry.all()) if (c.canSee(deviceId, perms)) c.send(json);
    }

    public void toAdmins(String event, Object data) {
        String json = serialize(event, data);
        if (json == null) return;
        for (WsClient c : registry.all()) if (c.user().isAdmin()) c.send(json);
    }

    public void toUser(long userId, String event, Object data) {
        String json = serialize(event, data);
        if (json == null) return;
        for (WsClient c : registry.all()) if (c.user().id() == userId) c.send(json);
    }

    public void toAll(String event, Object data) {
        String json = serialize(event, data);
        if (json == null) return;
        for (WsClient c : registry.all()) c.send(json);
    }

    public void toClient(WsClient c, String event, Object data) {
        String json = serialize(event, data);
        if (json != null) c.send(json);
    }
}
