package vn.edu.vku.labmaster.config;

import org.springframework.context.annotation.Configuration;
import org.springframework.messaging.simp.config.ChannelRegistration;
import org.springframework.messaging.simp.config.MessageBrokerRegistry;
import org.springframework.scheduling.concurrent.ThreadPoolTaskScheduler;
import org.springframework.web.socket.config.annotation.EnableWebSocketMessageBroker;
import org.springframework.web.socket.config.annotation.StompEndpointRegistry;
import org.springframework.web.socket.config.annotation.WebSocketMessageBrokerConfigurer;
import org.springframework.web.socket.config.annotation.WebSocketTransportRegistration;
import vn.edu.vku.labmaster.security.StompAuthInterceptor;
import vn.edu.vku.labmaster.websocket.RoomOutboundInterceptor;

/** STOMP trên /ws-lab – WebSocket thuần, KHÔNG SockJS (docs/03 Mục 6). */
@Configuration
@EnableWebSocketMessageBroker
public class WebSocketConfig implements WebSocketMessageBrokerConfigurer {

    private final StompAuthInterceptor authInterceptor;
    private final RoomOutboundInterceptor outboundInterceptor;
    private final ThreadPoolTaskScheduler taskScheduler;

    public WebSocketConfig(StompAuthInterceptor authInterceptor, RoomOutboundInterceptor outboundInterceptor,
                           ThreadPoolTaskScheduler taskScheduler) {
        this.authInterceptor = authInterceptor;
        this.outboundInterceptor = outboundInterceptor;
        this.taskScheduler = taskScheduler;
    }

    @Override
    public void registerStompEndpoints(StompEndpointRegistry registry) {
        registry.addEndpoint("/ws-lab").setAllowedOriginPatterns("*");
    }

    @Override
    public void configureMessageBroker(MessageBrokerRegistry registry) {
        registry.enableSimpleBroker("/topic")
                .setHeartbeatValue(new long[]{10000, 10000})
                .setTaskScheduler(taskScheduler);
        registry.setApplicationDestinationPrefixes("/app");
    }

    @Override
    public void configureWebSocketTransport(WebSocketTransportRegistration registration) {
        // Server → Admin: frame remote Base64 ~100KB × 15 fps. Mặc định 512KB sẽ đóng WebSocket của Admin mạng chậm.
        registration.setSendBufferSizeLimit(4 * 1024 * 1024)
                .setSendTimeLimit(10_000)
                .setMessageSizeLimit(64 * 1024);
    }

    @Override
    public void configureClientInboundChannel(ChannelRegistration registration) {
        registration.interceptors(authInterceptor);
    }

    /** v1.5: lọc MỌI frame MESSAGE theo header phòng + quyền hiện tại của user (docs/03 Mục 6, docs/07 Mục 6). */
    @Override
    public void configureClientOutboundChannel(ChannelRegistration registration) {
        registration.interceptors(outboundInterceptor);
    }
}
