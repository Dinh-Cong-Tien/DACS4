package vn.edu.vku.labmaster.service;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import vn.edu.vku.labmaster.security.StompDestinations;
import vn.edu.vku.labmaster.tcp.Json;

import java.nio.charset.StandardCharsets;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

/** v1.7 – trường failSafe của HANDSHAKE_REQ (docs/01 §3, docs/07 §1c). */
class FailSafeReportTest {

    private static JsonNode json(String s) throws Exception {
        return Json.parse(s.getBytes(StandardCharsets.UTF_8));
    }

    @Test
    void absentOrNotObject_null() throws Exception {
        assertNull(ComputerEventService.parseFailSafe(null));
        assertNull(ComputerEventService.parseFailSafe(json("{\"failSafe\":null}").get("failSafe")));
        assertNull(ComputerEventService.parseFailSafe(Json.MAPPER.readTree("\"x\"")));
    }

    @Test
    void validReport_parsedAndAuditDetails() throws Exception {
        var r = ComputerEventService.parseFailSafe(json(
                "{\"at\":\"2026-11-20T09:30:15.000+07:00\",\"silenceSeconds\":17.26,\"states\":[\"LOCKED\",\"BROADCAST\"],\"count\":2}"));
        assertEquals(17.3, r.silenceSeconds());
        assertEquals(List.of("LOCKED", "BROADCAST"), r.states());
        assertEquals(2, r.count());
        assertEquals("silence=17.3s, states=LOCKED+BROADCAST, count=2, at=2026-11-20T09:30:15.000+07:00, RELOCKED",
                r.auditDetails(true));
    }

    @Test
    void hostileValues_clampedAndFiltered() throws Exception {
        var r = ComputerEventService.parseFailSafe(json(
                "{\"silenceSeconds\":-5,\"states\":[\"LOCKED\",\"HACK\",\"LOCKED\",1],\"count\":999999,\"at\":\"" + "x".repeat(60) + "\"}"));
        assertEquals(0, r.silenceSeconds());
        assertEquals(List.of("LOCKED"), r.states());
        assertEquals(1000, r.count());
        assertNull(r.at());
        assertEquals("silence=0.0s, states=LOCKED, count=1000", r.auditDetails(false));
        var empty = ComputerEventService.parseFailSafe(json("{}"));
        assertEquals(1, empty.count());
        assertEquals("silence=0.0s, states=UNKNOWN, count=1", empty.auditDetails(false));
    }

    @Test
    void eventsTopic_isWhitelisted() {
        assertEquals(StompDestinations.Kind.GLOBAL, StompDestinations.parseSubscribe(ComputerEventService.TOPIC).kind());
    }
}
