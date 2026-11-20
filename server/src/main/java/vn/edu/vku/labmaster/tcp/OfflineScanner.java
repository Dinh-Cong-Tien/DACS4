package vn.edu.vku.labmaster.tcp;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import vn.edu.vku.labmaster.service.ComputerService;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;

/** Phiên im lặng > 10s → đóng socket và đánh dấu OFFLINE (docs/05 Mục 1). */
@Component
public class OfflineScanner {

    private static final Logger log = LoggerFactory.getLogger(OfflineScanner.class);
    static final Duration TIMEOUT = Duration.ofSeconds(10);

    private final SessionRegistry registry;
    private final ComputerService computers;

    public OfflineScanner(SessionRegistry registry, ComputerService computers) {
        this.registry = registry;
        this.computers = computers;
    }

    @Scheduled(fixedRate = 2000)
    public void scan() {
        Instant limit = Instant.now().minus(TIMEOUT);
        for (ClientSession s : new ArrayList<>(registry.all())) {
            if (s.lastSeen().isBefore(limit)) {
                log.info("{} im lặng > {}s → OFFLINE", s.describe(), TIMEOUT.toSeconds());
                try {
                    computers.onDisconnect(s, "timeout");
                } catch (Exception e) {
                    log.error("Lỗi khi dọn phiên {}", s.describe(), e);
                }
            }
        }
    }
}
