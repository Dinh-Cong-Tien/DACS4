package vn.edu.vku.labmaster.tcp;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.DataInputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.net.Socket;
import java.time.Instant;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicLong;

/** Một kết nối TCP của Agent. Đúng MỘT khóa ghi cho mỗi socket (Single Writer Law). */
public class ClientSession {

    private static final Logger log = LoggerFactory.getLogger(ClientSession.class);

    private final Socket socket;
    private final DataInputStream in;
    private final OutputStream out;
    private final String remoteIp;

    private volatile Integer computerId;
    private volatile String mac;
    private volatile Integer roomId;
    private volatile String computerName;
    private volatile Instant lastSeen = Instant.now();
    private volatile boolean replaced;

    private final AtomicBoolean closed = new AtomicBoolean();
    private final AtomicBoolean cleanedUp = new AtomicBoolean();

    // Dùng bởi các handler (không cần đồng bộ chặt)
    private volatile long lastHeartbeatDbWriteMs;
    private volatile long lastMetricDbWriteMs;
    private volatile long lastAttendanceTouchMs; // v1.6 điểm danh: last_seen ≤ 1 lần / 60 s
    private final AtomicLong frameSeq = new AtomicLong();

    public ClientSession(Socket socket) throws IOException {
        this.socket = socket;
        this.in = new DataInputStream(new BufferedInputStream(socket.getInputStream()));
        this.out = new BufferedOutputStream(socket.getOutputStream(), 64 * 1024);
        this.remoteIp = socket.getInetAddress() != null ? socket.getInetAddress().getHostAddress() : "?";
    }

    /** Chỉ dùng cho unit test (không có socket thật). */
    protected ClientSession(String fakeIp) {
        this.socket = null;
        this.in = null;
        this.out = OutputStream.nullOutputStream();
        this.remoteIp = fakeIp;
    }

    public Packet read(int maxPayloadBytes) throws IOException {
        return PacketDecoder.read(in, maxPayloadBytes);
    }

    /**
     * Ghi header + payload trong CÙNG một lần giữ khóa rồi flush.
     * @return false nếu ghi lỗi (socket đã bị đóng để luồng đọc tự dọn phiên).
     */
    public synchronized boolean send(int opcode, byte[] payload) {
        if (closed.get()) return false;
        try {
            out.write(PacketEncoder.encode(opcode, payload));
            out.flush();
            return true;
        } catch (IOException e) {
            log.debug("Ghi {} tới {} thất bại: {}", Opcode.name(opcode), describe(), e.getMessage());
            close();
            return false;
        }
    }

    public boolean send(int opcode) {
        return send(opcode, Packet.EMPTY);
    }

    public boolean sendJson(int opcode, Object body) {
        return send(opcode, Json.bytes(body));
    }

    /** Idempotent, KHÔNG lấy khóa ghi: đóng socket giải phóng luồng đang kẹt trong write(). */
    public void close() {
        if (closed.compareAndSet(false, true) && socket != null) {
            try {
                socket.close();
            } catch (IOException ignored) {
                // đã đóng
            }
        }
    }

    /** true đúng 1 lần – đảm bảo việc dọn phiên (EOF + OfflineScanner cùng lúc) chỉ chạy một lần. */
    public boolean markCleanedUp() {
        return cleanedUp.compareAndSet(false, true);
    }

    public boolean isClosed() { return closed.get(); }
    public Socket socket() { return socket; }
    public String remoteIp() { return remoteIp; }
    public Integer computerId() { return computerId; }
    public String mac() { return mac; }
    public Integer roomId() { return roomId; }
    public String computerName() { return computerName; }
    public Instant lastSeen() { return lastSeen; }
    public void touch() { lastSeen = Instant.now(); }
    public void setLastSeen(Instant t) { lastSeen = t; }
    public boolean isReplaced() { return replaced; }
    public void markReplaced() { replaced = true; }

    public void bind(Integer computerId, String mac, Integer roomId, String computerName) {
        this.computerId = computerId;
        this.mac = mac;
        this.roomId = roomId;
        this.computerName = computerName;
    }

    public long lastHeartbeatDbWriteMs() { return lastHeartbeatDbWriteMs; }
    public void setLastHeartbeatDbWriteMs(long v) { lastHeartbeatDbWriteMs = v; }
    public long lastMetricDbWriteMs() { return lastMetricDbWriteMs; }
    public void setLastMetricDbWriteMs(long v) { lastMetricDbWriteMs = v; }
    public long lastAttendanceTouchMs() { return lastAttendanceTouchMs; }
    public void setLastAttendanceTouchMs(long v) { lastAttendanceTouchMs = v; }
    public long nextFrameSeq() { return frameSeq.incrementAndGet(); }

    public String describe() {
        return (computerName != null ? computerName : "?") + " [" + (mac != null ? mac : "-") + "] " + remoteIp;
    }
}
