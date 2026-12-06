package vn.edu.vku.labmaster.tcp;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import vn.edu.vku.labmaster.config.LabmasterProperties;

import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.net.SocketTimeoutException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicLong;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;

/** DiscoveryResponder thật trên cổng UDP ngẫu nhiên: trả lời đúng, bỏ qua rác, không làm hỏng khởi động khi cấu hình sai. */
class DiscoveryResponderTest {

    static final String SECRET = "VKU_DACS4_LABMASTER_SECRET_2026";
    final List<DiscoveryResponder> started = new ArrayList<>();

    private DiscoveryResponder responder(String secret, Integer port) {
        var props = new LabmasterProperties(new LabmasterProperties.Tcp(8888, 10, 1 << 20), secret, 1, null, null, null, port, null, null);
        DiscoveryResponder r = new DiscoveryResponder(props, 8080);
        started.add(r);
        return r;
    }

    @AfterEach
    void stop() {
        started.forEach(DiscoveryResponder::shutdown);
    }

    private static byte[] ask(int port, byte[] payload) throws Exception {
        try (DatagramSocket c = new DatagramSocket()) {
            c.setSoTimeout(700);
            c.send(new DatagramPacket(payload, payload.length, InetAddress.getLoopbackAddress(), port));
            byte[] buf = new byte[2048];
            DatagramPacket p = new DatagramPacket(buf, buf.length);
            try {
                c.receive(p);
            } catch (SocketTimeoutException e) {
                return null;
            }
            byte[] out = new byte[p.getLength()];
            System.arraycopy(buf, 0, out, 0, out.length);
            return out;
        }
    }

    @Test
    void repliesWithValidProof_andIgnoresGarbage() throws Exception {
        DiscoveryResponder r = responder(SECRET, 0);
        r.start();
        int port = r.boundPort();
        assertThat(port).isPositive();

        String nonce = "00112233445566778899aabbccddeeff";
        byte[] reply = ask(port, ("{\"type\":\"LM_DISCOVER\",\"v\":1,\"nonce\":\"" + nonce + "\"}").getBytes(StandardCharsets.UTF_8));
        assertThat(reply).isNotNull();
        JsonNode n = new ObjectMapper().readTree(reply);
        assertThat(n.path("nonce").asText()).isEqualTo(nonce);
        assertThat(n.path("tcpPort").asInt()).isEqualTo(8888);
        assertThat(n.path("httpPort").asInt()).isEqualTo(8080);
        assertThat(n.path("proof").asText()).isEqualTo("2cdd94ff0100656182b9f9eb60e25eac1bcf0601d2c08f128a45d71d9cb4b745");

        assertThat(ask(port, "not json".getBytes(StandardCharsets.UTF_8))).isNull();
        // luồng trả lời vẫn sống sau datagram rác
        assertThat(ask(port, ("{\"type\":\"LM_DISCOVER\",\"v\":1,\"nonce\":\"" + nonce + "\"}").getBytes(StandardCharsets.UTF_8))).isNotNull();
    }

    @Test
    void portInUse_onlyWarns() throws Exception {
        try (DatagramSocket busy = new DatagramSocket(0, InetAddress.getByName("0.0.0.0"))) {
            DiscoveryResponder r = responder(SECRET, busy.getLocalPort());
            assertThatCode(r::start).doesNotThrowAnyException();
            assertThat(r.boundPort()).isEqualTo(-1);
        }
    }

    /** Lỗi: SERVER_DISCOVERY_PORT ngoài 0–65535 ném IllegalArgumentException từ ApplicationRunner → Server không khởi động. */
    @Test
    void invalidPort_onlyWarns_doesNotBreakStartup() {
        DiscoveryResponder r = responder(SECRET, 70000);
        assertThatCode(r::start).doesNotThrowAnyException();
        assertThat(r.boundPort()).isEqualTo(-1);
    }

    @Test
    void blankSecret_disablesDiscovery() {
        DiscoveryResponder r = responder("", 0);
        assertThatCode(r::start).doesNotThrowAnyException();
        assertThat(r.boundPort()).isEqualTo(-1);
    }

    @Test
    void shutdown_closesSocket() throws Exception {
        DiscoveryResponder r = responder(SECRET, 0);
        r.start();
        int port = r.boundPort();
        r.shutdown();
        // cổng được giải phóng → mở lại được
        try (DatagramSocket again = new DatagramSocket(port)) {
            assertThat(again.getLocalPort()).isEqualTo(port);
        }
    }

    /** Giả hàng nghìn IP nguồn trong cùng 1 giây: map bộ đếm bị chặn trần. */
    @Test
    void rateLimiter_capsTrackedIpsWithinOneSecond() {
        AtomicLong now = new AtomicLong(5_000);
        DiscoveryRateLimiter rl = new DiscoveryRateLimiter(20, 100, now::get);
        for (int i = 0; i < 100; i++) assertThat(rl.allow("10.1.0." + i)).isTrue();
        assertThat(rl.allow("10.2.0.1")).isFalse();     // IP mới khi map đầy
        assertThat(rl.allow("10.1.0.5")).isTrue();      // IP đã đếm vẫn xét bình thường
        assertThat(rl.trackedIps()).isEqualTo(100);
        now.addAndGet(1000);
        assertThat(rl.allow("10.2.0.1")).isTrue();      // giây mới → dọn sạch
        assertThat(rl.trackedIps()).isEqualTo(1);
    }
}
