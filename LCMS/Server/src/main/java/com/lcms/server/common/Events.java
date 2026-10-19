package com.lcms.server.common;

/** Sự kiện nội bộ (Spring ApplicationEvent) để các module không phụ thuộc vòng vào nhau. */
public final class Events {
    private Events() {}

    public record CommandCompleted(String commandId, Long groupId, long deviceId, String deviceCode, String type, String status,
                                   String message, String errorCode, Long userId) { }

    public record DeviceOnline(long deviceId, String deviceCode) { }

    public record DeviceOffline(long deviceId, String deviceCode, String reason) { }
}
