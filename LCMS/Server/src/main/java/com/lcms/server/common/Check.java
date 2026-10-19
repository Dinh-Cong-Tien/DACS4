package com.lcms.server.common;

import com.lcms.server.exception.ApiException;
import java.util.Set;

/** Kiểm tra dữ liệu đầu vào (input validation). */
public final class Check {
    private Check() {}

    public static String text(String v, String field, int min, int max) {
        String s = v == null ? "" : v.trim();
        if (s.length() < min || s.length() > max) {
            throw ApiException.badRequest(field + " phải dài " + min + "–" + max + " ký tự");
        }
        return s;
    }

    public static String optionalText(String v, int max) {
        if (v == null) return null;
        String s = v.trim();
        if (s.isEmpty()) return null;
        if (s.length() > max) throw ApiException.badRequest("Giá trị quá dài (tối đa " + max + " ký tự)");
        return s;
    }

    public static String oneOf(String v, String field, Set<String> allowed) {
        String s = v == null ? "" : v.trim().toUpperCase();
        if (!allowed.contains(s)) throw ApiException.badRequest(field + " không hợp lệ (cho phép: " + String.join(", ", allowed) + ")");
        return s;
    }

    public static String email(String v) {
        String s = text(v, "Email", 3, 120);
        if (!s.matches("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$") && !s.matches("^[^@\\s]+@[^@\\s]+$")) throw ApiException.badRequest("Email không hợp lệ");
        return s;
    }

    public static String username(String v) {
        String s = text(v, "Username", 3, 50);
        if (!s.matches("^[A-Za-z0-9._-]+$")) throw ApiException.badRequest("Username chỉ gồm chữ, số, . _ -");
        return s;
    }

    public static String deviceCode(String v) {
        String s = text(v, "Mã máy", 2, 40);
        if (!s.matches("^[A-Za-z0-9._-]+$")) throw ApiException.badRequest("Mã máy chỉ gồm chữ, số, . _ -");
        return s;
    }

    public static int clamp(Integer v, int def, int min, int max) {
        int x = v == null ? def : v;
        return Math.max(min, Math.min(max, x));
    }
}
