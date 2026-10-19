package com.lcms.agent.control;

import java.awt.GraphicsEnvironment;
import java.awt.Robot;
import java.awt.Toolkit;
import java.awt.event.InputEvent;
import java.awt.event.KeyEvent;

/** Điều khiển chuột/phím bằng API input của JDK (Robot). Chỉ hoạt động trong một Control Session đã được Server cấp phép. */
public final class RemoteController {
    private Robot robot;
    private volatile boolean active;

    public boolean isActive() { return active; }

    public synchronized void start() {
        if (GraphicsEnvironment.isHeadless()) throw new IllegalStateException("Môi trường không có màn hình (headless)");
        try {
            if (robot == null) robot = new Robot();
        } catch (Exception e) {
            throw new IllegalStateException("Không khởi tạo được Robot: " + e.getMessage());
        }
        active = true;
    }

    public synchronized void stop() {
        if (robot != null && active) releaseAll();
        active = false;
    }

    public void mouse(String action, double nx, double ny, int button, int delta) {
        if (!active || robot == null) return;
        var size = Toolkit.getDefaultToolkit().getScreenSize();
        int x = (int) Math.round(Math.max(0, Math.min(1, nx)) * (size.width - 1));
        int y = (int) Math.round(Math.max(0, Math.min(1, ny)) * (size.height - 1));
        int mask = switch (button) {
            case 1 -> InputEvent.BUTTON2_DOWN_MASK;
            case 2 -> InputEvent.BUTTON3_DOWN_MASK;
            default -> InputEvent.BUTTON1_DOWN_MASK;
        };
        switch (action) {
            case "move" -> robot.mouseMove(x, y);
            case "down" -> { robot.mouseMove(x, y); robot.mousePress(mask); }
            case "up" -> { robot.mouseMove(x, y); robot.mouseRelease(mask); }
            case "click" -> { robot.mouseMove(x, y); robot.mousePress(mask); robot.mouseRelease(mask); }
            case "dblclick" -> {
                robot.mouseMove(x, y);
                for (int i = 0; i < 2; i++) { robot.mousePress(mask); robot.mouseRelease(mask); }
            }
            case "wheel" -> robot.mouseWheel(delta > 0 ? 1 : -1);
            default -> { }
        }
    }

    public void key(String action, int browserKeyCode) {
        if (!active || robot == null) return;
        int vk = toJavaKey(browserKeyCode);
        if (vk <= 0) return;
        try {
            if ("down".equals(action)) robot.keyPress(vk);
            else if ("up".equals(action)) robot.keyRelease(vk);
        } catch (IllegalArgumentException ignored) { /* phím không hỗ trợ */ }
    }

    /** keyCode của trình duyệt (gần giống mã Windows VK) -> KeyEvent.VK_* của Java. */
    static int toJavaKey(int c) {
        return switch (c) {
            case 46 -> KeyEvent.VK_DELETE;
            case 45 -> KeyEvent.VK_INSERT;
            case 186 -> KeyEvent.VK_SEMICOLON;
            case 187 -> KeyEvent.VK_EQUALS;
            case 188 -> KeyEvent.VK_COMMA;
            case 189 -> KeyEvent.VK_MINUS;
            case 190 -> KeyEvent.VK_PERIOD;
            case 191 -> KeyEvent.VK_SLASH;
            case 192 -> KeyEvent.VK_BACK_QUOTE;
            case 219 -> KeyEvent.VK_OPEN_BRACKET;
            case 220 -> KeyEvent.VK_BACK_SLASH;
            case 221 -> KeyEvent.VK_CLOSE_BRACKET;
            case 222 -> KeyEvent.VK_QUOTE;
            case 91, 92 -> KeyEvent.VK_WINDOWS;
            default -> c;
        };
    }

    private void releaseAll() {
        for (int b : new int[]{InputEvent.BUTTON1_DOWN_MASK, InputEvent.BUTTON2_DOWN_MASK, InputEvent.BUTTON3_DOWN_MASK}) {
            try { robot.mouseRelease(b); } catch (Exception ignored) { }
        }
        for (int k : new int[]{KeyEvent.VK_SHIFT, KeyEvent.VK_CONTROL, KeyEvent.VK_ALT}) {
            try { robot.keyRelease(k); } catch (Exception ignored) { }
        }
    }
}
