package vn.edu.vku.labmaster.service;

import java.security.SecureRandom;
import java.util.Locale;
import java.util.Random;
import java.util.regex.Pattern;

/**
 * Mã dùng cho v1.8: mã phòng (6 ký tự, hiển thị "K7M-2QX"), mã kích hoạt lớp (8 ký tự, "ABCD-EFGH"), mã người dùng,
 * PIN. Bảng chữ bỏ 0/O/1/I/L dễ nhầm. Mã lưu không có dấu "-".
 */
public final class RosterCodes {

    private RosterCodes() {}

    public static final String ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
    public static final int ROOM_CODE_LEN = 6;
    public static final int ACTIVATION_CODE_LEN = 8;
    public static final Pattern STUDENT_CODE = Pattern.compile("^[A-Za-z0-9._-]{1,20}$");
    public static final Pattern PIN = Pattern.compile("^\\d{4,6}$");
    private static final SecureRandom RANDOM = new SecureRandom();

    public static String random(int len) {
        return random(len, RANDOM);
    }

    static String random(int len, Random rnd) {
        StringBuilder sb = new StringBuilder(len);
        for (int i = 0; i < len; i++) sb.append(ALPHABET.charAt(rnd.nextInt(ALPHABET.length())));
        return sb.toString();
    }

    /** "K7M2QX" → "K7M-2QX", "ABCDEFGH" → "ABCD-EFGH" (chia đôi). null → null. */
    public static String display(String code) {
        if (code == null || code.length() < 2) return code;
        int h = code.length() / 2;
        return code.substring(0, h) + "-" + code.substring(h);
    }

    /** Bỏ "-" và khoảng trắng, đổi chữ hoa (mã phòng / mã kích hoạt người dùng nhập). null → "". */
    public static String normalize(String input) {
        if (input == null) return "";
        return input.replaceAll("[\\s-]", "").toUpperCase(Locale.ROOT);
    }

    /** Mã người dùng: bỏ khoảng trắng 2 đầu; sai định dạng → null; hợp lệ → chữ hoa. */
    public static String studentCode(String input) {
        if (input == null) return null;
        String t = input.trim();
        return STUDENT_CODE.matcher(t).matches() ? t.toUpperCase(Locale.ROOT) : null;
    }

    public static boolean validPin(String pin) {
        return pin != null && PIN.matcher(pin).matches();
    }
}
