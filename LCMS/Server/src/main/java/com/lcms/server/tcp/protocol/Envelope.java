package com.lcms.server.tcp.protocol;

import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;

/** Khung message theo protocol/message-format.md. */
public record Envelope(String type, String messageId, String timestamp, String deviceId, String commandId, Map<String, Object> payload) {

    public static Envelope of(String type, String deviceId, String commandId, Map<String, Object> payload) {
        return new Envelope(type, UUID.randomUUID().toString(), Instant.now().toString(), deviceId, commandId,
                payload == null ? new LinkedHashMap<>() : payload);
    }

    public String str(String key, String def) {
        Object v = payload == null ? null : payload.get(key);
        return v == null ? def : v.toString();
    }

    public double num(String key, double def) {
        Object v = payload == null ? null : payload.get(key);
        return v instanceof Number n ? n.doubleValue() : def;
    }

    public long lng(String key, long def) {
        Object v = payload == null ? null : payload.get(key);
        return v instanceof Number n ? n.longValue() : def;
    }

    public boolean bool(String key, boolean def) {
        Object v = payload == null ? null : payload.get(key);
        return v instanceof Boolean b ? b : def;
    }
}
