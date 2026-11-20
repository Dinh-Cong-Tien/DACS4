package vn.edu.vku.labmaster.tcp;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicLong;

import static org.assertj.core.api.Assertions.assertThat;

/** UDP discovery (v1.3 – docs/01 Mục 8): đọc yêu cầu, HMAC proof (vector cố định), loại datagram rác, rate limit. */
class DiscoveryProtocolTest {

    static final String SECRET = "VKU_DACS4_LABMASTER_SECRET_2026";
    static final String NONCE = "0123456789abcdef0123456789abcdef";

    private static String parse(String json) {
        byte[] b = json.getBytes(StandardCharsets.UTF_8);
        return DiscoveryProtocol.parseRequest(b, 0, b.length);
    }

    @Test
    void validRequest_returnsNonce() {
        assertThat(parse("{\"type\":\"LM_DISCOVER\",\"v\":1,\"nonce\":\"" + NONCE + "\"}")).isEqualTo(NONCE);
        assertThat(parse("{\"nonce\":\"0123456789ABCDEF0123456789ABCDEF\",\"v\":1,\"type\":\"LM_DISCOVER\",\"x\":0}"))
                .isEqualTo("0123456789ABCDEF0123456789ABCDEF");
    }

    @Test
    void validRequest_withOffset() {
        byte[] json = ("{\"type\":\"LM_DISCOVER\",\"v\":1,\"nonce\":\"" + NONCE + "\"}").getBytes(StandardCharsets.UTF_8);
        byte[] buf = new byte[json.length + 10];
        System.arraycopy(json, 0, buf, 5, json.length);
        assertThat(DiscoveryProtocol.parseRequest(buf, 5, json.length)).isEqualTo(NONCE);
    }

    @Test
    void badDatagrams_areIgnored() {
        assertThat(parse("")).isNull();
        assertThat(parse("not json")).isNull();
        assertThat(parse("[1,2,3]")).isNull();
        assertThat(parse("{\"type\":\"LM_SERVER\",\"v\":1,\"nonce\":\"" + NONCE + "\"}")).isNull();      // sai type
        assertThat(parse("{\"v\":1,\"nonce\":\"" + NONCE + "\"}")).isNull();                               // thiếu type
        assertThat(parse("{\"type\":\"LM_DISCOVER\",\"v\":2,\"nonce\":\"" + NONCE + "\"}")).isNull();    // sai v
        assertThat(parse("{\"type\":\"LM_DISCOVER\",\"v\":\"1\",\"nonce\":\"" + NONCE + "\"}")).isNull(); // v là chuỗi
        assertThat(parse("{\"type\":\"LM_DISCOVER\",\"nonce\":\"" + NONCE + "\"}")).isNull();             // thiếu v
        assertThat(parse("{\"type\":\"LM_DISCOVER\",\"v\":1,\"nonce\":\"0123\"}")).isNull();              // nonce ngắn
        assertThat(parse("{\"type\":\"LM_DISCOVER\",\"v\":1,\"nonce\":\"" + NONCE + "0\"}")).isNull();   // 33 ký tự
        assertThat(parse("{\"type\":\"LM_DISCOVER\",\"v\":1,\"nonce\":\"zz23456789abcdef0123456789abcdef\"}")).isNull(); // không hex
        assertThat(parse("{\"type\":\"LM_DISCOVER\",\"v\":1,\"nonce\":12345}")).isNull();
        assertThat(DiscoveryProtocol.parseRequest(null, 0, 0)).isNull();
    }

    @Test
    void oversizedDatagram_isIgnoredEvenIfValidJson() {
        String pad = "x".repeat(600);
        String json = "{\"type\":\"LM_DISCOVER\",\"v\":1,\"nonce\":\"" + NONCE + "\",\"pad\":\"" + pad + "\"}";
        assertThat(json.getBytes(StandardCharsets.UTF_8).length).isGreaterThan(512);
        assertThat(parse(json)).isNull();
    }

    @Test
    void proof_matchesKnownVector() {
        // Vector cố định (docs/01 Mục 8.3) – Agent C# phải ra đúng chuỗi này
        assertThat(DiscoveryProtocol.proof(SECRET.getBytes(StandardCharsets.UTF_8), NONCE, 8888))
                .isEqualTo("acc478f60164236e8b2608a728a129a22a3fab700a3ee08060960bbfe2cac650");
        // Vector dùng chung với unit test của Agent C# (docs/01 Mục 8.3)
        assertThat(DiscoveryProtocol.proof(SECRET.getBytes(StandardCharsets.UTF_8), "00112233445566778899aabbccddeeff", 8888))
                .isEqualTo("2cdd94ff0100656182b9f9eb60e25eac1bcf0601d2c08f128a45d71d9cb4b745");
        assertThat(DiscoveryProtocol.proof("key".getBytes(StandardCharsets.UTF_8), "00112233445566778899aabbccddeeff", 8888))
                .isEqualTo("79dd6954e8b4485345c6d5dceef443177fdd5655662ca10992212e4ceab1bc62");
    }

    @Test
    void proof_dependsOnSecretAndPort() {
        byte[] s = SECRET.getBytes(StandardCharsets.UTF_8);
        String p = DiscoveryProtocol.proof(s, NONCE, 8888);
        assertThat(DiscoveryProtocol.proof(s, NONCE, 8898)).isNotEqualTo(p);
        assertThat(DiscoveryProtocol.proof("WRONG".getBytes(StandardCharsets.UTF_8), NONCE, 8888)).isNotEqualTo(p);
    }

    @Test
    void response_containsAllFields_andNoSecret() throws Exception {
        byte[] out = DiscoveryProtocol.buildResponse(NONCE, 8888, 8080, "LAB-SERVER", SECRET.getBytes(StandardCharsets.UTF_8));
        String s = new String(out, StandardCharsets.UTF_8);
        assertThat(s).doesNotContain(SECRET);
        JsonNode n = new ObjectMapper().readTree(out);
        assertThat(n.path("type").asText()).isEqualTo("LM_SERVER");
        assertThat(n.path("v").asInt()).isEqualTo(1);
        assertThat(n.path("nonce").asText()).isEqualTo(NONCE);
        assertThat(n.path("tcpPort").asInt()).isEqualTo(8888);
        assertThat(n.path("httpPort").asInt()).isEqualTo(8080);
        assertThat(n.path("serverName").asText()).isEqualTo("LAB-SERVER");
        assertThat(n.path("proof").asText()).isEqualTo("acc478f60164236e8b2608a728a129a22a3fab700a3ee08060960bbfe2cac650");
        assertThat(out.length).isLessThanOrEqualTo(512);
    }

    @Test
    void rateLimiter_20PerSecondPerIp_resetsNextSecond() {
        AtomicLong now = new AtomicLong(1_000_000);
        DiscoveryRateLimiter rl = new DiscoveryRateLimiter(20, now::get);
        for (int i = 0; i < 20; i++) assertThat(rl.allow("10.0.0.1")).isTrue();
        assertThat(rl.allow("10.0.0.1")).isFalse();
        assertThat(rl.allow("10.0.0.2")).isTrue(); // IP khác không bị ảnh hưởng
        now.addAndGet(999);
        assertThat(rl.allow("10.0.0.1")).isFalse(); // vẫn cùng giây
        now.addAndGet(1);
        assertThat(rl.allow("10.0.0.1")).isTrue();  // giây mới
        assertThat(rl.trackedIps()).isEqualTo(1);   // bộ đếm giây cũ đã được dọn
    }
}
