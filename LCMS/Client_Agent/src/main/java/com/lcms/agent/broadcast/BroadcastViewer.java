package com.lcms.agent.broadcast;

import java.awt.BorderLayout;
import java.awt.Color;
import java.awt.GraphicsEnvironment;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.util.Base64;
import javax.imageio.ImageIO;
import javax.swing.ImageIcon;
import javax.swing.JFrame;
import javax.swing.JLabel;
import javax.swing.SwingConstants;
import javax.swing.SwingUtilities;

/** Nhận BROADCAST_FRAME (JPEG base64) từ Server và hiển thị toàn màn hình. */
public final class BroadcastViewer {
    private volatile boolean active;
    private JFrame frame;
    private JLabel view;
    private volatile long frames;
    private final boolean fullscreen;
    private final int slot;

    public BroadcastViewer(boolean fullscreen, int slot) {
        this.fullscreen = fullscreen;
        this.slot = slot;
    }

    public boolean isActive() { return active; }

    public long frameCount() { return frames; }

    public synchronized void start(String title) {
        active = true;
        frames = 0;
        System.out.println("[broadcast] START " + (title == null ? "" : title));
        if (GraphicsEnvironment.isHeadless()) return;
        SwingUtilities.invokeLater(() -> {
            if (frame == null) {
                frame = new JFrame("LCMS - Broadcast");
                frame.setUndecorated(true);
                frame.setAlwaysOnTop(true);
                frame.setDefaultCloseOperation(JFrame.DO_NOTHING_ON_CLOSE);
                frame.getContentPane().setBackground(Color.BLACK);
                frame.setLayout(new BorderLayout());
                view = new JLabel("Đang chờ hình ảnh từ quản trị viên...", SwingConstants.CENTER);
                view.setForeground(Color.LIGHT_GRAY);
                frame.add(view, BorderLayout.CENTER);
            }
            if (fullscreen) {
                frame.setExtendedState(JFrame.MAXIMIZED_BOTH);
            } else {
                frame.setSize(480, 270);
                frame.setLocation(60 + slot * 30, 220 + slot * 30);
            }
            frame.setVisible(true);
        });
    }

    public void frame(String base64Jpeg) {
        if (!active) return;
        frames++;
        if (GraphicsEnvironment.isHeadless() || base64Jpeg == null) return;
        try {
            BufferedImage img = ImageIO.read(new ByteArrayInputStream(Base64.getDecoder().decode(base64Jpeg)));
            if (img == null) return;
            SwingUtilities.invokeLater(() -> {
                if (frame == null || view == null) return;
                int w = Math.max(1, view.getWidth());
                int h = Math.max(1, view.getHeight());
                double scale = Math.min(w / (double) img.getWidth(), h / (double) img.getHeight());
                int nw = Math.max(1, (int) (img.getWidth() * scale));
                int nh = Math.max(1, (int) (img.getHeight() * scale));
                view.setText(null);
                view.setIcon(new ImageIcon(img.getScaledInstance(nw, nh, java.awt.Image.SCALE_FAST)));
            });
        } catch (Exception ignored) { }
    }

    public synchronized void stop() {
        if (!active) return;
        active = false;
        System.out.println("[broadcast] STOP (" + frames + " frame)");
        if (GraphicsEnvironment.isHeadless()) return;
        SwingUtilities.invokeLater(() -> {
            if (frame != null) frame.setVisible(false);
            if (view != null) { view.setIcon(null); view.setText("Đang chờ hình ảnh từ quản trị viên..."); }
        });
    }
}
