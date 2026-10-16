package com.lcms.agent.service;

import com.lcms.agent.broadcast.BroadcastViewer;
import com.lcms.agent.control.RemoteController;
import com.lcms.agent.lockdown.LockdownManager;
import com.lcms.agent.network.connection.Message;
import com.lcms.agent.network.connection.ServerConnection;
import com.lcms.agent.screen.ScreenStreamer;
import java.io.IOException;
import java.util.LinkedHashMap;
import java.util.Map;

/** Nhận message từ Server và thực thi. Mọi command có commandId đều được ACK (RECEIVED -> SUCCESS/FAILED). */
public final class CommandDispatcher {
    private final ScreenStreamer screen;
    private final RemoteController control;
    private final LockdownManager lockdown;
    private final BroadcastViewer broadcast;

    public CommandDispatcher(ScreenStreamer screen, RemoteController control, LockdownManager lockdown, BroadcastViewer broadcast) {
        this.screen = screen;
        this.control = control;
        this.lockdown = lockdown;
        this.broadcast = broadcast;
    }

    /** Dừng mọi hoạt động gắn với một kết nối (khi mất kết nối). Lockdown KHÔNG bị dừng ở đây — do fail-safe quyết định. */
    public void onDisconnected() {
        screen.stop();
        control.stop();
        broadcast.stop();
    }

    public void dispatch(ServerConnection conn, Message m) throws IOException {
        switch (m.type) {
            // Tần suất cao: không ACK
            case "MOUSE_EVENT" -> control.mouse(m.str("action", ""), m.num("x", 0), m.num("y", 0), (int) m.num("button", 0), (int) m.num("delta", 0));
            case "KEYBOARD_EVENT" -> control.key(m.str("action", ""), (int) m.num("keyCode", 0));
            case "BROADCAST_FRAME" -> broadcast.frame(m.str("data", null));
            case "ACK", "HELLO", "AUTH_RESPONSE" -> { /* phản hồi của Server: bỏ qua */ }
            case "DISCONNECT" -> conn.close();
            case "ERROR" -> System.err.println("[server] ERROR " + m.str("code", "") + ": " + m.str("message", ""));
            default -> handleCommand(conn, m);
        }
    }

    private void handleCommand(ServerConnection conn, Message m) throws IOException {
        String id = m.commandId;
        if (id != null) ack(conn, id, "RECEIVED", null, null);
        try {
            String msg = execute(m);
            if (id != null) ack(conn, id, "SUCCESS", msg, null);
        } catch (UnsupportedOperationException e) {
            if (id != null) ack(conn, id, "FAILED", "Lệnh không được hỗ trợ: " + m.type, "UNSUPPORTED");
        } catch (IllegalStateException e) {
            if (id != null) ack(conn, id, "FAILED", e.getMessage(), "UNAVAILABLE");
        } catch (Exception e) {
            if (id != null) ack(conn, id, "FAILED", e.getMessage(), "EXEC_ERROR");
        }
    }

    private String execute(Message m) {
        switch (m.type) {
            case "LOCK" -> {
                lockdown.lock(m.str("message", null));
                return "Đã khóa máy";
            }
            case "UNLOCK" -> {
                lockdown.unlock("Admin yêu cầu");
                return "Đã mở khóa máy";
            }
            case "VIEW_SCREEN" -> {
                if (!screen.isAvailable()) throw new IllegalStateException("Máy không có màn hình để chụp");
                String mode = m.str("mode", "FOCUS");
                screen.start(conn(m), mode, (int) m.num("fps", 5), (int) m.num("width", 1280), (float) m.num("quality", 0.6));
                return "Bắt đầu gửi màn hình (" + mode + ")";
            }
            case "STOP_VIEW" -> {
                screen.stop();
                return "Đã dừng gửi màn hình";
            }
            case "CONTROL_REQUEST" -> {
                if ("START".equalsIgnoreCase(m.str("action", "START"))) {
                    control.start();
                    return "Bắt đầu phiên điều khiển";
                }
                control.stop();
                return "Kết thúc phiên điều khiển";
            }
            case "BROADCAST_START" -> {
                broadcast.start(m.str("title", "Broadcast"));
                return "Đang nhận broadcast";
            }
            case "BROADCAST_STOP" -> {
                broadcast.stop();
                return "Đã dừng broadcast";
            }
            case "MESSAGE" -> {
                String text = m.str("text", m.str("message", "Thông báo từ Giáo viên / Quản trị viên"));
                if (!java.awt.GraphicsEnvironment.isHeadless()) {
                    javax.swing.SwingUtilities.invokeLater(() -> {
                        javax.swing.JOptionPane.showMessageDialog(
                                null,
                                text,
                                "LCMS - Thông báo từ Giáo viên",
                                javax.swing.JOptionPane.INFORMATION_MESSAGE
                        );
                    });
                }
                return "Đã nhận thông báo: " + text;
            }
            case "SHUTDOWN" -> {
                String os = System.getProperty("os.name").toLowerCase();
                try {
                    if (os.contains("win")) {
                        Runtime.getRuntime().exec(new String[]{"shutdown", "/s", "/t", "30", "/c", "Lệnh tắt máy từ Giáo viên (LCMS)"});
                    } else {
                        Runtime.getRuntime().exec(new String[]{"shutdown", "-h", "+1"});
                    }
                } catch (Exception e) {
                    return "Đã nhận lệnh tắt máy (thử nghiệm): " + e.getMessage();
                }
                return "Máy sẽ tắt sau 30 giây";
            }
            case "REBOOT" -> {
                String os = System.getProperty("os.name").toLowerCase();
                try {
                    if (os.contains("win")) {
                        Runtime.getRuntime().exec(new String[]{"shutdown", "/r", "/t", "30", "/c", "Lệnh khởi động lại từ Giáo viên (LCMS)"});
                    } else {
                        Runtime.getRuntime().exec(new String[]{"shutdown", "-r", "+1"});
                    }
                } catch (Exception e) {
                    return "Đã nhận lệnh khởi động lại (thử nghiệm): " + e.getMessage();
                }
                return "Máy sẽ khởi động lại sau 30 giây";
            }
            default -> throw new UnsupportedOperationException(m.type);
        }
    }

    // Kết nối hiện tại được gắn vào dispatcher trước mỗi lần dispatch (một Agent = một connection)
    private volatile ServerConnection current;

    void bind(ServerConnection c) { this.current = c; }

    private ServerConnection conn(Message m) { return current; }

    private static void ack(ServerConnection conn, String commandId, String status, String message, String errorCode) throws IOException {
        Map<String, Object> p = new LinkedHashMap<>();
        p.put("status", status);
        p.put("message", message);
        p.put("errorCode", errorCode);
        conn.send("ACK", commandId, p);
    }
}
