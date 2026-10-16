package com.lcms.server.common;

import jakarta.servlet.http.HttpServletRequest;

public final class ClientIp {
    private ClientIp() {}

    /** Chỉ tin X-Forwarded-For khi request đến từ proxy nội bộ (loopback/private). */
    public static String of(HttpServletRequest req) {
        String remote = req.getRemoteAddr();
        String xff = req.getHeader("X-Forwarded-For");
        if (xff != null && !xff.isBlank() && isInternal(remote)) return xff.split(",")[0].trim();
        return remote;
    }

    private static boolean isInternal(String ip) {
        return ip != null && (ip.equals("127.0.0.1") || ip.equals("0:0:0:0:0:0:0:1") || ip.equals("::1") || ip.startsWith("10.")
                || ip.startsWith("192.168.") || ip.matches("^172\\.(1[6-9]|2\\d|3[01])\\..*"));
    }
}
