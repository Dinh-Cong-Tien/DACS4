package vn.edu.vku.labmaster.tcp;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.regex.Pattern;

/**
 * Định dạng datagram UDP tự tìm Server (docs/01 Mục 8). Lớp thuần, không phụ thuộc Spring → test trực tiếp.
 *
 * <pre>
 * Agent → Server: {"type":"LM_DISCOVER","v":1,"nonce":"&lt;32 hex&gt;"}
 * Server → Agent: {"type":"LM_SERVER","v":1,"nonce":"...","tcpPort":8888,"httpPort":8080,"serverName":"...","proof":"&lt;hex&gt;"}
 * proof = hex chữ thường của HMAC-SHA256(key = UTF-8 secret, msg = UTF-8 (nonce + "|" + tcpPort))
 * </pre>
 */
public final class DiscoveryProtocol {

    public static final int MAX_DATAGRAM_BYTES = 512;
    public static final String REQUEST_TYPE = "LM_DISCOVER";
    public static final String RESPONSE_TYPE = "LM_SERVER";
    public static final int VERSION = 1;

    private static final Pattern NONCE = Pattern.compile("^[0-9a-fA-F]{32}$");
    private static final ObjectMapper MAPPER = new ObjectMapper();

    private DiscoveryProtocol() {}

    /**
     * Đọc datagram yêu cầu.
     * @return nonce nếu hợp lệ; {@code null} nếu phải bỏ qua (quá 512 B, JSON sai, sai type/v, nonce không phải 32 hex).
     */
    public static String parseRequest(byte[] data, int offset, int length) {
        if (data == null || length <= 0 || length > MAX_DATAGRAM_BYTES) return null;
        JsonNode n;
        try {
            n = MAPPER.readTree(data, offset, length);
        } catch (Exception e) {
            return null;
        }
        if (n == null || !n.isObject()) return null;
        JsonNode type = n.get("type");
        if (type == null || !type.isTextual() || !REQUEST_TYPE.equals(type.asText())) return null;
        JsonNode v = n.get("v");
        if (v == null || !v.isIntegralNumber() || v.asLong() != VERSION) return null;
        JsonNode nonce = n.get("nonce");
        if (nonce == null || !nonce.isTextual() || !NONCE.matcher(nonce.asText()).matches()) return null;
        return nonce.asText();
    }

    /** HMAC-SHA256(secret, nonce + "|" + tcpPort) dạng hex chữ thường. */
    public static String proof(byte[] secret, String nonce, int tcpPort) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret, "HmacSHA256"));
            byte[] h = mac.doFinal((nonce + "|" + tcpPort).getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(h);
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("HmacSHA256 không khả dụng", e);
        }
    }

    /** Datagram phản hồi (UTF-8 JSON) – trả nguyên văn nonce của Agent. */
    public static byte[] buildResponse(String nonce, int tcpPort, int httpPort, String serverName, byte[] secret) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("type", RESPONSE_TYPE);
        m.put("v", VERSION);
        m.put("nonce", nonce);
        m.put("tcpPort", tcpPort);
        m.put("httpPort", httpPort);
        m.put("serverName", serverName);
        m.put("proof", proof(secret, nonce, tcpPort));
        try {
            return MAPPER.writeValueAsBytes(m);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }
}
