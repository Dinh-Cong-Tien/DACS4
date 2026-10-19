package com.lcms.agent.network.connection;

import java.io.BufferedReader;
import java.io.BufferedWriter;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStreamWriter;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.Map;

/** Một kết nối TCP tới Central Server. Gửi an toàn đa luồng; đọc theo dòng (NDJSON). */
public final class ServerConnection implements AutoCloseable {
    private final String deviceId;
    private final Socket socket = new Socket();
    private BufferedReader in;
    private BufferedWriter out;
    private volatile boolean closed;

    public ServerConnection(String deviceId) { this.deviceId = deviceId; }

    public void connect(String host, int port, int timeoutMs) throws IOException {
        socket.setTcpNoDelay(true);
        socket.setKeepAlive(true);
        socket.connect(new InetSocketAddress(host, port), timeoutMs);
        in = new BufferedReader(new InputStreamReader(socket.getInputStream(), StandardCharsets.UTF_8), 1 << 16);
        out = new BufferedWriter(new OutputStreamWriter(socket.getOutputStream(), StandardCharsets.UTF_8), 1 << 16);
    }

    public void setReadTimeout(int ms) throws IOException { socket.setSoTimeout(ms); }

    public void send(String type, String commandId, Map<String, Object> payload) throws IOException {
        String line = MessageCodec.encode(type, deviceId, commandId, payload);
        synchronized (this) {
            if (closed) throw new IOException("Connection đã đóng");
            out.write(line);
            out.write('\n');
            out.flush();
        }
    }

    /** Đọc một message; trả null khi server đóng kết nối. Ném SocketTimeoutException nếu quá read-timeout. */
    public Message read() throws IOException {
        String line = in.readLine();
        if (line == null) return null;
        if (line.isBlank()) return read();
        return MessageCodec.decode(line);
    }

    public boolean isClosed() { return closed; }

    @Override
    public void close() {
        closed = true;
        try { socket.close(); } catch (IOException ignored) { }
    }
}
