package com.lcms.server.tcp.connection;

import com.lcms.server.tcp.protocol.Envelope;
import com.lcms.server.tcp.protocol.ProtocolCodec;
import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.TimeUnit;

/** Một kết nối TCP của một Agent. Ghi dữ liệu qua hàng đợi + luồng ghi riêng để Agent chậm không làm nghẽn luồng gọi. */
public final class ClientConnection {
    private final Socket socket;
    private final ProtocolCodec codec;
    private final BlockingQueue<byte[]> outbox = new ArrayBlockingQueue<>(256);
    private final Thread writer;
    private final Instant connectedAt = Instant.now();
    private volatile boolean closed;
    private volatile long lastHeartbeatMs = System.currentTimeMillis();
    private volatile Long deviceId;
    private volatile String deviceCode;
    private volatile String agentId;

    public ClientConnection(Socket socket, ProtocolCodec codec) {
        this.socket = socket;
        this.codec = codec;
        this.writer = new Thread(this::writeLoop, "tcp-writer-" + socket.getRemoteSocketAddress());
        this.writer.setDaemon(true);
    }

    public void start() { writer.start(); }

    public void bind(long deviceId, String deviceCode, String agentId) {
        this.deviceId = deviceId;
        this.deviceCode = deviceCode;
        this.agentId = agentId;
    }

    public Long deviceId() { return deviceId; }

    public String deviceCode() { return deviceCode; }

    public String agentId() { return agentId; }

    public Instant connectedAt() { return connectedAt; }

    public boolean isClosed() { return closed; }

    public void touchHeartbeat() { lastHeartbeatMs = System.currentTimeMillis(); }

    public long lastHeartbeatMs() { return lastHeartbeatMs; }

    public String remoteIp() {
        if (socket.getRemoteSocketAddress() instanceof InetSocketAddress a && a.getAddress() != null) {
            String ip = a.getAddress().getHostAddress();
            return ip.startsWith("::ffff:") ? ip.substring(7) : ip;
        }
        return "";
    }

    /** Gửi và chờ tối đa 2 giây nếu hàng đợi đầy (dùng cho command). */
    public boolean send(Envelope e) { return send(e, false); }

    /** droppable=true: bỏ message nếu hàng đợi đầy (dùng cho dữ liệu tần suất cao: frame, chuột, phím). */
    public boolean send(Envelope e, boolean droppable) {
        if (closed) return false;
        byte[] bytes = (codec.encode(e) + "\n").getBytes(StandardCharsets.UTF_8);
        try {
            return droppable ? outbox.offer(bytes) : outbox.offer(bytes, 2, TimeUnit.SECONDS);
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            return false;
        }
    }

    private void writeLoop() {
        try {
            OutputStream out = socket.getOutputStream();
            while (!closed) {
                byte[] b = outbox.poll(500, TimeUnit.MILLISECONDS);
                if (b == null) continue;
                out.write(b);
                // gộp các message đang chờ rồi flush một lần
                byte[] next;
                while ((next = outbox.poll()) != null) out.write(next);
                out.flush();
            }
        } catch (IOException e) {
            close();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    /** Gửi hết các message đang chờ rồi đóng (dùng khi từ chối xác thực để Agent nhận được AUTH_RESPONSE). */
    public void closeAfterFlush() {
        try {
            long deadline = System.currentTimeMillis() + 1500;
            while (!outbox.isEmpty() && System.currentTimeMillis() < deadline) Thread.sleep(20);
            Thread.sleep(50);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
        close();
    }

    public void close() {
        if (closed) return;
        closed = true;
        try { socket.close(); } catch (IOException ignored) { }
        writer.interrupt();
    }
}
