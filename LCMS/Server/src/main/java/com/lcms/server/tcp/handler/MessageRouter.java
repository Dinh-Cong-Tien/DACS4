package com.lcms.server.tcp.handler;

import com.lcms.server.agent.AgentService;
import com.lcms.server.command.CommandService;
import com.lcms.server.monitoring.MonitoringService;
import com.lcms.server.process.ProcessService;
import com.lcms.server.screen.ScreenService;
import com.lcms.server.tcp.connection.ClientConnection;
import com.lcms.server.tcp.protocol.Envelope;
import com.lcms.server.tcp.protocol.MessageType;
import com.lcms.server.tcp.protocol.ProtocolCodec;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

/** Chuyển message từ Agent tới đúng module nghiệp vụ. tcp/ chỉ vận chuyển; không chứa logic command/screen. */
@Component
public class MessageRouter {
    private static final Logger log = LoggerFactory.getLogger(MessageRouter.class);
    private final ProtocolCodec codec;
    private final AgentService agents;
    private final MonitoringService monitoring;
    private final ProcessService processes;
    private final ScreenService screens;
    private final CommandService commands;
    private final com.lcms.server.gui.SocketLogService socketLogs;

    public MessageRouter(ProtocolCodec codec, AgentService agents, MonitoringService monitoring, ProcessService processes,
                         ScreenService screens, CommandService commands, com.lcms.server.gui.SocketLogService socketLogs) {
        this.codec = codec;
        this.agents = agents;
        this.monitoring = monitoring;
        this.processes = processes;
        this.screens = screens;
        this.commands = commands;
        this.socketLogs = socketLogs;
    }

    /** @return false nếu cần đóng kết nối. */
    public boolean route(ClientConnection conn, Envelope e) {
        if (!codec.isTimestampAcceptable(e)) {
            conn.send(Envelope.of(MessageType.ERROR, conn.deviceCode(), null, Map.of("code", "TIMESTAMP_SKEW", "message", "Timestamp lệch quá 5 phút hoặc không hợp lệ")));
            return true;
        }
        try {
            switch (e.type()) {
                case MessageType.HEARTBEAT -> {
                    agents.onHeartbeat(conn, e);
                    conn.send(Envelope.of(MessageType.ACK, conn.deviceCode(), null, Map.of()), true);
                    socketLogs.log("HEARTBEAT", "Ping từ " + conn.deviceCode() + (e.bool("locked", false) ? " [ĐANG KHÓA]" : " [BÌNH THƯỜNG]"));
                }
                case MessageType.SYSTEM_INFO -> {
                    agents.onSystemInfo(conn, e);
                    socketLogs.log("SYSINFO", "Cập nhật phần cứng từ " + conn.deviceCode());
                }
                case MessageType.METRIC -> {
                    monitoring.onMetric(conn.deviceId(), conn.deviceCode(), e.payload());
                    socketLogs.log("METRIC", conn.deviceCode() + " -> CPU: " + e.payload().get("cpuUsage") + "%, RAM: " + e.payload().get("memoryUsage") + "%");
                }
                case MessageType.PROCESS_LIST -> processes.onProcessList(conn.deviceId(), e.payload());
                case MessageType.SCREEN_FRAME -> screens.onFrame(conn.deviceId(), e.payload());
                case MessageType.ACK -> commands.onAck(conn.deviceId(), e);
                case MessageType.ERROR -> agents.onAgentError(conn, e.str("code", "ERROR") + ": " + e.str("message", ""));
                case MessageType.DISCONNECT -> {
                    return false;
                }
                default -> conn.send(Envelope.of(MessageType.ERROR, conn.deviceCode(), null,
                        Map.of("code", "UNKNOWN_TYPE", "message", "Message type không được hỗ trợ: " + e.type())));
            }
        } catch (Exception ex) {
            log.warn("Lỗi xử lý {} từ {}: {}", e.type(), conn.deviceCode(), ex.getMessage());
        }
        return true;
    }
}
