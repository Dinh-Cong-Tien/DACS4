package com.lcms.server.gui;

import java.time.LocalTime;
import java.time.format.DateTimeFormatter;
import java.util.LinkedList;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import javax.swing.SwingUtilities;
import org.springframework.stereotype.Service;

/**
 * Thu thập và phát nhật ký TCP Socket theo thời gian thực lên giao diện Desktop của Giáo viên.
 */
@Service
public class SocketLogService {
    public interface LogListener {
        void onLog(String line);
    }

    private static final DateTimeFormatter TIME_FMT = DateTimeFormatter.ofPattern("HH:mm:ss");
    private static final int MAX_LOGS = 1000;
    private final LinkedList<String> buffer = new LinkedList<>();
    private final List<LogListener> listeners = new CopyOnWriteArrayList<>();

    public synchronized void log(String tag, String message) {
        String time = LocalTime.now().format(TIME_FMT);
        String line = String.format("[%s] [%-12s] %s", time, tag, message);
        buffer.add(line);
        if (buffer.size() > MAX_LOGS) {
            buffer.removeFirst();
        }
        for (LogListener l : listeners) {
            try {
                SwingUtilities.invokeLater(() -> l.onLog(line));
            } catch (Exception ignored) {}
        }
    }

    public synchronized void addListener(LogListener listener) {
        listeners.add(listener);
        for (String line : buffer) {
            try {
                listener.onLog(line);
            } catch (Exception ignored) {}
        }
    }

    public void removeListener(LogListener listener) {
        listeners.remove(listener);
    }

    public synchronized void clear() {
        buffer.clear();
    }
}
