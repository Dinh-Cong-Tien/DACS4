package vn.edu.vku.labmaster.tcp;

import jakarta.annotation.PreDestroy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.stereotype.Service;
import vn.edu.vku.labmaster.config.LabmasterProperties;

import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.SocketException;
import java.nio.charset.StandardCharsets;

/**
 * Bộ trả lời UDP tự tìm Server (v1.3 – docs/01 Mục 8). Lắng nghe {@code labmaster.discovery-port} (mặc định 8889)
 * trên 0.0.0.0 bằng 1 luồng daemon. Cổng bận → chỉ WARN, Server vẫn chạy (Agent cấu hình IP tay vẫn kết nối được).
 * Phản hồi kèm {@code proof} HMAC để Agent loại Server giả mạo – secret KHÔNG bao giờ đi trên mạng.
 */
@Service
public class DiscoveryResponder implements ApplicationRunner {

    private static final Logger log = LoggerFactory.getLogger(DiscoveryResponder.class);
    public static final int MAX_REPLIES_PER_SECOND_PER_IP = 20;

    private final LabmasterProperties props;
    private final int httpPort;
    private final byte[] secret;
    private final String serverName;
    private final DiscoveryRateLimiter limiter =
            new DiscoveryRateLimiter(MAX_REPLIES_PER_SECOND_PER_IP, System::currentTimeMillis);

    private volatile DatagramSocket socket;
    private volatile boolean running;

    public DiscoveryResponder(LabmasterProperties props, @Value("${server.port:8080}") int httpPort) {
        this.props = props;
        this.httpPort = httpPort;
        String s = props.agentSecret();
        this.secret = (s == null ? "" : s).getBytes(StandardCharsets.UTF_8);
        this.serverName = hostName();
    }

    @Override
    public void run(ApplicationArguments args) {
        start();
    }

    /** Mở cổng + chạy luồng trả lời. Mọi lỗi (cổng bận, cổng sai, secret trống) chỉ WARN – không chặn Server khởi động. */
    void start() {
        int port = props.discoveryPortOrDefault();
        if (secret.length == 0) { // HMAC không có khóa → Agent không thể xác minh proof; đừng trả lời vô ích
            log.warn("AGENT_HANDSHAKE_SECRET trống – tắt UDP discovery, Agent phải cấu hình IP Server thủ công");
            return;
        }
        DatagramSocket ds = null;
        try {
            ds = new DatagramSocket(null);
            ds.setBroadcast(true);
            ds.bind(new InetSocketAddress("0.0.0.0", port));
        } catch (SocketException | IllegalArgumentException | SecurityException e) {
            // IllegalArgumentException: cổng ngoài 0–65535 (SERVER_DISCOVERY_PORT cấu hình sai) – trước đây làm hỏng khởi động
            if (ds != null) ds.close();
            log.warn("Không mở được cổng UDP discovery {} ({}) – Agent phải cấu hình IP Server thủ công", port, e.getMessage());
            return;
        }
        socket = ds;
        running = true;
        Thread t = new Thread(this::serve, "lm-discovery");
        t.setDaemon(true);
        t.start();
        log.info("UDP Discovery listening on port {} (serverName={})", ds.getLocalPort(), serverName);
    }

    private void serve() {
        DatagramSocket ds = socket;
        byte[] buf = new byte[2048]; // lớn hơn 512 để phát hiện datagram quá cỡ (bị bỏ qua)
        while (running) {
            DatagramPacket p = new DatagramPacket(buf, buf.length);
            try {
                ds.receive(p);
            } catch (Exception e) {
                if (!running || ds.isClosed()) break;
                log.debug("Discovery receive lỗi: {}", e.getMessage());
                continue;
            }
            try {
                handle(ds, p);
            } catch (Exception e) {
                log.debug("Discovery xử lý lỗi: {}", e.toString());
            }
        }
    }

    private void handle(DatagramSocket ds, DatagramPacket p) throws Exception {
        if (p.getPort() <= 0) return; // nguồn cổng 0 → không gửi trả được
        String nonce = DiscoveryProtocol.parseRequest(p.getData(), p.getOffset(), p.getLength());
        if (nonce == null) return; // datagram rác → im lặng bỏ qua
        InetAddress from = p.getAddress();
        if (!limiter.allow(from.getHostAddress())) return;
        byte[] out = DiscoveryProtocol.buildResponse(nonce, props.tcp().port(), httpPort, serverName, secret);
        ds.send(new DatagramPacket(out, out.length, from, p.getPort()));
        log.debug("Discovery: trả lời {}:{}", from.getHostAddress(), p.getPort());
    }

    /** Cổng đang lắng nghe (-1 nếu không mở được). */
    public int boundPort() {
        DatagramSocket ds = socket;
        return ds == null ? -1 : ds.getLocalPort();
    }

    @PreDestroy
    public void shutdown() {
        running = false;
        DatagramSocket ds = socket;
        if (ds != null) ds.close();
    }

    private static String hostName() {
        try {
            String h = InetAddress.getLocalHost().getHostName();
            if (h != null && !h.isBlank()) return h;
        } catch (Exception ignored) {
            // dùng biến môi trường bên dưới
        }
        String env = System.getenv("COMPUTERNAME");
        return env == null || env.isBlank() ? "labmaster-server" : env;
    }
}
