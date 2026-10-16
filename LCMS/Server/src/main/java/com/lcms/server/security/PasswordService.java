package com.lcms.server.security;

import com.lcms.server.exception.ApiException;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.stereotype.Component;

@Component
public class PasswordService {
    private final BCryptPasswordEncoder encoder = new BCryptPasswordEncoder(10);

    public String hash(String raw) { return encoder.encode(raw); }

    public boolean matches(String raw, String hash) {
        return raw != null && hash != null && encoder.matches(raw, hash);
    }

    /** Chính sách mật khẩu: ≥ 8 ký tự, có chữ và số. */
    public void validatePolicy(String raw) {
        if (raw == null || raw.length() < 8 || raw.length() > 100) throw ApiException.badRequest("Mật khẩu phải dài 8–100 ký tự");
        boolean letter = raw.chars().anyMatch(Character::isLetter);
        boolean digit = raw.chars().anyMatch(Character::isDigit);
        if (!letter || !digit) throw ApiException.badRequest("Mật khẩu phải gồm cả chữ và số");
    }
}
