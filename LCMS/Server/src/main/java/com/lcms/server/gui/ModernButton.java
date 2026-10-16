package com.lcms.server.gui;

import java.awt.Color;
import java.awt.Cursor;
import java.awt.Font;
import java.awt.Graphics;
import java.awt.Graphics2D;
import java.awt.Insets;
import java.awt.RenderingHints;
import java.awt.event.MouseAdapter;
import java.awt.event.MouseEvent;
import javax.swing.JButton;

/**
 * Nút bấm phong cách hiện đại (Modern Flat Button) với màu sắc rõ nét, độ tương phản cao,
 * bo góc mềm mại, hiệu ứng hover/pressed mượt mà và không bị Windows Look & Feel ghi đè màu.
 */
public class ModernButton extends JButton {
    private final Color normalBg;
    private final Color hoverBg;
    private final Color pressedBg;
    private final Color borderColor;
    private boolean isHover = false;
    private boolean isPressed = false;
    private int cornerRadius = 6;

    public ModernButton(String text, Color bg, Color fg) {
        super(text);
        this.normalBg = bg;
        this.hoverBg = adjustBrightness(bg, 1.15f);
        this.pressedBg = adjustBrightness(bg, 0.82f);
        this.borderColor = adjustBrightness(bg, 0.75f);

        setForeground(fg);
        setFont(new Font("Segoe UI", Font.BOLD, 12));
        setOpaque(false);
        setContentAreaFilled(false);
        setFocusPainted(false);
        setBorderPainted(false);
        setCursor(new Cursor(Cursor.HAND_CURSOR));
        setMargin(new Insets(6, 12, 6, 12));

        addMouseListener(new MouseAdapter() {
            @Override
            public void mouseEntered(MouseEvent e) {
                if (isEnabled()) {
                    isHover = true;
                    repaint();
                }
            }

            @Override
            public void mouseExited(MouseEvent e) {
                isHover = false;
                repaint();
            }

            @Override
            public void mousePressed(MouseEvent e) {
                if (isEnabled()) {
                    isPressed = true;
                    repaint();
                }
            }

            @Override
            public void mouseReleased(MouseEvent e) {
                isPressed = false;
                repaint();
            }
        });
    }

    public ModernButton(String text, Color bg, Color fg, java.awt.event.ActionListener listener) {
        this(text, bg, fg);
        addActionListener(listener);
    }

    @Override
    protected void paintComponent(Graphics g) {
        Graphics2D g2 = (Graphics2D) g.create();
        g2.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
        g2.setRenderingHint(RenderingHints.KEY_TEXT_ANTIALIASING, RenderingHints.VALUE_TEXT_ANTIALIAS_ON);

        Color bg = normalBg;
        if (!isEnabled()) {
            bg = new Color(148, 163, 184);
        } else if (isPressed) {
            bg = pressedBg;
        } else if (isHover) {
            bg = hoverBg;
        }

        int w = getWidth();
        int h = getHeight();

        // Nền nút bấm bo góc
        g2.setColor(bg);
        g2.fillRoundRect(0, 0, w, h, cornerRadius, cornerRadius);

        // Viền nút bấm tạo chiều sâu
        if (isEnabled()) {
            g2.setColor(borderColor);
            g2.drawRoundRect(0, 0, w - 1, h - 1, cornerRadius, cornerRadius);
        }

        g2.dispose();
        super.paintComponent(g);
    }

    private static Color adjustBrightness(Color c, float factor) {
        int r = Math.min(255, Math.max(0, Math.round(c.getRed() * factor)));
        int g = Math.min(255, Math.max(0, Math.round(c.getGreen() * factor)));
        int b = Math.min(255, Math.max(0, Math.round(c.getBlue() * factor)));
        return new Color(r, g, b, c.getAlpha());
    }
}
