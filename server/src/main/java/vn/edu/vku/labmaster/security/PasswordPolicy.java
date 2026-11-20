package vn.edu.vku.labmaster.security;

import java.nio.charset.StandardCharsets;

/**
 * Quy tắc độ dài mật khẩu dùng chung (tạo/sửa tài khoản – docs/03 Mục 7, đổi mật khẩu – docs/03 Mục 1.3).
 *
 * <p>BCrypt chỉ dùng <b>72 BYTE</b> đầu (UTF-8), không phải 72 ký tự. Mật khẩu tiếng Việt có dấu tốn 2–3 byte/ký tự
 * ("ậ" = 3 byte) → 72 ký tự có thể tới ~216 byte; Spring Security 6.3 cắt im lặng phần sau byte 72 (mọi mật khẩu chung
 * 72 byte đầu đều "đúng"), bản mới hơn thì ném lỗi → 500. Vì vậy kiểm tra cả số ký tự lẫn số byte.
 */
public final class PasswordPolicy {

    public static final int MIN_CHARS = 8;
    public static final int MAX_CHARS = 72;
    public static final int MAX_UTF8_BYTES = 72;

    private PasswordPolicy() {}

    /** @return null nếu hợp lệ, ngược lại thông báo lỗi tiếng Việt. */
    public static String violation(String password) {
        if (password == null || password.length() < MIN_CHARS || password.length() > MAX_CHARS) {
            return "Mật khẩu phải từ " + MIN_CHARS + " đến " + MAX_CHARS + " ký tự";
        }
        if (password.getBytes(StandardCharsets.UTF_8).length > MAX_UTF8_BYTES) {
            return "Mật khẩu quá dài: tối đa " + MAX_UTF8_BYTES + " byte UTF-8 (chữ có dấu tính 2–3 byte)";
        }
        return null;
    }
}
