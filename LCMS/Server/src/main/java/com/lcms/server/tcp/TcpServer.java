package com.lcms.server.tcp;

import com.lcms.server.config.AppProperties;
import com.lcms.server.gui.SocketLogService;
import com.lcms.server.tcp.handler.AgentSessionHandler;
import jakarta.annotation.PreDestroy;
import java.io.IOException;
import java.net.ServerSocket;
import java.net.Socket;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;

/** TCP Server nhận kết nối từ Agent (đa client, mỗi client một luồng xử lý). */
@Component
public class TcpServer {
    private static final Logger log = LoggerFactory.getLogger(TcpServer.class);
    private static final int MAX_CONNECTIONS = 500;
    private final AppProperties props;
    private final AgentSessionHandler handler;
    private final AtomicInteger active = new AtomicInteger();
    private final AtomicInteger seq = new AtomicInteger();
    private final ExecutorService pool = Executors.newCachedThreadPool(r -> {
        Thread t = new Thread(r, "tcp-agent-" + seq.incrementAndGet());
        t.setDaemon(true);
        return t;
    });
    private volatile ServerSocket serverSocket;
    private volatile boolean running;

    private final SocketLogService socketLogs;

    public TcpServer(AppProperties props, AgentSessionHandler handler, SocketLogService socketLogs) {
        this.props = props;
        this.handler = handler;
        this.socketLogs = socketLogs;
    }

    @EventListener(ApplicationReadyEvent.class)
    public void start() throws IOException {
        serverSocket = new ServerSocket(props.getTcpPort());
        running = true;
        Thread acceptor = new Thread(this::acceptLoop, "tcp-acceptor");
        acceptor.setDaemon(true);
        acceptor.start();
        log.info("TCP Server (Agent) đang lắng nghe cổng {}", props.getTcpPort());
        socketLogs.log("TCP-START", "Máy chủ TCP Socket đang lắng nghe trên cổng " + props.getTcpPort());
    }

    private void acceptLoop() {
        while (running) {
            try {
                Socket s = serverSocket.accept();
                if (active.get() >= MAX_CONNECTIONS) {
                    s.close();
                    continue;
                }
                active.incrementAndGet();
                pool.execute(() -> {
                    try {
                        handler.handle(s);
                    } finally {
                        active.decrementAndGet();
                    }
                });
            } catch (IOException e) {
                if (running) log.warn("Lỗi accept: {}", e.getMessage());
            }
        }
    }

    public int activeConnections() { return active.get(); }

    public int port() { return props.getTcpPort(); }

    @PreDestroy
    public void stop() {
        running = false;
        try {
            if (serverSocket != null) serverSocket.close();
        } catch (IOException ignored) { }
        pool.shutdownNow();
    }
}
