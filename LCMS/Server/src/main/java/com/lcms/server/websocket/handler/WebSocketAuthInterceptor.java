package com.lcms.server.websocket.handler;

import com.lcms.server.security.AuthUser;
import com.lcms.server.security.SessionAuthenticator;
import java.util.Map;
import org.springframework.http.server.ServerHttpRequest;
import org.springframework.http.server.ServerHttpResponse;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.WebSocketHandler;
import org.springframework.web.socket.server.HandshakeInterceptor;
import org.springframework.web.util.UriComponentsBuilder;

/** Xác thực JWT ngay lúc bắt tay WebSocket (token truyền qua ?token=). */
@Component
public class WebSocketAuthInterceptor implements HandshakeInterceptor {
    public static final String ATTR = "authUser";
    private final SessionAuthenticator authenticator;

    public WebSocketAuthInterceptor(SessionAuthenticator authenticator) { this.authenticator = authenticator; }

    @Override
    public boolean beforeHandshake(ServerHttpRequest request, ServerHttpResponse response, WebSocketHandler wsHandler, Map<String, Object> attributes) {
        try {
            String token = UriComponentsBuilder.fromUri(request.getURI()).build().getQueryParams().getFirst("token");
            AuthUser user = authenticator.authenticate(token);
            attributes.put(ATTR, user);
            return true;
        } catch (Exception e) {
            response.setStatusCode(HttpStatus.UNAUTHORIZED);
            return false;
        }
    }

    @Override
    public void afterHandshake(ServerHttpRequest request, ServerHttpResponse response, WebSocketHandler wsHandler, Exception exception) { }
}
