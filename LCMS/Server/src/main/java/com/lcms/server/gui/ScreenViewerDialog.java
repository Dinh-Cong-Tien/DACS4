package com.lcms.server.gui;

import com.lcms.server.command.CommandService;
import com.lcms.server.screen.ScreenService;
import com.lcms.server.security.AuthUser;
import java.awt.BorderLayout;
import java.awt.Color;
import java.awt.Dimension;
import java.awt.FlowLayout;
import java.awt.Font;
import java.awt.Graphics;
import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.event.WindowAdapter;
import java.awt.event.WindowEvent;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.text.SimpleDateFormat;
import java.util.Base64;
import java.util.Date;
import java.util.Map;
import javax.imageio.ImageIO;
import javax.swing.JFileChooser;
import javax.swing.JFrame;
import javax.swing.JLabel;
import javax.swing.JOptionPane;
import javax.swing.JPanel;
import javax.swing.SwingUtilities;

/**
 * Cửa sổ xem màn hình trực tiếp của máy trạm sinh viên theo thời gian thực (nhận luồng ảnh JPEG qua TCP Socket).
 */
public class ScreenViewerDialog extends JFrame implements ScreenService.DesktopFrameListener {
    private final long deviceId;
    private final String deviceCode;
    private final String ipAddress;
    private final ScreenService screenService;
    private final CommandService commandService;
    private final AuthUser adminUser;

    private final ScreenCanvas canvas = new ScreenCanvas();
    private final JLabel lblStatus = new JLabel("Đang kết nối nhận luồng màn hình qua TCP...");
    private final JLabel lblFps = new JLabel("FPS: 0");

    private volatile BufferedImage currentFrame;
    private volatile long frameCount = 0;
    private volatile long lastFpsCheckTime = System.currentTimeMillis();
    private volatile int currentFps = 0;

    public ScreenViewerDialog(long deviceId, String deviceCode, String ipAddress,
                              ScreenService screenService, CommandService commandService, AuthUser adminUser) {
        super("GIÁM SÁT MÀN HÌNH TRỰC TIẾP: " + deviceCode + " (" + ipAddress + ")");
        this.deviceId = deviceId;
        this.deviceCode = deviceCode;
        this.ipAddress = ipAddress;
        this.screenService = screenService;
        this.commandService = commandService;
        this.adminUser = adminUser;

        initUi();
        startStreaming();
    }

    private void initUi() {
        setDefaultCloseOperation(JFrame.DISPOSE_ON_CLOSE);
        setSize(1040, 720);
        setMinimumSize(new Dimension(640, 480));
        setLocationRelativeTo(null);
        setLayout(new BorderLayout());

        // Header toolbar
        JPanel topPanel = new JPanel(new BorderLayout(15, 0));
        topPanel.setBackground(new Color(15, 23, 42));

        JPanel infoPanel = new JPanel(new FlowLayout(FlowLayout.LEFT, 15, 8));
        infoPanel.setOpaque(false);
        lblStatus.setForeground(Color.WHITE);
        lblStatus.setFont(new Font("Segoe UI", Font.BOLD, 13));
        lblFps.setForeground(new Color(110, 231, 183));
        lblFps.setFont(new Font("Segoe UI", Font.BOLD, 13));
        infoPanel.add(lblStatus);
        infoPanel.add(lblFps);

        JPanel btnPanel = new JPanel(new FlowLayout(FlowLayout.RIGHT, 8, 6));
        btnPanel.setOpaque(false);

        ModernButton btnCapture = new ModernButton("Chụp ảnh lưu file", new Color(37, 99, 235), Color.WHITE, e -> saveScreenshot());
        ModernButton btnLock = new ModernButton("Khóa máy", new Color(220, 38, 38), Color.WHITE, e -> lockDevice());
        ModernButton btnUnlock = new ModernButton("Mở khóa", new Color(16, 185, 129), Color.WHITE, e -> unlockDevice());

        btnPanel.add(btnCapture);
        btnPanel.add(btnLock);
        btnPanel.add(btnUnlock);

        topPanel.add(infoPanel, BorderLayout.WEST);
        topPanel.add(btnPanel, BorderLayout.EAST);

        add(topPanel, BorderLayout.NORTH);
        add(canvas, BorderLayout.CENTER);

        addWindowListener(new WindowAdapter() {
            @Override
            public void windowClosing(WindowEvent e) {
                stopStreaming();
            }
        });
    }

    private void startStreaming() {
        screenService.addDesktopListener(deviceId, this);
    }

    private void stopStreaming() {
        screenService.removeDesktopListener(deviceId, this);
    }

    @Override
    public void onFrame(long devId, int width, int height, String base64Jpeg) {
        if (devId != this.deviceId || base64Jpeg == null || base64Jpeg.isEmpty()) return;
        try {
            byte[] bytes = Base64.getDecoder().decode(base64Jpeg);
            BufferedImage img = ImageIO.read(new ByteArrayInputStream(bytes));
            if (img != null) {
                this.currentFrame = img;
                frameCount++;
                long now = System.currentTimeMillis();
                if (now - lastFpsCheckTime >= 1000) {
                    currentFps = (int) (frameCount * 1000 / (now - lastFpsCheckTime));
                    frameCount = 0;
                    lastFpsCheckTime = now;
                }
                SwingUtilities.invokeLater(() -> {
                    lblStatus.setText("Đang xem " + deviceCode + " | Độ phân giải: " + img.getWidth() + "x" + img.getHeight());
                    lblFps.setText("FPS: " + currentFps);
                    canvas.repaint();
                });
            }
        } catch (Exception ignored) {}
    }

    private void saveScreenshot() {
        BufferedImage img = currentFrame;
        if (img == null) {
            JOptionPane.showMessageDialog(this, "Chưa có hình ảnh màn hình để lưu!", "Thông báo", JOptionPane.WARNING_MESSAGE);
            return;
        }
        JFileChooser chooser = new JFileChooser();
        String timeStr = new SimpleDateFormat("yyyyMMdd_HHmmss").format(new Date());
        chooser.setSelectedFile(new File("screenshot_" + deviceCode + "_" + timeStr + ".png"));
        int res = chooser.showSaveDialog(this);
        if (res == JFileChooser.APPROVE_OPTION) {
            try {
                File f = chooser.getSelectedFile();
                if (!f.getName().toLowerCase().endsWith(".png")) {
                    f = new File(f.getAbsolutePath() + ".png");
                }
                ImageIO.write(img, "PNG", f);
                JOptionPane.showMessageDialog(this, "Đã lưu ảnh màn hình thành công tại:\n" + f.getAbsolutePath(), "Thành công", JOptionPane.INFORMATION_MESSAGE);
            } catch (Exception ex) {
                JOptionPane.showMessageDialog(this, "Lỗi khi lưu ảnh: " + ex.getMessage(), "Lỗi", JOptionPane.ERROR_MESSAGE);
            }
        }
    }

    private void lockDevice() {
        try {
            commandService.dispatchOne(adminUser, "LOCK", new CommandService.Target(deviceId, deviceCode, true), Map.of("message", "Máy đang được Giáo viên khóa"), "127.0.0.1");
            JOptionPane.showMessageDialog(this, "Đã gửi lệnh KHÓA màn hình tới " + deviceCode, "Thành công", JOptionPane.INFORMATION_MESSAGE);
        } catch (Exception ex) {
            JOptionPane.showMessageDialog(this, "Lỗi: " + ex.getMessage(), "Lỗi", JOptionPane.ERROR_MESSAGE);
        }
    }

    private void unlockDevice() {
        try {
            commandService.dispatchOne(adminUser, "UNLOCK", new CommandService.Target(deviceId, deviceCode, true), Map.of("reason", "Giáo viên mở khóa"), "127.0.0.1");
            JOptionPane.showMessageDialog(this, "Đã gửi lệnh MỞ KHÓA màn hình tới " + deviceCode, "Thành công", JOptionPane.INFORMATION_MESSAGE);
        } catch (Exception ex) {
            JOptionPane.showMessageDialog(this, "Lỗi: " + ex.getMessage(), "Lỗi", JOptionPane.ERROR_MESSAGE);
        }
    }

    private class ScreenCanvas extends JPanel {
        ScreenCanvas() {
            setBackground(new Color(15, 23, 42));
        }

        @Override
        protected void paintComponent(Graphics g) {
            super.paintComponent(g);
            BufferedImage img = currentFrame;
            if (img == null) {
                g.setColor(new Color(148, 163, 184));
                g.setFont(new Font("Segoe UI", Font.PLAIN, 15));
                String msg = "Đang chờ luồng tín hiệu màn hình từ máy " + deviceCode + " qua TCP Socket...";
                int strW = g.getFontMetrics().stringWidth(msg);
                g.drawString(msg, (getWidth() - strW) / 2, getHeight() / 2);
                return;
            }

            Graphics2D g2 = (Graphics2D) g;
            g2.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BILINEAR);

            int pW = getWidth();
            int pH = getHeight();
            int iW = img.getWidth();
            int iH = img.getHeight();

            double scale = Math.min((double) pW / iW, (double) pH / iH);
            int dW = (int) (iW * scale);
            int dH = (int) (iH * scale);
            int x = (pW - dW) / 2;
            int y = (pH - dH) / 2;

            g2.drawImage(img, x, y, dW, dH, null);
        }
    }
}
