package com.lcms.server.api.admin;

import com.lcms.server.broadcast.BroadcastService;
import com.lcms.server.common.ClientIp;
import com.lcms.server.device.TargetSpec;
import com.lcms.server.security.AuthInterceptor;
import com.lcms.server.security.AuthUser;
import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/admin/broadcast")
public class AdminBroadcastController {
    private final BroadcastService broadcasts;

    public AdminBroadcastController(BroadcastService broadcasts) { this.broadcasts = broadcasts; }

    public record StartRequest(String scope, Long deviceId, Long roomId, List<Long> deviceIds, String title) { }

    @GetMapping
    public Map<String, Object> state() { return broadcasts.state(); }

    @PostMapping("/start")
    public Map<String, Object> start(@RequestAttribute(AuthInterceptor.ATTR) AuthUser me, @RequestBody StartRequest r, HttpServletRequest req) {
        return broadcasts.start(me, new TargetSpec(r.scope(), r.deviceId(), r.roomId(), r.deviceIds()), r.title(), ClientIp.of(req));
    }

    @PostMapping("/stop")
    public Map<String, Object> stop(@RequestAttribute(AuthInterceptor.ATTR) AuthUser me, HttpServletRequest req) {
        return broadcasts.stop(me, ClientIp.of(req));
    }
}
