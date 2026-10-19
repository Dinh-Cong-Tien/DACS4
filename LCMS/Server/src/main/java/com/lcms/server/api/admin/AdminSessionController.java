package com.lcms.server.api.admin;

import com.lcms.server.common.Check;
import com.lcms.server.common.ClientIp;
import com.lcms.server.security.AuthInterceptor;
import com.lcms.server.security.AuthUser;
import com.lcms.server.session.SessionService;
import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/admin/sessions")
public class AdminSessionController {
    private final SessionService sessions;

    public AdminSessionController(SessionService sessions) { this.sessions = sessions; }

    @GetMapping
    public Map<String, Object> overview(@RequestParam(required = false) String status, @RequestParam(required = false) Integer limit) {
        return sessions.overview(status, Check.clamp(limit, 50, 1, 200));
    }

    /** kind: view | control | broadcast | login */
    @PostMapping("/{kind}/{id}/end")
    public Map<String, Object> end(@RequestAttribute(AuthInterceptor.ATTR) AuthUser me, @PathVariable String kind, @PathVariable long id, HttpServletRequest req) {
        sessions.endSession(me, kind, id, ClientIp.of(req));
        return Map.of("ok", true);
    }
}
