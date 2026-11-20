package vn.edu.vku.labmaster.security;

import io.jsonwebtoken.Claims;
import io.jsonwebtoken.JwtException;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.io.Decoders;
import io.jsonwebtoken.security.Keys;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.stereotype.Service;
import vn.edu.vku.labmaster.config.LabmasterProperties;

import javax.crypto.SecretKey;
import java.util.Date;
import java.util.List;

/** JWT HS256: sub = username, uid, role, exp (docs/03 Mục 1.1). */
@Service
public class JwtService {

    private final SecretKey key;
    private final long expirationSeconds;

    public JwtService(LabmasterProperties props) {
        if (props.jwt() == null || props.jwt().secret() == null || props.jwt().secret().isBlank()) {
            throw new IllegalStateException("Thiếu JWT_SECRET (copy .env.example thành .env ở thư mục gốc)");
        }
        this.key = Keys.hmacShaKeyFor(Decoders.BASE64.decode(props.jwt().secret()));
        this.expirationSeconds = props.jwt().expirationHours() * 3600L;
    }

    public long expirationSeconds() {
        return expirationSeconds;
    }

    public String issue(Integer userId, String username, String role) {
        long now = System.currentTimeMillis();
        return Jwts.builder()
                .subject(username)
                .claim("uid", userId)
                .claim("role", role)
                .issuedAt(new Date(now))
                .expiration(new Date(now + expirationSeconds * 1000))
                .signWith(key, Jwts.SIG.HS256)
                .compact();
    }

    /** @return người dùng nếu token hợp lệ, null nếu sai/hết hạn. */
    public AuthUser verify(String token) {
        if (token == null || token.isBlank()) return null;
        try {
            Claims c = Jwts.parser().verifyWith(key).build().parseSignedClaims(token).getPayload();
            Number uid = c.get("uid", Number.class);
            String role = c.get("role", String.class);
            if (uid == null || role == null) return null;
            return new AuthUser(uid.intValue(), c.getSubject(), role);
        } catch (JwtException | IllegalArgumentException e) {
            return null;
        }
    }

    public static UsernamePasswordAuthenticationToken toAuthentication(AuthUser u) {
        return new UsernamePasswordAuthenticationToken(u, null, List.of(new SimpleGrantedAuthority(u.role())));
    }

    public static String bearer(String header) {
        if (header == null) return null;
        String h = header.trim();
        return h.regionMatches(true, 0, "Bearer ", 0, 7) ? h.substring(7).trim() : null;
    }
}
