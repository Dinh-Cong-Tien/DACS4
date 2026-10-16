package com.lcms.agent;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.lcms.agent.authentication.Authenticator;
import com.lcms.agent.network.connection.Json;
import com.lcms.agent.network.connection.Message;
import com.lcms.agent.network.connection.MessageCodec;
import com.lcms.agent.network.reconnect.ReconnectPolicy;
import java.util.LinkedHashMap;
import java.util.Map;
import org.junit.jupiter.api.Test;

class JsonAndAuthTest {
    @Test
    void jsonRoundTrip() {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("a", "xin chào \"quote\"\n");
        m.put("n", 42L);
        m.put("d", 3.5);
        m.put("b", true);
        m.put("z", null);
        Map<String, Object> back = Json.parseObject(Json.write(m));
        assertEquals("xin chào \"quote\"\n", back.get("a"));
        assertEquals(42L, back.get("n"));
        assertEquals(3.5, back.get("d"));
        assertEquals(true, back.get("b"));
    }

    @Test
    void codecRoundTrip() {
        Message m = MessageCodec.decode(MessageCodec.encode("HEARTBEAT", "PC-01", null, Map.of("state", "RUNNING")));
        assertEquals("HEARTBEAT", m.type);
        assertEquals("PC-01", m.deviceId);
        assertEquals("RUNNING", m.str("state", ""));
    }

    @Test
    void proofIsDeterministicAndNonceDependent() {
        Authenticator a = new Authenticator("secret");
        assertEquals(a.proof("n1"), a.proof("n1"));
        assertTrue(!a.proof("n1").equals(a.proof("n2")));
        assertEquals(64, a.proof("n1").length());
    }

    @Test
    void backoffCapsAtMax() {
        ReconnectPolicy p = new ReconnectPolicy(1000, 30000);
        long last = 0;
        for (int i = 0; i < 12; i++) last = p.nextDelayMs();
        assertTrue(last <= 30000);
    }
}
