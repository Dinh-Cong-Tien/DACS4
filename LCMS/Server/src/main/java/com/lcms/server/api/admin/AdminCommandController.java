package com.lcms.server.api.admin;

import com.lcms.server.command.CommandService;
import com.lcms.server.common.Check;
import com.lcms.server.common.ClientIp;
import com.lcms.server.device.TargetSpec;
import com.lcms.server.lockdown.LockdownService;
import com.lcms.server.security.AuthInterceptor;
import com.lcms.server.security.AuthUser;
import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/admin")
public class AdminCommandController {
    private final LockdownService lockdown;
    private final CommandService commands;

    public AdminCommandController(LockdownService lockdown, CommandService commands) {
        this.lockdown = lockdown;
        this.commands = commands;
    }

    /** scope: DEVICE (deviceId) | ROOM (roomId) | ALL | SELECTED (deviceIds). */
    public record LockRequest(String scope, Long deviceId, Long roomId, List<Long> deviceIds, String message) {
        TargetSpec spec() { return new TargetSpec(scope, deviceId, roomId, deviceIds); }
    }

    @PostMapping("/lockdown/lock")
    @ResponseStatus(HttpStatus.ACCEPTED)
    public Map<String, Object> lock(@RequestAttribute(AuthInterceptor.ATTR) AuthUser me, @RequestBody LockRequest r, HttpServletRequest req) {
        return lockdown.lock(me, r.spec(), r.message(), ClientIp.of(req));
    }

    @PostMapping("/lockdown/unlock")
    @ResponseStatus(HttpStatus.ACCEPTED)
    public Map<String, Object> unlock(@RequestAttribute(AuthInterceptor.ATTR) AuthUser me, @RequestBody LockRequest r, HttpServletRequest req) {
        return lockdown.unlock(me, r.spec(), ClientIp.of(req));
    }

    @GetMapping("/commands/groups")
    public List<Map<String, Object>> groups(@RequestParam(required = false) Integer limit) { return commands.recentGroups(Check.clamp(limit, 50, 1, 200)); }

    @GetMapping("/commands/groups/{id}")
    public Map<String, Object> group(@PathVariable long id) { return commands.groupDetail(id); }

    @GetMapping("/commands")
    public List<Map<String, Object>> commands(@RequestParam(required = false) Integer limit) { return commands.recentCommands(Check.clamp(limit, 100, 1, 500)); }
}
