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
        Integer discoveryPort,
        WorkspaceOptions workspace,
        EvidenceOptions evidence) {

    public record Tcp(int port, int maxClients, int maxPayloadBytes) {}

    public record Multicast(String group, int port) {}

    public record Jwt(String secret, int expirationHours) {}

    /** shuffle: xáo thứ tự câu hỏi + phương án theo từng máy (ExamShuffler). */
    public record ExamOptions(boolean shuffle) {}

    /** v1.10 – dir: thư mục lưu file đề / bài nộp của bài tập thực hành (env WORKSPACE_DIR). */
    public record WorkspaceOptions(String dir) {}

    /** v1.15 – dir: thư mục lưu ảnh bằng chứng gian lận &lt;examId&gt;/&lt;id&gt;.jpg (env EVIDENCE_DIR). */
    public record EvidenceOptions(String dir) {}

    /** v1.15 – mặc định ./data/evidence (tính từ thư mục chạy Server). */
    public String evidenceDir() {
        return evidence == null || evidence.dir() == null || evidence.dir().isBlank() ? "./data/evidence" : evidence.dir();
    }

    /** Mặc định ./data/workspaces (tính từ thư mục chạy Server). */
    public String workspaceDir() {
        return workspace == null || workspace.dir() == null || workspace.dir().isBlank() ? "./data/workspaces" : workspace.dir();
    }

    /** Cổng UDP tự tìm Server (v1.3 – docs/01 Mục 8), mặc định 8889. */
    public int discoveryPortOrDefault() {
        return discoveryPort == null ? 8889 : discoveryPort;
    }

    public boolean examShuffle() {
        return exam == null || exam.shuffle();
    }
}
