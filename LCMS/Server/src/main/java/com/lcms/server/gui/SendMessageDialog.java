package com.lcms.server.gui;

import com.lcms.server.command.CommandService;
import com.lcms.server.security.AuthUser;
import java.awt.BorderLayout;
import java.awt.Color;
import java.awt.Dimension;
import java.awt.FlowLayout;
import java.awt.Font;
import java.awt.GridLayout;
import java.awt.Insets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import javax.swing.BorderFactory;
import javax.swing.Box;
import javax.swing.BoxLayout;
import javax.swing.JButton;
import javax.swing.JDialog;
import javax.swing.JFrame;
import javax.swing.JLabel;
import javax.swing.JOptionPane;
import javax.swing.JPanel;
import javax.swing.JScrollPane;
import javax.swing.JTextArea;

/**
 * Hộp thoại gửi thông báo từ Giáo viên tới máy sinh viên (hoặc toàn bộ phòng máy) qua TCP Socket.
 */
public class SendMessageDialog extends JDialog {
    private final List<CommandService.Target> targets;
    private final CommandService commandService;
    private final AuthUser adminUser;

    private final JTextArea txtMessage = new JTextArea(5, 30);

    public SendMessageDialog(JFrame parent, List<CommandService.Target> targets, CommandService commandService, AuthUser adminUser) {
        super(parent, "GỬI THÔNG BÁO TỚI MÁY SINH VIÊN", true);
        this.targets = targets;
        this.commandService = commandService;
        this.adminUser = adminUser;

        initUi();
    }

    private void initUi() {
        setSize(560, 420);
        setLocationRelativeTo(getParent());
        setLayout(new BorderLayout(10, 10));

        JPanel mainPanel = new JPanel();
        mainPanel.setLayout(new BoxLayout(mainPanel, BoxLayout.Y_AXIS));
        mainPanel.setBorder(BorderFactory.createEmptyBorder(16, 18, 12, 18));

        String targetStr = targets.size() == 1
                ? "Máy nhận tin: " + targets.get(0).deviceCode()
                : "Gửi tới TOÀN BỘ " + targets.size() + " MÁY TRONG PHÒNG";

        JLabel lblTarget = new JLabel(targetStr);
        lblTarget.setFont(new Font("Segoe UI", Font.BOLD, 14));
        lblTarget.setForeground(targets.size() == 1 ? new Color(30, 64, 175) : new Color(185, 28, 28));
        mainPanel.add(lblTarget);
        mainPanel.add(Box.createVerticalStrut(12));

        JLabel lblQuick = new JLabel("Mẫu tin nhắn nhanh:");
        lblQuick.setFont(new Font("Segoe UI", Font.BOLD, 12));
        lblQuick.setForeground(new Color(51, 65, 85));
        mainPanel.add(lblQuick);
        mainPanel.add(Box.createVerticalStrut(6));

        JPanel quickPanel = new JPanel(new GridLayout(2, 2, 8, 8));
        JButton q1 = new JButton("Tập trung nhìn lên bảng");
        JButton q2 = new JButton("Hết giờ làm bài, hãy lưu bài");
        JButton q3 = new JButton("Nghiêm cấm lướt web / chơi game");
        JButton q4 = new JButton("Mở bài thực hành và bắt đầu");

        for (JButton b : new JButton[]{q1, q2, q3, q4}) {
            b.setFont(new Font("Segoe UI", Font.PLAIN, 12));
            b.setFocusPainted(false);
            b.setBackground(new Color(241, 245, 249));
            b.setForeground(new Color(30, 41, 59));
            b.setMargin(new Insets(6, 8, 6, 8));
        }

        q1.addActionListener(e -> txtMessage.setText("Tập trung nhìn lên bảng!"));
        q2.addActionListener(e -> txtMessage.setText("Đã hết giờ làm bài, các em lưu bài lại và ngừng gõ phím!"));
        q3.addActionListener(e -> txtMessage.setText("Nghiêm cấm lướt web, chơi game trong giờ thực hành!"));
        q4.addActionListener(e -> txtMessage.setText("Các em mở đề bài thực hành và bắt đầu làm bài."));

        quickPanel.add(q1);
        quickPanel.add(q2);
        quickPanel.add(q3);
        quickPanel.add(q4);
        mainPanel.add(quickPanel);
        mainPanel.add(Box.createVerticalStrut(14));

        JLabel lblMsg = new JLabel("Nội dung thông báo:");
        lblMsg.setFont(new Font("Segoe UI", Font.BOLD, 12));
        lblMsg.setForeground(new Color(51, 65, 85));
        mainPanel.add(lblMsg);
        mainPanel.add(Box.createVerticalStrut(6));

        txtMessage.setFont(new Font("Segoe UI", Font.PLAIN, 13));
        txtMessage.setLineWrap(true);
        txtMessage.setWrapStyleWord(true);
        txtMessage.setText("Tập trung nhìn lên bảng!");
        txtMessage.setMargin(new Insets(8, 8, 8, 8));
        JScrollPane scroll = new JScrollPane(txtMessage);
        mainPanel.add(scroll);

        // Buttons
        JPanel btnPanel = new JPanel(new FlowLayout(FlowLayout.RIGHT, 10, 10));
        btnPanel.setBackground(new Color(248, 250, 252));
        btnPanel.setBorder(BorderFactory.createMatteBorder(1, 0, 0, 0, new Color(226, 232, 240)));

        ModernButton btnCancel = new ModernButton("Hủy bỏ", new Color(100, 116, 139), Color.WHITE, e -> dispose());
        ModernButton btnSend = new ModernButton("Gửi thông báo ngay", new Color(37, 99, 235), Color.WHITE, e -> sendMessage());
        btnSend.setPreferredSize(new Dimension(160, 32));
        btnCancel.setPreferredSize(new Dimension(90, 32));

        btnPanel.add(btnCancel);
        btnPanel.add(btnSend);

        add(mainPanel, BorderLayout.CENTER);
        add(btnPanel, BorderLayout.SOUTH);
    }

    private void sendMessage() {
        String msg = txtMessage.getText().trim();
        if (msg.isEmpty()) {
            JOptionPane.showMessageDialog(this, "Vui lòng nhập nội dung thông báo!", "Cảnh báo", JOptionPane.WARNING_MESSAGE);
            return;
        }

        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("message", msg);
        payload.put("text", msg);

        try {
            if (targets.size() == 1) {
                commandService.dispatchOne(adminUser, "MESSAGE", targets.get(0), payload, "127.0.0.1");
            } else {
                commandService.dispatch(adminUser, "BROADCAST_MESSAGE", "ALL", targets, "MESSAGE", payload, "127.0.0.1");
            }
            JOptionPane.showMessageDialog(this, "Đã gửi thông báo thành công qua TCP Socket!", "Thành công", JOptionPane.INFORMATION_MESSAGE);
            dispose();
        } catch (Exception ex) {
            JOptionPane.showMessageDialog(this, "Lỗi gửi thông báo: " + ex.getMessage(), "Lỗi", JOptionPane.ERROR_MESSAGE);
        }
    }
}
