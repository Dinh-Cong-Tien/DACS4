package vn.edu.vku.labmaster.tcp.handler;

import com.fasterxml.jackson.databind.JsonNode;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import vn.edu.vku.labmaster.service.RemoteQualityController;
import vn.edu.vku.labmaster.service.RemoteSessionManager;
import vn.edu.vku.labmaster.tcp.ClientSession;
import vn.edu.vku.labmaster.tcp.Json;
import vn.edu.vku.labmaster.tcp.Opcode;
import vn.edu.vku.labmaster.tcp.Packet;
import vn.edu.vku.labmaster.tcp.PacketHandler;
import vn.edu.vku.labmaster.websocket.ComputerStatusPublisher;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * REMOTE_INFO (0x0017) / CLIPBOARD_DATA (0x001B) – v1.12 (docs/01, docs/03 Mục 17.4). Chỉ chuyển tiếp khi máy đang có
 * phiên Remote; dựng payload theo DANH SÁCH TRẮNG rồi đẩy {@code /topic/remote/{id}/info} (gắn phòng hiện tại của máy –
 * phân quyền như {@code /topic/remote/{id}}). CLIPBOARD_DATA chỉ nhận khi {@code requestId} là yêu cầu Server vừa sinh
 * cho đúng máy này (không cho Agent tự đẩy nội dung clipboard).
 */
@Component
public class RemoteInfoHandler implements PacketHandler {

    private static final Logger log = LoggerFactory.getLogger(RemoteInfoHandler.class);

    public static final int MAX_MONITORS = 16;
    public static final int MAX_CLIPBOARD = 65_536;

    private final RemoteSessionManager remote;
    private final ComputerStatusPublisher publisher;

    public RemoteInfoHandler(RemoteSessionManager remote, ComputerStatusPublisher publisher) {
        this.remote = remote;
        this.publisher = publisher;
    }

    private RemoteQualityController quality;

    /** v1.18 (setter – giữ test cũ): nhớ mức / khung Agent đang áp dụng cho sự kiện QUALITY. */
    @org.springframework.beans.factory.annotation.Autowired
    public void setV118(RemoteQualityController quality) {
        this.quality = quality;
    }

    public static String topic(Integer computerId) {
        return "/topic/remote/" + computerId + "/info";
    }

    @Override
    public Set<Integer> opcodes() {
        return Set.of(Opcode.REMOTE_INFO, Opcode.CLIPBOARD_DATA);
    }

    @Override
    public void handle(ClientSession session, Packet packet) throws Exception {
        Integer id = session.computerId();
        if (id == null || session.isClosed() || !remote.hasViewers(id)) return;
        JsonNode n = Json.parse(packet.payload());
        Map<String, Object> out;
        if (packet.opcode() == Opcode.REMOTE_INFO) {
            out = monitors(id, n);
        } else {
            String requestId = n.path("requestId").isTextual() ? n.get("requestId").asText() : null;
            if (!remote.takeClipboardRequest(id, requestId)) {
                log.debug("CLIPBOARD_DATA từ {} không khớp yêu cầu nào – bỏ qua", session.describe());
                return;
            }
            out = clipboard(id, requestId, n);
        }
        if (out == null) {
            log.warn("{} không hợp lệ từ {} – bỏ qua", Opcode.name(packet.opcode()), session.describe());
            return;
        }
        if (quality != null && out.get("quality") instanceof Map<?, ?> q) {
            @SuppressWarnings("unchecked")
            Map<String, Object> qm = (Map<String, Object>) q;
            quality.onAgentQuality(id, qm);
        }
        publisher.send(topic(id), session.roomId(), out);
    }

    /** {"type":"MONITORS","computerId","monitors":[{index,name,width,height,primary}],"current"[,"quality"]}; sai → null. */
    public static Map<String, Object> monitors(Integer computerId, JsonNode n) {
        if (n == null || !n.isObject() || !n.path("monitors").isArray()) return null;
        List<Map<String, Object>> list = new ArrayList<>();
        for (JsonNode m : n.get("monitors")) {
            if (list.size() >= MAX_MONITORS) break;
            if (!m.isObject() || !m.path("index").canConvertToInt()) continue;
            int index = m.get("index").asInt();
            if (index < 0 || index >= MAX_MONITORS) continue;
            Map<String, Object> mm = new LinkedHashMap<>();
            mm.put("index", index);
            String name = m.path("name").isTextual() ? m.get("name").asText() : "";
            mm.put("name", name.length() > 64 ? name.substring(0, 64) : name);
            mm.put("width", clampInt(m.path("width"), 0, 20_000));
            mm.put("height", clampInt(m.path("height"), 0, 20_000));
            mm.put("primary", m.path("primary").asBoolean(false));
            list.add(mm);
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("type", "MONITORS");
        out.put("computerId", computerId);
        out.put("monitors", list);
        out.put("current", n.path("current").canConvertToInt() ? clampInt(n.get("current"), 0, MAX_MONITORS - 1) : 0);
        Map<String, Object> q = quality(n.get("quality"));
        if (q != null) out.put("quality", q); // v1.18 – Agent cũ không có trường này
        return out;
    }

    /**
     * v1.18: {@code REMOTE_INFO.quality} theo danh sách trắng – {"mode","level","serverLevel","localLevel","width",
     * "height","maxFps"}. Không phải object / level không phải số nguyên → null (bỏ cả trường). level, serverLevel,
     * localLevel kẹp 0–4; width/height 0–20 000; maxFps 1–30; mode lạ → AUTO; trường tùy chọn thiếu → null.
     */
    public static Map<String, Object> quality(JsonNode q) {
        if (q == null || !q.isObject() || !q.path("level").isIntegralNumber()) return null;
        RemoteQualityController.Mode mode = q.path("mode").isTextual()
                ? RemoteQualityController.Mode.parse(q.get("mode").asText()) : null;
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("mode", (mode == null ? RemoteQualityController.Mode.AUTO : mode).name());
        out.put("level", clampInt(q.get("level"), 0, RemoteQualityController.MAX_LEVEL));
        out.put("serverLevel", optInt(q.get("serverLevel"), 0, RemoteQualityController.MAX_LEVEL));
        out.put("localLevel", optInt(q.get("localLevel"), 0, RemoteQualityController.MAX_LEVEL));
        out.put("width", optInt(q.get("width"), 0, 20_000));
        out.put("height", optInt(q.get("height"), 0, 20_000));
        out.put("maxFps", optInt(q.get("maxFps"), 1, 30));
        return out;
    }

    private static Integer optInt(JsonNode v, int min, int max) {
        if (v == null || !v.isIntegralNumber() || !v.canConvertToInt()) return null;
        return Math.max(min, Math.min(max, v.asInt()));
    }

    /** {"type":"CLIPBOARD","computerId","requestId","text","truncated"}; text cắt ≤ 65 536 ký tự. */
    public static Map<String, Object> clipboard(Integer computerId, String requestId, JsonNode n) {
        if (n == null || !n.isObject()) return null;
        String text = n.path("text").isTextual() ? n.get("text").asText() : "";
        boolean truncated = n.path("truncated").asBoolean(false);
        if (text.length() > MAX_CLIPBOARD) {
            int end = MAX_CLIPBOARD;
            if (Character.isHighSurrogate(text.charAt(end - 1))) end--;
            text = text.substring(0, end);
            truncated = true;
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("type", "CLIPBOARD");
        out.put("computerId", computerId);
        out.put("requestId", requestId);
        out.put("text", text);
        out.put("truncated", truncated);
        return out;
    }

    private static int clampInt(JsonNode v, int min, int max) {
        if (v == null || !v.canConvertToInt()) return min;
        return Math.max(min, Math.min(max, v.asInt()));
    }
}
