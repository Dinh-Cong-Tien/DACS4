package com.lcms.agent.network.connection;

import java.util.LinkedHashMap;
import java.util.Map;

/** Envelope theo protocol/message-format.md. */
public final class Message {
    public final String type;
    public final String messageId;
    public final String timestamp;
    public final String deviceId;
    public final String commandId;
    public final Map<String, Object> payload;

    public Message(String type, String messageId, String timestamp, String deviceId, String commandId, Map<String, Object> payload) {
        this.type = type;
        this.messageId = messageId;
        this.timestamp = timestamp;
        this.deviceId = deviceId;
        this.commandId = commandId;
        this.payload = payload == null ? new LinkedHashMap<>() : payload;
    }

    public String str(String key, String def) {
        Object v = payload.get(key);
        return v == null ? def : v.toString();
    }

    public double num(String key, double def) {
        Object v = payload.get(key);
        return v instanceof Number n ? n.doubleValue() : def;
    }

    public boolean bool(String key, boolean def) {
        Object v = payload.get(key);
        return v instanceof Boolean b ? b : def;
    }

    @Override public String toString() { return type + "#" + messageId; }
}
