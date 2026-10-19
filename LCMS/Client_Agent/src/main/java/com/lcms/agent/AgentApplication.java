package com.lcms.agent;

import com.lcms.agent.config.AgentConfig;
import com.lcms.agent.service.AgentService;
import java.io.PrintStream;
import java.nio.charset.StandardCharsets;

public final class AgentApplication {
    private AgentApplication() {}

    public static void main(String[] args) {
        // Log tiếng Việt hiển thị đúng trên mọi console
        System.setOut(new PrintStream(System.out, true, StandardCharsets.UTF_8));
        System.setErr(new PrintStream(System.err, true, StandardCharsets.UTF_8));
        AgentConfig cfg = AgentConfig.load();
        AgentService service = new AgentService(cfg);
        Runtime.getRuntime().addShutdownHook(new Thread(service::stop, "agent-shutdown"));
        service.run();
    }
}
