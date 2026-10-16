package com.lcms.server.security;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.lcms.server.common.Hashes;
import com.lcms.server.config.AppProperties;
import com.lcms.server.exception.ApiException;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.Map;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

/** JWT HS256 tự cài đặt (không cần thư viện ngoài). */
@Component
public class JwtService {
    private static final Logger log = LoggerFactory.getLogger(JwtService.class);
    private static final Base64.Encoder B64 = Base64.getUrlEncoder().withoutPadding();
    private static final Base64.Decoder B64D = Base64.getUrlDecoder();
    private final ObjectMapper mapper;
    private final byte[] key;

    public record Claims(long userId, String username, String role, String jti, Instant expiresAt) { }

    public JwtService(AppProperties props, ObjectMapper mapper) {
        this.mapper = mapper;
        String secret = props.getJwt().getSecret();
        if (secret == null || secret.length() < 32) throw new IllegalStateException("lcms.jwt.secret phải dài tối thiểu 32 ký tự");
        if (secret.startsWith("lcms-dev-secret")) log.warn("Đang dùng JWT secret mặc định - hãy đặt LCMS_JWT_SECRET khi triển khai thật!");
        this.key = secret.getBytes(StandardCharsets.UTF_8);
    }

    public String create(long userId, String username, String role, String jti, Instant expiresAt) {
        try {
            Map<String, Object> header = Map.of("alg", "HS256", "typ", "JWT");
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("sub", String.valueOf(userId));
            body.put("usr", username);
            body.put("role", role);
            body.put("jti", jti);
            body.put("iat", Instant.now().getEpochSecond());
            body.put("exp", expiresAt.getEpochSecond());
            String h = B64.encodeToString(mapper.writeValueAsBytes(header));
            String p = B64.encodeToString(mapper.writeValueAsBytes(body));
            return h + "." + p + "." + sign(h + "." + p);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    public Claims verify(String token) {
        try {
            String[] parts = token == null ? new String[0] : token.split("\\.");
            if (parts.length != 3) throw ApiException.unauthorized("Token không hợp lệ");
            if (!Hashes.constantTimeEquals(sign(parts[0] + "." + parts[1]), parts[2])) throw ApiException.unauthorized("Token không hợp lệ");
            Map<String, Object> body = mapper.readValue(B64D.decode(parts[1]), new TypeReference<Map<String, Object>>() { });
            long exp = ((Number) body.get("exp")).longValue();
            if (Instant.now().getEpochSecond() >= exp) throw ApiException.unauthorized("Phiên đăng nhập đã hết hạn");
            return new Claims(Long.parseLong((String) body.get("sub")), (String) body.get("usr"), (String) body.get("role"),
                    (String) body.get("jti"), Instant.ofEpochSecond(exp));
        } catch (ApiException e) {
            throw e;
        } catch (Exception e) {
            throw ApiException.unauthorized("Token không hợp lệ");
        }
    }

    private String sign(String data) throws Exception {
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(key, "HmacSHA256"));
        return B64.encodeToString(mac.doFinal(data.getBytes(StandardCharsets.UTF_8)));
    }
}
