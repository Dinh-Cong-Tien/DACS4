package com.lcms.server.config;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

@Component
@ConfigurationProperties(prefix = "lcms")
public class AppProperties {
    private int tcpPort = 9090;
    private boolean devMode = true;
    private String corsOrigins = "*";
    private final Jwt jwt = new Jwt();
    private final Seed seed = new Seed();

    public int getTcpPort() { return tcpPort; }

    public void setTcpPort(int tcpPort) { this.tcpPort = tcpPort; }

    public boolean isDevMode() { return devMode; }

    public void setDevMode(boolean devMode) { this.devMode = devMode; }

    public String getCorsOrigins() { return corsOrigins; }

    public void setCorsOrigins(String corsOrigins) { this.corsOrigins = corsOrigins; }

    public Jwt getJwt() { return jwt; }

    public Seed getSeed() { return seed; }

    public String[] corsOriginPatterns() { return corsOrigins.split("\\s*,\\s*"); }

    public static class Jwt {
        private String secret = "";
        private int tokenHours = 8;

        public String getSecret() { return secret; }

        public void setSecret(String secret) { this.secret = secret; }

        public int getTokenHours() { return tokenHours; }

        public void setTokenHours(int tokenHours) { this.tokenHours = tokenHours; }
    }

    public static class Seed {
        private String adminPassword = "Admin@123";
        private String userPassword = "User@123";

        public String getAdminPassword() { return adminPassword; }

        public void setAdminPassword(String adminPassword) { this.adminPassword = adminPassword; }

        public String getUserPassword() { return userPassword; }

        public void setUserPassword(String userPassword) { this.userPassword = userPassword; }
    }
}
