package vn.edu.vku.labmaster.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

/** Cấu hình {@code labmaster.*} trong application.yml (giá trị lấy từ ../.env). */
@ConfigurationProperties(prefix = "labmaster")
public record LabmasterProperties(
        Tcp tcp,
        String agentSecret,
        int defaultRoomId,
        Multicast multicast,
        Jwt jwt,
        ExamOptions exam,
        Integer discoveryPort) {

    public record Tcp(int port, int maxClients, int maxPayloadBytes) {}

    public record Multicast(String group, int port) {}

    public record Jwt(String secret, int expirationHours) {}

    /** shuffle: xáo thứ tự câu hỏi + phương án theo từng máy (ExamShuffler). */
    public record ExamOptions(boolean shuffle) {}

    /** Cổng UDP tự tìm Server (v1.3 – docs/01 Mục 8), mặc định 8889. */
    public int discoveryPortOrDefault() {
        return discoveryPort == null ? 8889 : discoveryPort;
    }

    public boolean examShuffle() {
        return exam == null || exam.shuffle();
    }
}
