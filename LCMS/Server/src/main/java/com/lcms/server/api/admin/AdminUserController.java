package com.lcms.server.api.admin;

import com.lcms.server.common.ClientIp;
import com.lcms.server.security.AuthInterceptor;
import com.lcms.server.security.AuthUser;
import com.lcms.server.user.UserService;
import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import java.util.Map;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/admin/users")
public class AdminUserController {
    private final UserService users;

    public AdminUserController(UserService users) { this.users = users; }

    public record PasswordRequest(String newPassword) { }

    @GetMapping
    public List<Map<String, Object>> list(@RequestParam(required = false) String q, @RequestParam(required = false) String role, @RequestParam(required = false) String status) {
        return users.list(q, role, status);
    }

    @GetMapping("/{id}")
    public Map<String, Object> get(@PathVariable long id) { return users.get(id); }

    @PostMapping
    public Map<String, Object> create(@RequestAttribute(AuthInterceptor.ATTR) AuthUser me, @RequestBody UserService.CreateUser r, HttpServletRequest req) {
        return users.create(me, r, ClientIp.of(req));
    }

    @PutMapping("/{id}")
    public Map<String, Object> update(@RequestAttribute(AuthInterceptor.ATTR) AuthUser me, @PathVariable long id, @RequestBody UserService.UpdateUser r, HttpServletRequest req) {
        return users.update(me, id, r, ClientIp.of(req));
    }

    @DeleteMapping("/{id}")
    public Map<String, Object> delete(@RequestAttribute(AuthInterceptor.ATTR) AuthUser me, @PathVariable long id, HttpServletRequest req) {
        users.delete(me, id, ClientIp.of(req));
        return Map.of("ok", true);
    }

    @PostMapping("/{id}/reset-password")
    public Map<String, Object> reset(@RequestAttribute(AuthInterceptor.ATTR) AuthUser me, @PathVariable long id, @RequestBody PasswordRequest r, HttpServletRequest req) {
        users.resetPassword(me, id, r.newPassword(), ClientIp.of(req));
        return Map.of("ok", true);
    }

    @GetMapping("/{id}/permissions")
    public List<Map<String, Object>> permissions(@PathVariable long id) { return users.permissions(id); }

    @PutMapping("/{id}/permissions")
    public List<Map<String, Object>> setPermissions(@RequestAttribute(AuthInterceptor.ATTR) AuthUser me, @PathVariable long id,
                                                    @RequestBody List<UserService.Grant> grants, HttpServletRequest req) {
        return users.setPermissions(me, id, grants, ClientIp.of(req));
    }
}
