package com.lcms.server.websocket.event;

/** Tên sự kiện Server → Dashboard (khớp protocol/schemas/event/websocket-events.schema.json). */
public final class EventType {
    private EventType() {}

    public static final String DEVICE_ONLINE = "DEVICE_ONLINE";
    public static final String DEVICE_OFFLINE = "DEVICE_OFFLINE";
    public static final String DEVICE_UPDATED = "DEVICE_UPDATED";
    public static final String METRIC_UPDATED = "METRIC_UPDATED";
    public static final String ALERT_CREATED = "ALERT_CREATED";
    public static final String ALERT_UPDATED = "ALERT_UPDATED";
    public static final String NOTIFICATION_CREATED = "NOTIFICATION_CREATED";
    public static final String COMMAND_RESULT = "COMMAND_RESULT";
    public static final String SCREEN_FRAME = "SCREEN_FRAME";
    public static final String BROADCAST_STATE = "BROADCAST_STATE";
    public static final String SESSION_UPDATED = "SESSION_UPDATED";
}
