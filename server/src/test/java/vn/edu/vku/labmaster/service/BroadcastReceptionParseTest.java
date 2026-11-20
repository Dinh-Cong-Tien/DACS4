package vn.edu.vku.labmaster.service;

import org.junit.jupiter.api.Test;
import vn.edu.vku.labmaster.tcp.Json;

import java.nio.charset.StandardCharsets;

import static org.assertj.core.api.Assertions.assertThat;

/** v1.7 – METRICS_REPORT.broadcast. */
class BroadcastReceptionParseTest {

    private static com.fasterxml.jackson.databind.JsonNode j(String s) throws Exception {
        return Json.parse(s.getBytes(StandardCharsets.UTF_8));
    }

    @Test
    void valid_clamped() throws Exception {
        var m = MetricService.parseBroadcast(j("{\"fps\":9.53,\"lossPercent\":250,\"lastFrameAgeMs\":-5,\"state\":\"DEGRADED\"}"));
        assertThat(m).containsEntry("fps", 9.5).containsEntry("lossPercent", 100.0).containsEntry("lastFrameAgeMs", 0L)
                .containsEntry("state", "DEGRADED");
    }

    @Test
    void invalid_null() throws Exception {
        assertThat(MetricService.parseBroadcast(null)).isNull();
        assertThat(MetricService.parseBroadcast(j("{\"state\":\"HACK\"}"))).isNull();
        assertThat(MetricService.parseBroadcast(j("{\"x\":1}"))).isNull();
        assertThat(MetricService.parseBroadcast(j("{\"state\":\"NO_SIGNAL\"}"))).containsEntry("lastFrameAgeMs", null);
    }
}
