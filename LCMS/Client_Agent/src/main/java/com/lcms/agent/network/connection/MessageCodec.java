package com.lcms.agent.network.connection;

import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;

/** Encode/decode message theo protocol (mỗi message là một dòng JSON). */
public final class MessageCodec {
    private MessageCodec() {}

    public static String encode(String type, String deviceId, String commandId, Map<String, Object> payload) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("type", type);
        m.put("messageId", UUID.randomUUID().toString());
        m.put("timestamp", Instant.now().toString());
        m.put("deviceId", deviceId);
        m.put("commandId", commandId);
        m.put("payload", payload == null ? new LinkedHashMap<String, Object>() : payload);
        return Json.write(m);
    }

    @SuppressWarnings("unchecked")
    public static Message decode(String line) {
        Map<String, Object> m = Json.parseObject(line);
        Object type = m.get("type");
        if (type == null) throw new IllegalArgumentException("Thiếu 'type'");
        Object p = m.get("payload");
        return new Message(type.toString(), str(m.get("messageId")), str(m.get("timestamp")), str(m.get("deviceId")),
                str(m.get("commandId")), p instanceof Map ? (Map<String, Object>) p : null);
    }

    private static String str(Object o) { return o == null ? null : o.toString(); }
}
