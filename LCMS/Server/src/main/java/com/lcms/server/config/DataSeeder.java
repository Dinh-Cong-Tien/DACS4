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
        jdbc.update("INSERT INTO users (username, email, password_hash, full_name, role) VALUES (?,?,?,?,'TEACHER')",
                "gv01", "gv01@lcms.local", passwords.hash(props.getSeed().getUserPassword()), "Giảng viên Trần Thị Mai (GV01)");
        jdbc.update("INSERT INTO users (username, email, password_hash, full_name, role) VALUES (?,?,?,?,'STUDENT')",
                "sv01", "sv01@lcms.local", passwords.hash(props.getSeed().getUserPassword()), "Sinh viên Nguyễn Văn An (SV01)");
        // Phân quyền cho GV01
        jdbc.update("INSERT INTO user_permissions (user_id, room_id, can_view_screen) "
                + "SELECT u.id, r.id, TRUE FROM users u, rooms r WHERE u.username='gv01' AND r.name='Phòng Lab 01' ON CONFLICT DO NOTHING");
        log.info("Đã tạo tài khoản demo: admin / gv01 / sv01 (mật khẩu theo cấu hình lcms.seed.*)");
    }
}
