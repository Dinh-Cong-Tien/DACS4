package com.lcms.server.config;

import com.lcms.server.websocket.handler.DashboardWebSocketHandler;
import com.lcms.server.websocket.handler.WebSocketAuthInterceptor;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.socket.config.annotation.EnableWebSocket;
import org.springframework.web.socket.config.annotation.WebSocketConfigurer;
import org.springframework.web.socket.config.annotation.WebSocketHandlerRegistry;
import org.springframework.web.socket.server.standard.ServletServerContainerFactoryBean;
import org.springframework.context.annotation.Bean;

@Configuration
@EnableWebSocket
public class WebSocketConfig implements WebSocketConfigurer {
    private final DashboardWebSocketHandler handler;
    private final WebSocketAuthInterceptor authInterceptor;
    private final AppProperties props;

    public WebSocketConfig(DashboardWebSocketHandler handler, WebSocketAuthInterceptor authInterceptor, AppProperties props) {
        this.handler = handler;
        this.authInterceptor = authInterceptor;
        this.props = props;
    }

    @Override
    public void registerWebSocketHandlers(WebSocketHandlerRegistry registry) {
        registry.addHandler(handler, "/ws")
                .addInterceptors(authInterceptor)
                .setAllowedOriginPatterns(props.corsOriginPatterns());
    }

    /** Cho phép message lớn (frame broadcast của Admin gửi lên dạng base64). */
    @Bean
    public ServletServerContainerFactoryBean createWebSocketContainer() {
        ServletServerContainerFactoryBean c = new ServletServerContainerFactoryBean();
        c.setMaxTextMessageBufferSize(4 * 1024 * 1024);
        c.setMaxBinaryMessageBufferSize(4 * 1024 * 1024);
        return c;
    }
}
