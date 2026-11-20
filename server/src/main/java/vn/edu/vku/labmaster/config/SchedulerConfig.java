package vn.edu.vku.labmaster.config;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Primary;
import org.springframework.scheduling.concurrent.ThreadPoolTaskScheduler;

/**
 * Đúng 1 bean scheduler dùng chung cho heartbeat STOMP, @Scheduled và hẹn giờ ca thi (docs/05 Mục 3).
 * @EnableWebSocketMessageBroker khiến Spring Boot không tự tạo taskScheduler, nên phải khai báo ở đây.
 */
@Configuration
public class SchedulerConfig {

    @Bean
    @Primary
    public ThreadPoolTaskScheduler taskScheduler() {
        ThreadPoolTaskScheduler s = new ThreadPoolTaskScheduler();
        s.setPoolSize(4);
        s.setThreadNamePrefix("lm-sched-");
        s.setRemoveOnCancelPolicy(true);
        s.initialize();
        return s;
    }
}
