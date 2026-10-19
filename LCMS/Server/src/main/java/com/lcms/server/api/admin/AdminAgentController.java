package com.lcms.server.api.admin;

import com.lcms.server.agent.AgentService;
import com.lcms.server.common.ClientIp;
import com.lcms.server.security.AuthInterceptor;
import com.lcms.server.security.AuthUser;
import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/admin/agents")
public class AdminAgentController {
    private final AgentService agents;

    public AdminAgentController(AgentService agents) { this.agents = agents; }

    @GetMapping
    public List<Map<String, Object>> list() { return agents.list(); }

    @PostMapping("/{deviceId}/reset-credential")
    public Map<String, Object> reset(@RequestAttribute(AuthInterceptor.ATTR) AuthUser me, @PathVariable long deviceId, HttpServletRequest req) {
        return agents.regenerateCredential(me, deviceId, ClientIp.of(req));
    }
}
