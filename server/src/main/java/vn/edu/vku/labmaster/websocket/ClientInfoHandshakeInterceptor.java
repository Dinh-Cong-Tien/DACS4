package vn.edu.vku.labmaster.websocket;

import org.springframework.http.server.ServerHttpRequest;
import org.springframework.http.server.ServerHttpResponse;
import org.springframework.web.socket.WebSocketHandler;
import org.springframework.web.socket.server.HandshakeInterceptor;
import vn.edu.vku.labmaster.service.PresenceService;

import java.util.Map;

/** v1.21: ghi User-Agent lúc bắt tay WebSocket vào thuộc tính session → PresenceService biết máy tính hay điện thoại. */
public class ClientInfoHandshakeInterceptor implements HandshakeInterceptor {

    @Override
    public boolean beforeHandshake(ServerHttpRequest request, ServerHttpResponse response, WebSocketHandler wsHandler,
                                   Map<String, Object> attributes) {
        String ua = request.getHeaders().getFirst("User-Agent");
        if (ua != null) attributes.put(PresenceService.USER_AGENT_ATTR, ua.length() > 300 ? ua.substring(0, 300) : ua);
        return true;
    }

    @Override
    public void afterHandshake(ServerHttpRequest request, ServerHttpResponse response, WebSocketHandler wsHandler,
                               Exception exception) {
        // không cần
    }
}
