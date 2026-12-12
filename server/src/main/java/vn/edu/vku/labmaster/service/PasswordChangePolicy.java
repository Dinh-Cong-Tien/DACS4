package vn.edu.vku.labmaster.service;

import com.fasterxml.jackson.databind.JsonNode;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import vn.edu.vku.labmaster.entity.SystemSetting;
import vn.edu.vku.labmaster.entity.User;
import vn.edu.vku.labmaster.repository.SystemSettingRepository;
import vn.edu.vku.labmaster.tcp.Json;

import java.time.LocalDateTime;
import java.util.Set;
import java.util.TreeSet;

/**
 * FT-01 – bắt buộc đổi mật khẩu ở lần đăng nhập đầu. Một tài khoản phải đổi mật khẩu khi:
 * <ul>
 *   <li>vẫn dùng mật khẩu mẫu công khai {@value #DEFAULT_PASSWORD} (seed admin/teacher trong db/init.sql), hoặc</li>
 *   <li>vừa được quản trị viên tạo / đặt lại mật khẩu (id nằm trong system_settings key {@value #KEY}).</li>
 * </ul>
 * Không thêm cột vào bảng users → không phải migrate DB đang chạy (ddl-auto=validate).
 */
@Service
public class PasswordChangePolicy {

    public static final String KEY = "password_change_required";
    public static final String DEFAULT_PASSWORD = "Password@123";

    private final SystemSettingRepository settings;
    private final PasswordEncoder encoder;

    public PasswordChangePolicy(SystemSettingRepository settings, PasswordEncoder encoder) {
        this.settings = settings;
        this.encoder = encoder;
    }

    public boolean required(User u) {
        if (u == null) return false;
        if (pending().contains(u.getId())) return true;
        return u.getPasswordHash() != null && encoder.matches(DEFAULT_PASSWORD, u.getPasswordHash());
    }

    @Transactional
    public void mark(Integer userId, Integer actorId) {
        if (userId == null) return;
        Set<Integer> ids = pending();
        if (ids.add(userId)) save(ids, actorId);
    }

    @Transactional
    public void clear(Integer userId) {
        if (userId == null) return;
        Set<Integer> ids = pending();
        if (ids.remove(userId)) save(ids, userId);
    }

    Set<Integer> pending() {
        Set<Integer> ids = new TreeSet<>();
        settings.findById(KEY).map(SystemSetting::getValue).ifPresent(v -> {
            if (v != null && v.isArray()) for (JsonNode n : v) if (n.canConvertToInt()) ids.add(n.asInt());
        });
        return ids;
    }

    private void save(Set<Integer> ids, Integer actorId) {
        SystemSetting s = settings.findById(KEY).orElseGet(() -> new SystemSetting(KEY));
        s.setValue(Json.MAPPER.valueToTree(ids));
        s.setUpdatedBy(actorId);
        s.setUpdatedAt(LocalDateTime.now());
        settings.save(s);
    }
}
