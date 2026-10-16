package com.lcms.server.tcp.protocol;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.time.Duration;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.stereotype.Component;

/** Encode/decode message (mỗi message là một dòng JSON). Chỉ vận chuyển - không chứa nghiệp vụ. */
@Component
public class ProtocolCodec {
    private static final long MAX_CLOCK_SKEW_SECONDS = 300;
    private final ObjectMapper mapper;

    public ProtocolCodec(ObjectMapper mapper) { this.mapper = mapper; }

    public String encode(Envelope e) {
        try {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("type", e.type());
            m.put("messageId", e.messageId());
            m.put("timestamp", e.timestamp());
            m.put("deviceId", e.deviceId());
            m.put("commandId", e.commandId());
            m.put("payload", e.payload());
            return mapper.writeValueAsString(m);
        } catch (IOException ex) {
            throw new IllegalStateException("Không encode được message", ex);
        }
    }

    public Envelope decode(String line) throws IOException {
        JsonNode n = mapper.readTree(line);
        if (n == null || !n.isObject() || !n.hasNonNull("type")) throw new IOException("Message thiếu 'type'");
        JsonNode p = n.get("payload");
        Map<String, Object> payload = p != null && p.isObject()
                ? mapper.convertValue(p, new TypeReference<Map<String, Object>>() { }) : new LinkedHashMap<>();
        return new Envelope(n.get("type").asText(), text(n, "messageId"), text(n, "timestamp"), text(n, "deviceId"), text(n, "commandId"), payload);
    }

    /** Chống replay: timestamp lệch quá 5 phút bị từ chối. Thiếu/hỏng timestamp cũng bị từ chối. */
    public boolean isTimestampAcceptable(Envelope e) {
        try {
            if (e.timestamp() == null) return false;
            return Math.abs(Duration.between(Instant.parse(e.timestamp()), Instant.now()).getSeconds()) <= MAX_CLOCK_SKEW_SECONDS;
        } catch (Exception ex) {
            return false;
        }
    }

    private static String text(JsonNode n, String f) {
        JsonNode v = n.get(f);
        return v == null || v.isNull() ? null : v.asText();
    }
}
