package com.lcms.server;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.lcms.server.common.Check;
import com.lcms.server.common.Hashes;
import com.lcms.server.common.Rows;
import com.lcms.server.exception.ApiException;
import com.lcms.server.tcp.protocol.Envelope;
import com.lcms.server.tcp.protocol.ProtocolCodec;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;
import org.junit.jupiter.api.Test;

class CoreLogicTest {

    @Test
    void agentProofMatchesProtocolDefinition() {
        // protocol/message-format.md: credentialHash = SHA-256(secret); proof = HMAC-SHA256(credentialHash, nonce)
        String credentialHash = Hashes.sha256Hex("lcms-secret-PC-01");
        assertEquals(64, credentialHash.length());
        String proof = Hashes.hmacSha256Hex(credentialHash, "nonce-123");
        assertEquals(proof, Hashes.hmacSha256Hex(credentialHash, "nonce-123"));
        assertFalse(proof.equals(Hashes.hmacSha256Hex(credentialHash, "nonce-124")));
        assertTrue(Hashes.constantTimeEquals(proof, proof));
        assertFalse(Hashes.constantTimeEquals(proof, "x"));
    }

    @Test
    void rowsConvertSnakeCaseToCamelCase() {
        Map<String, Object> row = new LinkedHashMap<>();
        row.put("device_code", "PC-01");
        row.put("is_read", true);
        row.put("created_at", java.sql.Timestamp.from(Instant.parse("2026-01-01T00:00:00Z")));
        Map<String, Object> out = Rows.camel(row);
        assertEquals("PC-01", out.get("deviceCode"));
        assertEquals(true, out.get("isRead"));
        assertEquals(Instant.parse("2026-01-01T00:00:00Z"), out.get("createdAt"));
    }

    @Test
    void inputValidationRejectsBadValues() {
        assertThrows(ApiException.class, () -> Check.username("a b"));
        assertThrows(ApiException.class, () -> Check.deviceCode("PC 01"));
        assertThrows(ApiException.class, () -> Check.email("not-an-email"));
        assertEquals("PC-01", Check.deviceCode("PC-01"));
        assertEquals(100, Check.clamp(500, 10, 1, 100));
    }

    @Test
    void codecRoundTripAndTimestampCheck() throws Exception {
        ProtocolCodec codec = new ProtocolCodec(new ObjectMapper().findAndRegisterModules());
        Envelope e = Envelope.of("HEARTBEAT", "PC-01", null, Map.of("locked", false));
        Envelope back = codec.decode(codec.encode(e));
        assertEquals("HEARTBEAT", back.type());
        assertEquals("PC-01", back.deviceId());
        assertFalse(back.bool("locked", true));
        assertTrue(codec.isTimestampAcceptable(back));
        Envelope old = new Envelope("HEARTBEAT", "id", Instant.now().minusSeconds(3600).toString(), "PC-01", null, Map.of());
        assertFalse(codec.isTimestampAcceptable(old));
    }
}
