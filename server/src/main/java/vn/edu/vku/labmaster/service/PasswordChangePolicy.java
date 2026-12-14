package vn.edu.vku.labmaster.service;

import com.fasterxml.jackson.databind.JsonNode;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;
import vn.edu.vku.labmaster.entity.SystemSetting;
import vn.edu.vku.labmaster.entity.User;
import vn.edu.vku.labmaster.repository.SystemSettingRepository;
import vn.edu.vku.labmaster.tcp.Json;

import java.time.LocalDateTime;
import java.util.Set;
import java.util.TreeSet;
import java.util.concurrent.locks.ReentrantLock;
import java.util.function.Consumer;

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

    /**
     * Danh sách id là 1 dòng JSON đọc – sửa – ghi: quản trị viên tạo tài khoản B (mark) đúng lúc A đổi xong mật khẩu
     * (clear) → lần ghi sau đè lần ghi trước. Khóa trong tiến trình (1 Server) bao trọn giao dịch riêng (REQUIRES_NEW, commit
     * trước khi nhả khóa) để hai thao tác chạy lần lượt.
     */
    private final ReentrantLock lock = new ReentrantLock();
    private TransactionTemplate tx;

    public PasswordChangePolicy(SystemSettingRepository settings, PasswordEncoder encoder) {
        this.settings = settings;
        this.encoder = encoder;
    }

    @Autowired(required = false)
    void setTransactionManager(PlatformTransactionManager tm) {
        TransactionTemplate t = new TransactionTemplate(tm);
        t.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        this.tx = t;
    }

    private void update(Consumer<Set<Integer>> change, Integer actorId) {
        lock.lock();
        try {
            Runnable work = () -> {
                Set<Integer> ids = pending();
                Set<Integer> before = new TreeSet<>(ids);
                change.accept(ids);
                if (!ids.equals(before)) save(ids, actorId);
            };
            if (tx != null) tx.executeWithoutResult(s -> work.run());
            else work.run();
        } finally {
            lock.unlock();
        }
    }

    public boolean required(User u) {
        return required(u, pending());
    }

    /** Dùng khi kiểm nhiều tài khoản một lúc (danh sách tài khoản): đọc danh sách chờ 1 lần. */
    public boolean required(User u, Set<Integer> pendingIds) {
        if (u == null) return false;
        if (pendingIds.contains(u.getId())) return true;
        return usesDefault(u.getPasswordHash());
    }

    public Set<Integer> pendingIds() {
        return pending();
    }

    /**
     * BCrypt cố ý chậm (~50–100 ms/lần) → nhớ kết quả theo chuỗi băm. Đổi mật khẩu = chuỗi băm mới → tự kiểm lại.
     * Giới hạn kích thước để không phình bộ nhớ.
     */
    private final java.util.Map<String, Boolean> defaultHashCache = new java.util.concurrent.ConcurrentHashMap<>();

    private boolean usesDefault(String hash) {
        if (hash == null) return false;
        Boolean hit = defaultHashCache.get(hash);
        if (hit != null) return hit;
        boolean v = encoder.matches(DEFAULT_PASSWORD, hash);
        if (defaultHashCache.size() > 1000) defaultHashCache.clear();
        defaultHashCache.put(hash, v);
        return v;
    }

    public void mark(Integer userId, Integer actorId) {
        if (userId == null) return;
        update(ids -> ids.add(userId), actorId);
    }

    public void clear(Integer userId) {
        if (userId == null) return;
        update(ids -> ids.remove(userId), userId);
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
