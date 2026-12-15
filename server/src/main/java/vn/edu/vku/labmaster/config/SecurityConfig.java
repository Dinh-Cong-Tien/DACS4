package vn.edu.vku.labmaster.config;

import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;
import vn.edu.vku.labmaster.dto.ErrorBody;
import vn.edu.vku.labmaster.security.JwtAuthFilter;
import vn.edu.vku.labmaster.security.JwtService;
import vn.edu.vku.labmaster.repository.UserRepository;

import java.io.IOException;
import java.util.List;

@Configuration
@EnableMethodSecurity
public class SecurityConfig {

    @Bean
    public SecurityFilterChain filterChain(HttpSecurity http, JwtService jwtService, UserRepository users, ObjectMapper mapper) throws Exception {
        http.csrf(c -> c.disable())
                .cors(c -> c.configurationSource(corsSource()))
                .sessionManagement(s -> s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .httpBasic(b -> b.disable())
                .formLogin(f -> f.disable())
                .authorizeHttpRequests(a -> a
                        .requestMatchers(HttpMethod.OPTIONS, "/**").permitAll()
                        .requestMatchers(HttpMethod.POST, "/api/v1/auth/login").permitAll()
                        .requestMatchers("/ws-lab/**", "/error").permitAll()
                        // v1.10: Agent tải đề / nộp bài thực hành – không JWT, xác thực bằng token HMAC (WorkspaceService)
                        .requestMatchers(HttpMethod.GET, "/api/v1/agent/workspaces/*/starter").permitAll()
                        .requestMatchers(HttpMethod.POST, "/api/v1/agent/workspaces/*/submission").permitAll()
                        // v1.19: Agent tải file giảng viên gửi – token HMAC riêng từng máy (ClassroomActionService)
                        .requestMatchers(HttpMethod.GET, "/api/v1/agent/files/*").permitAll()
                        .anyRequest().authenticated())
                .exceptionHandling(e -> e
                        .authenticationEntryPoint((req, res, ex) -> write(res, mapper, 401, "UNAUTHORIZED",
                                "Chưa đăng nhập hoặc phiên đã hết hạn", req.getRequestURI()))
                        .accessDeniedHandler((req, res, ex) -> write(res, mapper, 403, "FORBIDDEN",
                                "Không đủ quyền thực hiện thao tác này", req.getRequestURI())))
                .addFilterBefore(new JwtAuthFilter(jwtService, users), UsernamePasswordAuthenticationFilter.class);
        return http.build();
    }

    @Bean
    public PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder(10);
    }

    /** docs/03 Mục 0: Electron production chạy từ file://, dev từ http://localhost:5173. */
    @Bean
    public CorsConfigurationSource corsSource() {
        CorsConfiguration c = new CorsConfiguration();
        c.setAllowedOriginPatterns(List.of("*"));
        c.setAllowedHeaders(List.of("*"));
        c.setAllowedMethods(List.of("GET", "POST", "PUT", "DELETE", "OPTIONS"));
        // v1.10: Admin App đọc tên file tải về (bài tập thực hành) từ Content-Disposition
        c.setExposedHeaders(List.of("Content-Disposition", "X-Captured-At", "X-Client-Host")); // v1.22: ảnh màn hình giảng viên
        c.setMaxAge(3600L);
        UrlBasedCorsConfigurationSource src = new UrlBasedCorsConfigurationSource();
        src.registerCorsConfiguration("/**", c);
        return src;
    }

    private static void write(HttpServletResponse res, ObjectMapper mapper, int status, String error, String msg, String path)
            throws IOException {
        res.setStatus(status);
        res.setContentType(MediaType.APPLICATION_JSON_VALUE);
        res.setCharacterEncoding("UTF-8");
        mapper.writeValue(res.getOutputStream(), ErrorBody.of(status, error, msg, path));
    }
}
