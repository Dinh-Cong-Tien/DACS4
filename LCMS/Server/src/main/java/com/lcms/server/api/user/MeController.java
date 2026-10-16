package com.lcms.server.api.user;

import com.lcms.server.common.ClientIp;
import com.lcms.server.common.Check;
import com.lcms.server.security.AuthInterceptor;
import com.lcms.server.security.AuthUser;
import com.lcms.server.user.UserService;
import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Tự phục vụ: hồ sơ, tùy chọn giao diện, lịch sử hoạt động. Dùng chung cho ADMIN và USER. */
@RestController
@RequestMapping("/api/me")
public class MeController {
    private final UserService users;

    public MeController(UserService users) { this.users = users; }

    @GetMapping("/profile")
    public Map<String, Object> profile(@RequestAttribute(AuthInterceptor.ATTR) AuthUser me) { return users.get(me.id()); }

    /** Chỉ các trường được gửi mới được cập nhật; avatarUrl = "" để xóa ảnh. */
    @PutMapping("/profile")
    public Map<String, Object> update(@RequestAttribute(AuthInterceptor.ATTR) AuthUser me, @RequestBody Map<String, Object> body, HttpServletRequest req) {
        return users.updateProfile(me, str(body.get("fullName")), str(body.get("email")), str(body.get("avatarUrl")), body.containsKey("avatarUrl"), ClientIp.of(req));
    }

    @GetMapping("/preferences")
    public Map<String, Object> prefs(@RequestAttribute(AuthInterceptor.ATTR) AuthUser me) { return users.preferences(me); }

    @PutMapping("/preferences")
    public Map<String, Object> setPrefs(@RequestAttribute(AuthInterceptor.ATTR) AuthUser me, @RequestBody Map<String, Object> body) {
        return users.setPreferences(me, body);
    }

    @GetMapping("/activity")
    public List<Map<String, Object>> activity(@RequestAttribute(AuthInterceptor.ATTR) AuthUser me, @RequestParam(required = false) Integer limit) {
        return users.activity(me, Check.clamp(limit, 50, 1, 200));
    }

    private static String str(Object o) { return o == null ? null : o.toString(); }
}
