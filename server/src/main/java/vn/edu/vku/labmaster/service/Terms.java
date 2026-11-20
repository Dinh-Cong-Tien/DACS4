package vn.edu.vku.labmaster.service;

import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;

/**
 * v1.7 – bộ từ hiển thị ("Môi trường sử dụng", docs/03 Mục 9). Hệ thống vận hành chung cho mọi nơi; các từ chỉ vai trò /
 * hoạt động được cấu hình: {@code manager} (người điều khiển các máy: giảng viên / quản lý…), {@code user} (người dùng
 * máy trạm: sinh viên / nhân viên…), {@code session} (buổi học / ca làm việc…, có điểm danh), {@code exam} (ca thi /
 * bài kiểm tra…), {@code userCode} (mã sinh viên / mã nhân viên…). Lưu chữ thường; {@link #cap} viết hoa chữ đầu.
 * Mã nguồn / API / CSDL giữ tên cũ (ROLE_TEACHER, class_sessions, exams…).
 */
public record Terms(String preset, String manager, String user, String session, String exam, String userCode) {

    public static final int MAX_LEN = 40;

    public static final Terms GENERAL = new Terms("GENERAL", "người quản lý", "người dùng", "phiên làm việc", "bài kiểm tra", "mã người dùng");
    public static final Terms EDUCATION = new Terms("EDUCATION", "giảng viên", "sinh viên", "buổi học", "ca thi", "mã sinh viên");
    public static final Terms ENTERPRISE = new Terms("ENTERPRISE", "quản lý", "nhân viên", "ca làm việc", "bài kiểm tra", "mã nhân viên");

    /** Bộ đang dùng (đặt bởi TerminologyService) – đọc từ mọi nơi tạo thông báo cho người dùng. */
    private static volatile Terms current = GENERAL;

    public static Terms current() {
        return current;
    }

    static void setCurrent(Terms t) {
        current = t == null ? GENERAL : t;
    }

    public static Terms preset(String name) {
        return switch (name == null ? "" : name.toUpperCase(Locale.ROOT)) {
            case "EDUCATION" -> EDUCATION;
            case "ENTERPRISE" -> ENTERPRISE;
            case "GENERAL" -> GENERAL;
            default -> null;
        };
    }

    /** Viết hoa chữ cái đầu ("buổi học" → "Buổi học"). */
    public static String cap(String s) {
        return s == null || s.isEmpty() ? s : s.substring(0, 1).toUpperCase(Locale.ROOT) + s.substring(1);
    }

    public String Manager() { return cap(manager); }
    public String User() { return cap(user); }
    public String Session() { return cap(session); }
    public String Exam() { return cap(exam); }

    public Map<String, Object> toMap() {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("preset", preset);
        m.put("manager", manager);
        m.put("user", user);
        m.put("session", session);
        m.put("exam", exam);
        m.put("userCode", userCode);
        return m;
    }
}
