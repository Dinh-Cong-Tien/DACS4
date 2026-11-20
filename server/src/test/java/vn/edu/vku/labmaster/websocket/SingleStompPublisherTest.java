package vn.edu.vku.labmaster.websocket;

import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * v1.5: mọi frame /topic/** phải mang header phòng → chỉ {@link ComputerStatusPublisher} được gửi lên broker.
 * Quét mã nguồn: lớp nào khác gọi convertAndSend / dùng SimpMessagingTemplate / brokerChannel / @SendTo → FAIL.
 */
class SingleStompPublisherTest {

    static final List<String> FORBIDDEN = List.of("convertAndSend", "SimpMessagingTemplate", "SimpMessageSendingOperations",
            "brokerMessagingTemplate", "brokerChannel", "@SendTo", "@SendToUser", "convertAndSendToUser");

    @Test
    void onlyThePublisherTalksToTheBroker() throws IOException {
        Path root = Path.of("src/main/java");
        assertThat(root).isDirectory();
        try (Stream<Path> files = Files.walk(root)) {
            List<String> offenders = files.filter(p -> p.toString().endsWith(".java"))
                    .filter(p -> !p.getFileName().toString().equals("ComputerStatusPublisher.java"))
                    .flatMap(p -> {
                        String src = read(p);
                        return FORBIDDEN.stream().filter(src::contains).map(t -> p + " dùng " + t);
                    }).toList();
            assertThat(offenders).as("Chỉ ComputerStatusPublisher được gửi STOMP (gắn header lm-room-id)").isEmpty();
        }
        String pub = read(root.resolve("vn/edu/vku/labmaster/websocket/ComputerStatusPublisher.java"));
        assertThat(pub).contains("ROOM_HEADER");
    }

    private static String read(Path p) {
        try {
            return Files.readString(p, StandardCharsets.UTF_8);
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }
}
