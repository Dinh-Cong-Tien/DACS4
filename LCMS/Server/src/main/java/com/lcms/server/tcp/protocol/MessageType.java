package com.lcms.server.tcp.protocol;

/** Các message type theo protocol/message-types.md. */
public final class MessageType {
    private MessageType() {}

    public static final String HELLO = "HELLO";
    public static final String AUTH = "AUTH";
    public static final String AUTH_RESPONSE = "AUTH_RESPONSE";
    public static final String REGISTER = "REGISTER";
    public static final String HEARTBEAT = "HEARTBEAT";
    public static final String SYSTEM_INFO = "SYSTEM_INFO";
    public static final String METRIC = "METRIC";
    public static final String PROCESS_LIST = "PROCESS_LIST";
    public static final String VIEW_SCREEN = "VIEW_SCREEN";
    public static final String STOP_VIEW = "STOP_VIEW";
    public static final String SCREEN_FRAME = "SCREEN_FRAME";
    public static final String CONTROL_REQUEST = "CONTROL_REQUEST";
    public static final String MOUSE_EVENT = "MOUSE_EVENT";
    public static final String KEYBOARD_EVENT = "KEYBOARD_EVENT";
    public static final String LOCK = "LOCK";
    public static final String UNLOCK = "UNLOCK";
    public static final String LOCK_ALL = "LOCK_ALL";
    public static final String UNLOCK_ALL = "UNLOCK_ALL";
    public static final String BROADCAST_START = "BROADCAST_START";
    public static final String BROADCAST_FRAME = "BROADCAST_FRAME";
    public static final String BROADCAST_STOP = "BROADCAST_STOP";
    public static final String MESSAGE = "MESSAGE";
    public static final String SHUTDOWN = "SHUTDOWN";
    public static final String REBOOT = "REBOOT";
    public static final String ACK = "ACK";
    public static final String ERROR = "ERROR";
    public static final String DISCONNECT = "DISCONNECT";
}
