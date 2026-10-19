package com.lcms.server.api.user;

import com.lcms.server.common.Check;
import com.lcms.server.monitoring.DashboardService;
import com.lcms.server.notification.NotificationService;
import com.lcms.server.security.AuthInterceptor;
import com.lcms.server.security.AuthUser;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api")
public class UserNotificationController {
    private final NotificationService notifications;
    private final DashboardService dashboard;

    public UserNotificationController(NotificationService notifications, DashboardService dashboard) {
        this.notifications = notifications;
        this.dashboard = dashboard;
    }

    @GetMapping("/notifications")
    public Map<String, Object> list(@RequestAttribute(AuthInterceptor.ATTR) AuthUser me, @RequestParam(required = false) Boolean unread,
                                    @RequestParam(required = false) Integer limit) {
        return notifications.list(me, Boolean.TRUE.equals(unread), Check.clamp(limit, 50, 1, 200));
    }

    @PostMapping("/notifications/{id}/read")
    public Map<String, Object> read(@RequestAttribute(AuthInterceptor.ATTR) AuthUser me, @PathVariable long id) {
        notifications.markRead(me, id);
        return Map.of("ok", true);
    }

    @PostMapping("/notifications/read-all")
    public Map<String, Object> readAll(@RequestAttribute(AuthInterceptor.ATTR) AuthUser me) {
        notifications.markAllRead(me);
        return Map.of("ok", true);
    }

    @GetMapping("/dashboard")
    public Map<String, Object> dashboard(@RequestAttribute(AuthInterceptor.ATTR) AuthUser me) { return dashboard.forUser(me); }
}
