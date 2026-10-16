package com.lcms.agent.registration;

import com.lcms.agent.monitoring.SystemInfo;
import java.util.Map;

/** Tạo payload REGISTER / SYSTEM_INFO. */
public final class Registrar {
    private final String agentVersion;

    public Registrar(String agentVersion) { this.agentVersion = agentVersion; }

    public Map<String, Object> registerPayload() { return SystemInfo.collect(agentVersion); }
}
