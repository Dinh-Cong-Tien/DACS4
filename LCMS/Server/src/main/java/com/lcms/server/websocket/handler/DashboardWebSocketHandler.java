package com.lcms.server.websocket.handler;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.lcms.server.broadcast.BroadcastService;
import com.lcms.server.control.ControlService;
import com.lcms.server.exception.ApiException;
import com.lcms.server.screen.ScreenService;
import com.lcms.server.security.AuthUser;
import com.lcms.server.websocket.event.EventPublisher;
import java.util.LinkedHashMap;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.handler.ConcurrentWebSocketSessionDecorator;
import org.springframework.web.socket.handler.TextWebSocketHandler;

/**
 * Kênh Server ↔ Dashboard. Client → Server: SUBSCRIBE_SCREEN / UNSUBSCRIBE_SCREEN / CONTROL_START / CONTROL_STOP /
 * MOUSE / KEY / BROADCAST_FRAME / PING. Mọi quyền đều được kiểm tra lại ở service (UI không phải lớp bảo mật).
 */
@Component
public class DashboardWebSocketHandler extends TextWebSocketHandler {
    private static final Logger log = LoggerFactory.getLogger(DashboardWebSocketHandler.class);
    private final WsSessionRegistry registry;
    private final EventPublisher events;
    private final ScreenService screens;
    private final ControlService controls;
    private final BroadcastService broadcasts;
    private final ObjectMapper mapper;

    public DashboardWebSocketHandler(WsSessionRegistry registry, EventPublisher events, ScreenService screens,
                                     ControlService controls, BroadcastService broadcasts, ObjectMapper mapper) {
        this.registry = registry;
        this.events = events;
        this.screens = screens;
        this.controls = controls;
        this.broadcasts = broadcasts;
        this.mapper = mapper;
    }

    @Override
    public void afterConnectionEstablished(WebSocketSession session) {
        AuthUser user = (AuthUser) session.getAttributes().get(WebSocketAuthInterceptor.ATTR);
        ConcurrentWebSocketSessionDecorator safe = new ConcurrentWebSocketSessionDecorator(session, 10_000, 4 * 1024 * 1024);
        WsClient client = new WsClient(session.getId(), safe, user);
        registry.add(client);
        Map<String, Object> hello = new LinkedHashMap<>();
        hello.put("userId", user.id());
        hello.put("role", user.role());
        events.toClient(client, "CONNECTED", hello);
        log.debug("WS connected: {} ({})", user.username(), session.getId());
    }

    @Override
    protected void handleTextMessage(WebSocketSession session, TextMessage message) {
        WsClient client = registry.get(session.getId());
        if (client == null) return;
        try {
            JsonNode n = mapper.readTree(message.getPayload());
            String action = n.path("action").asText("");
            long deviceId = n.path("deviceId").asLong(0);
            switch (action) {
                case "PING" -> events.toClient(client, "PONG", Map.of("t", n.path("t").asLong(0)));
                case "SUBSCRIBE_SCREEN" -> screens.subscribe(client, deviceId, n.path("mode").asText("FOCUS"));
                case "UNSUBSCRIBE_SCREEN" -> screens.unsubscribe(client, deviceId);
                case "CONTROL_START" -> controls.start(client, deviceId);
                case "CONTROL_STOP" -> controls.stop(client, deviceId);
                case "MOUSE" -> controls.mouse(client, deviceId, n);
                case "KEY" -> controls.key(client, deviceId, n);
                case "BROADCAST_FRAME" -> broadcasts.frame(client, n);
                default -> events.toClient(client, "WS_ERROR", Map.of("message", "Action không hợp lệ: " + action));
            }
        } catch (ApiException e) {
            events.toClient(client, "WS_ERROR", Map.of("message", e.getMessage(), "code", e.code()));
        } catch (Exception e) {
            log.warn("Lỗi xử lý WS message: {}", e.getMessage());
            events.toClient(client, "WS_ERROR", Map.of("message", "Message không hợp lệ"));
        }
    }

    @Override
    public void afterConnectionClosed(WebSocketSession session, CloseStatus status) {
        WsClient client = registry.get(session.getId());
        registry.remove(session.getId());
        if (client == null) return;
        try {
            screens.unsubscribeAll(client);
            controls.endAll(client);
            broadcasts.onClientDisconnected(client);
        } catch (Exception e) {
            log.warn("Lỗi dọn dẹp WS: {}", e.getMessage());
        }
    }

    @Override
    public void handleTransportError(WebSocketSession session, Throwable exception) {
        log.debug("WS transport error: {}", exception.getMessage());
    }
}
