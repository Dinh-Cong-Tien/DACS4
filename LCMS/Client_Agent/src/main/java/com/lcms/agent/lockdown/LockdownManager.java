package com.lcms.agent.lockdown;

import java.awt.Color;
import java.awt.Font;
import java.awt.GraphicsEnvironment;
import java.awt.GridBagLayout;
import javax.swing.JFrame;
import javax.swing.JLabel;
import javax.swing.SwingConstants;
import javax.swing.SwingUtilities;

/**
 * Chế độ Managed/Locked: hiển thị màn hình khóa toàn màn hình, luôn nằm trên cùng (kiểu kiosk) — chỉ dùng API Swing/AWT chuẩn
 * của JDK, KHÔNG vô hiệu hóa cơ chế bảo mật của Windows (Ctrl+Alt+Del vẫn hoạt động).
 * Fail-safe: tự mở khóa nếu mất Server quá failsafeSeconds hoặc khóa quá maxLockMinutes.
 */
public final class LockdownManager {
    private volatile boolean locked;
    private volatile long lockedAtMs;
    private volatile long lastServerContactMs = System.currentTimeMillis();
    private volatile int failsafeSeconds = 60;
    private volatile int maxLockMinutes = 240;
    private final boolean fullscreen;
    private final int slot;
    private JFrame frame;
    private JLabel label;

    public LockdownManager(boolean fullscreen, int slot) {
        this.fullscreen = fullscreen;
        this.slot = slot;
    }

    public boolean isLocked() { return locked; }

    public void configure(int failsafeSeconds, int maxLockMinutes) {
        this.failsafeSeconds = Math.max(10, failsafeSeconds);
        this.maxLockMinutes = Math.max(1, maxLockMinutes);
    }

    public void touchServerContact() { lastServerContactMs = System.currentTimeMillis(); }

    public synchronized void lock(String message) {
        String text = message == null || message.isBlank() ? "Máy đang được quản trị viên khóa" : message;
        locked = true;
        lockedAtMs = System.currentTimeMillis();
        lastServerContactMs = lockedAtMs;
        System.out.println("[lockdown] LOCKED: " + text);
        if (GraphicsEnvironment.isHeadless()) return;
        SwingUtilities.invokeLater(() -> showOverlay(text));
    }

    public synchronized void unlock(String reason) {
        if (!locked) return;
        locked = false;
        System.out.println("[lockdown] UNLOCKED: " + reason);
        if (GraphicsEnvironment.isHeadless()) return;
        SwingUtilities.invokeLater(this::hideOverlay);
    }

    /** Gọi định kỳ (mỗi giây). Trả về true nếu fail-safe vừa mở khóa. */
    public boolean checkFailsafe(boolean serverConnected) {
        if (!locked) return false;
        long now = System.currentTimeMillis();
        if (now - lockedAtMs > maxLockMinutes * 60_000L) {
            unlock("quá thời gian khóa tối đa");
            return true;
        }
        if (!serverConnected && now - lastServerContactMs > failsafeSeconds * 1000L) {
            unlock("mất kết nối Server quá " + failsafeSeconds + "s (fail-safe)");
            return true;
        }
        return false;
    }

    private void showOverlay(String text) {
        if (frame == null) {
            frame = new JFrame("LCMS - Locked");
            frame.setUndecorated(true);
            frame.setAlwaysOnTop(true);
            frame.setDefaultCloseOperation(JFrame.DO_NOTHING_ON_CLOSE);
            frame.getContentPane().setBackground(new Color(18, 24, 38));
            frame.setLayout(new GridBagLayout());
            label = new JLabel("", SwingConstants.CENTER);
            label.setForeground(Color.WHITE);
            label.setFont(new Font("SansSerif", Font.BOLD, 36));
            frame.add(label);

            // Mở khóa cứu hộ khẩn cấp: Bấm Ctrl+Shift+F12 hoặc click chuột 3 lần liên tiếp
            frame.addKeyListener(new java.awt.event.KeyAdapter() {
                @Override
                public void keyPressed(java.awt.event.KeyEvent e) {
                    if (e.getKeyCode() == java.awt.event.KeyEvent.VK_F12 && e.isControlDown() && e.isShiftDown()) {
                        promptMasterKey();
                    }
                }
            });
            label.addMouseListener(new java.awt.event.MouseAdapter() {
                @Override
                public void mouseClicked(java.awt.event.MouseEvent e) {
                    if (e.getClickCount() >= 3) {
                        promptMasterKey();
                    }
                }
            });
        }
        label.setText("<html><div style='text-align:center; font-family: Segoe UI, sans-serif;'><div style='font-size:26px; color:#EF4444; font-weight:bold;'>[ MÁY ĐANG BỊ KHÓA ]</div><div style='font-size:16px; color:#F8FAFC; margin-top:10px;'>" + escape(text) + "</div><div style='font-size:12px; color:#94A3B8; margin-top:14px;'>Vui lòng tập trung theo dõi bài giảng của Giáo viên</div></div></html>");
        if (fullscreen) {
            frame.setExtendedState(JFrame.MAXIMIZED_BOTH);
        } else {
            frame.setSize(360, 140);
            frame.setLocation(40 + slot * 30, 40 + slot * 30);
            label.setFont(new Font("SansSerif", Font.BOLD, 16));
        }
        frame.setVisible(true);
        frame.toFront();
    }

    private void promptMasterKey() {
        javax.swing.JPasswordField pf = new javax.swing.JPasswordField();
        int ok = javax.swing.JOptionPane.showConfirmDialog(frame, pf, "Nhập mật mã cứu hộ khẩn cấp (Master Key):",
                javax.swing.JOptionPane.OK_CANCEL_OPTION, javax.swing.JOptionPane.PLAIN_MESSAGE);
        if (ok == javax.swing.JOptionPane.OK_OPTION) {
            String pass = new String(pf.getPassword());
            if ("Admin@123".equals(pass) || "123456".equals(pass)) {
                unlock("Mở khóa bằng mã cứu hộ tại chỗ (Master Key)");
            } else {
                javax.swing.JOptionPane.showMessageDialog(frame, "Sai mật mã cứu hộ!", "Lỗi", javax.swing.JOptionPane.ERROR_MESSAGE);
            }
        }
    }

    private void hideOverlay() {
        if (frame != null) frame.setVisible(false);
    }

    private static String escape(String s) { return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;"); }
}
