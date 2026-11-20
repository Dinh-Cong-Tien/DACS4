package vn.edu.vku.labmaster.tcp;

import jakarta.annotation.PreDestroy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.scheduling.TaskScheduler;
import org.springframework.stereotype.Service;
import vn.edu.vku.labmaster.config.LabmasterProperties;
import vn.edu.vku.labmaster.repository.ComputerRepository;
import vn.edu.vku.labmaster.service.ComputerService;
import vn.edu.vku.labmaster.service.ExamService;
import vn.edu.vku.labmaster.tcp.handler.HandshakeHandler;

import java.io.DataInputStream;
import java.io.EOFException;
import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketException;
import java.net.SocketTimeoutException;
import java.time.Instant;
import java.util.Map;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.SynchronousQueue;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

/** Máy chủ TCP đa luồng cổng 8888 với worker pool CÓ GIỚI HẠN THẬT (docs/05 Mục 1). */
@Service
public class TcpServerService implements ApplicationRunner {

    private static final Logger log = LoggerFactory.getLogger(TcpServerService.class);
    private static final int HANDSHAKE_TIMEOUT_MS = 5000;
    private static final int FULL_DISCARD_MAX_BYTES = 64 * 1024;
    /** Gói đầu tiên (HANDSHAKE_REQ) đến trước khi xác thực → giới hạn nhỏ, không cho cấp phát 8 MB. */
    private static final int HANDSHAKE_MAX_BYTES = 64 * 1024;

    private final LabmasterProperties props;
    private final HandshakeHandler handshake;
    private final PacketDispatcher dispatcher;
    private final ComputerService computerService;
    private final ComputerRepository computers;
    private final ExamService examService;

    private volatile ServerSocket serverSocket;
    private volatile boolean running;
    private ThreadPoolExecutor pool;
    private final SessionRegistry registry;
    private final TaskScheduler scheduler;

    public TcpServerService(LabmasterProperties props, HandshakeHandler handshake, PacketDispatcher dispatcher,
                            ComputerService computerService, ComputerRepository computers, ExamService examService,
                            SessionRegistry registry, TaskScheduler scheduler) {
        this.props = props;
        this.handshake = handshake;
        this.dispatcher = dispatcher;
        this.computerService = computerService;
        this.computers = computers;
        this.examService = examService;
        this.registry = registry;
        this.scheduler = scheduler;
    }

    @Override
    public void run(ApplicationArguments args) {
        Thread t = new Thread(this::serve, "lm-tcp-accept");
        t.setDaemon(false);
        t.start();
    }

    private void serve() {
        int max = props.tcp().maxClients();
        AtomicInteger n = new AtomicInteger();
        // AbortPolicy + SynchronousQueue: hết worker → RejectedExecutionException ngay (không xếp hàng im lặng)
        pool = new ThreadPoolExecutor(max, max, 0L, TimeUnit.MILLISECONDS, new SynchronousQueue<>(),
                r -> {
                    Thread th = new Thread(r, "lm-tcp-" + n.incrementAndGet());
                    th.setDaemon(true);
                    return th;
                }, new ThreadPoolExecutor.AbortPolicy());
        try {
            // Khởi động – TRƯỚC khi bind: (1) mọi máy về OFFLINE (giữ lock_requested), (2) đặt lại hẹn giờ ca thi
            // Lỗi ở bước này (DB chưa sẵn sàng, 1 ca thi hỏng) chỉ ghi log, vẫn phải bind cổng TCP.
            try {
                int reset = computers.setAllOffline();
                log.info("Đặt {} máy về OFFLINE khi khởi động", reset);
            } catch (Exception e) {
                log.error("Không đặt được trạng thái OFFLINE khi khởi động", e);
            }
            try {
                examService.rescheduleActiveExams();
            } catch (Exception e) {
                log.error("Không đặt lại được hẹn giờ ca thi khi khởi động", e);
            }

            ServerSocket ss = new ServerSocket();
            ss.setReuseAddress(true);
            ss.bind(new InetSocketAddress("0.0.0.0", props.tcp().port()), 128);
            serverSocket = ss;
            running = true;
            log.info("TCP Server listening on port {} (max {} clients)", props.tcp().port(), max);
            while (running) {
                Socket socket;
                try {
                    socket = ss.accept();
                } catch (SocketException e) {
                    if (!running) break;
                    log.warn("accept() lỗi: {}", e.getMessage());
                    continue;
                }
                try {
                    pool.execute(() -> handleClient(socket));
                } catch (RejectedExecutionException full) {
                    rejectServerFull(socket);
                }
            }
        } catch (Exception e) {
            log.error("TCP Server dừng do lỗi", e);
        }
    }

    private void handleClient(Socket socket) {
        ClientSession session = null;
        String reason = "EOF";
        try {
            socket.setTcpNoDelay(true);
            socket.setKeepAlive(true);
            socket.setSoTimeout(HANDSHAKE_TIMEOUT_MS); // chỉ trong lúc chờ handshake
            session = new ClientSession(socket);
            // soTimeout chỉ giới hạn từng lần read(); client gửi nhỏ giọt từng byte vẫn giữ worker mãi.
            // → hạn chót TỔNG 5s cho cả handshake (docs/01 Mục 4.2): quá hạn thì đóng socket.
            ScheduledFuture<?> deadline = scheduler.schedule(() -> {
                try { socket.close(); } catch (IOException ignored) { }
            }, Instant.now().plusMillis(HANDSHAKE_TIMEOUT_MS));
            Packet first;
            try {
                first = session.read(HANDSHAKE_MAX_BYTES);
            } catch (SocketTimeoutException e) {
                log.warn("Không nhận HANDSHAKE_REQ trong 5s từ {} → đóng", session.remoteIp());
                return;
            } catch (SocketException e) {
                if (deadline.isDone()) {
                    log.warn("Handshake từ {} quá 5s → đóng", session.remoteIp());
                    return;
                }
                throw e;
            }
            if (first.opcode() != Opcode.HANDSHAKE_REQ) {
                log.warn("Gói đầu tiên từ {} là {} (không phải HANDSHAKE_REQ) → đóng", session.remoteIp(), Opcode.name(first.opcode()));
                return;
            }
            if (!deadline.cancel(false)) return; // vừa quá hạn 5s → socket đã bị đóng
            if (!handshake.handshake(session, first)) return;
            socket.setSoTimeout(0); // phát hiện mất kết nối do OfflineScanner đảm nhiệm
            session.touch();

            while (!session.isClosed()) {
                Packet p = session.read(props.tcp().maxPayloadBytes());
                session.touch(); // gói hợp lệ bất kỳ = còn sống
                if (p.opcode() == Opcode.HANDSHAKE_REQ) {
                    log.warn("HANDSHAKE_REQ lặp lại từ {} – bỏ qua", session.describe());
                    continue;
                }
                dispatcher.dispatch(session, p);
            }
            reason = "closed";
        } catch (EOFException e) {
            reason = "EOF";
        } catch (ProtocolException e) {
            reason = "protocol: " + e.getMessage();
            log.warn("Vi phạm giao thức từ {}: {} → đóng kết nối", session != null ? session.describe() : socket.getInetAddress(), e.getMessage());
        } catch (IOException e) {
            reason = e.getMessage();
        } catch (Exception e) {
            reason = e.toString();
            log.error("Lỗi luồng TCP", e);
        } finally {
            if (session != null) {
                computerService.onDisconnect(session, reason);
            } else {
                closeQuietly(socket);
            }
        }
    }

    /** Hết worker: chạy ngay trên thread accept, tối đa ~1s. Đọc bỏ HANDSHAKE_REQ để đóng bằng FIN thay vì RST. */
    private void rejectServerFull(Socket socket) {
        try {
            socket.setSoTimeout(1000); // chỉ giới hạn ĐỌC
            try {
                PacketDecoder.read(new DataInputStream(socket.getInputStream()), FULL_DISCARD_MAX_BYTES);
            } catch (IOException ignored) {
                // timeout / payload quá lớn / lỗi → vẫn trả SERVER_FULL
            }
            OutputStream out = socket.getOutputStream();
            out.write(PacketEncoder.encode(Opcode.HANDSHAKE_RESP, Json.bytes(Map.of("accepted", false, "reason", "SERVER_FULL"))));
            out.flush();
            socket.shutdownOutput();
            log.warn("Từ chối {}: SERVER_FULL ({} phiên)", socket.getInetAddress().getHostAddress(), props.tcp().maxClients());
        } catch (IOException e) {
            log.debug("Gửi SERVER_FULL lỗi: {}", e.getMessage());
        } finally {
            closeQuietly(socket);
        }
    }

    @PreDestroy
    public void shutdown() {
        running = false;
        ServerSocket ss = serverSocket;
        if (ss != null) closeQuietly(ss);
        for (ClientSession s : registry.all()) s.close();
        if (pool != null) pool.shutdownNow();
        log.info("TCP Server đã dừng");
    }

    private static void closeQuietly(AutoCloseable c) {
        try {
            c.close();
        } catch (Exception ignored) {
            // bỏ qua
        }
    }
}
