package vn.edu.vku.labmaster.tcp;

import com.fasterxml.jackson.databind.JsonNode;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;

/** Yêu cầu – phản hồi qua TCP (GET_PROCESSES / KILL_PROCESS), ghép theo requestId. */
@Component
public class PendingRequests {

    private static final Logger log = LoggerFactory.getLogger(PendingRequests.class);

    private record Pending(Integer computerId, CompletableFuture<JsonNode> future) {}

    private final ConcurrentHashMap<String, Pending> pending = new ConcurrentHashMap<>();

    public String newRequestId() {
        return UUID.randomUUID().toString().replace("-", "").substring(0, 12);
    }

    /** @param computerId máy được hỏi – chỉ phản hồi từ đúng máy đó mới được nhận. */
    public CompletableFuture<JsonNode> register(String requestId, Integer computerId) {
        CompletableFuture<JsonNode> f = new CompletableFuture<>();
        pending.put(requestId, new Pending(computerId, f));
        return f;
    }

    public void remove(String requestId) {
        pending.remove(requestId);
    }

    public void complete(String requestId, Integer fromComputerId, JsonNode body) {
        Pending p = requestId == null ? null : pending.get(requestId);
        if (p == null) {
            log.debug("Phản hồi đến muộn / không rõ requestId={} – bỏ qua", requestId);
            return;
        }
        if (!p.computerId().equals(fromComputerId)) {
            log.warn("Máy #{} trả lời requestId={} của máy #{} – bỏ qua", fromComputerId, requestId, p.computerId());
            return;
        }
        p.future().complete(body);
    }
}
