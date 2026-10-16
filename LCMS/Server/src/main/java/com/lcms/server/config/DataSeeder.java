package com.lcms.server.config;

import com.lcms.server.security.PasswordService;
import jakarta.annotation.PostConstruct;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/** Tạo tài khoản demo (cần BCrypt nên không đặt trong SQL) và phân quyền mẫu cho USER. */
@Component
public class DataSeeder {
    private static final Logger log = LoggerFactory.getLogger(DataSeeder.class);
    private final JdbcTemplate jdbc;
    private final PasswordService passwords;
    private final AppProperties props;

    public DataSeeder(DatabaseInitializer dbInit, JdbcTemplate jdbc, PasswordService passwords, AppProperties props) {
        this.jdbc = jdbc;
        this.passwords = passwords;
        this.props = props;
    }

    @PostConstruct
    public void seed() {
        Long users = jdbc.queryForObject("SELECT COUNT(*) FROM users", Long.class);
        if (users != null && users > 0) return;
        jdbc.update("INSERT INTO users (username, email, password_hash, full_name, role) VALUES (?,?,?,?,'ADMIN')",
                "admin", "admin@lcms.local", passwords.hash(props.getSeed().getAdminPassword()), "Quản trị viên");
        jdbc.update("INSERT INTO users (username, email, password_hash, full_name, role) VALUES (?,?,?,?,'USER')",
                "user", "user@lcms.local", passwords.hash(props.getSeed().getUserPassword()), "Nguyễn Văn User");
        // USER mẫu: xem được Room A kèm màn hình; chỉ xem thông số PC-04 (không xem màn hình)
        jdbc.update("INSERT INTO user_permissions (user_id, room_id, can_view_screen) "
                + "SELECT u.id, r.id, TRUE FROM users u, rooms r WHERE u.username='user' AND r.name='Room A' ON CONFLICT DO NOTHING");
        jdbc.update("INSERT INTO user_permissions (user_id, device_id, can_view_screen) "
                + "SELECT u.id, d.id, FALSE FROM users u, devices d WHERE u.username='user' AND d.device_code='PC-04' ON CONFLICT DO NOTHING");
        log.info("Đã tạo tài khoản demo: admin / user (mật khẩu theo cấu hình lcms.seed.*)");
    }
}
