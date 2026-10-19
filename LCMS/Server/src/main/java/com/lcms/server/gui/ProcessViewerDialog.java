package com.lcms.server.gui;

import com.lcms.server.process.ProcessService;
import java.awt.BorderLayout;
import java.awt.Color;
import java.awt.Component;
import java.awt.Dimension;
import java.awt.FlowLayout;
import java.awt.Font;
import java.awt.Insets;
import java.util.List;
import java.util.Map;
import javax.swing.BorderFactory;
import javax.swing.JDialog;
import javax.swing.JFrame;
import javax.swing.JLabel;
import javax.swing.JPanel;
import javax.swing.JScrollPane;
import javax.swing.JTable;
import javax.swing.JTextField;
import javax.swing.event.DocumentEvent;
import javax.swing.event.DocumentListener;
import javax.swing.table.DefaultTableCellRenderer;
import javax.swing.table.DefaultTableModel;

/**
 * Hộp thoại giám sát danh sách tiến trình / ứng dụng đang chạy trên máy sinh viên.
 */
public class ProcessViewerDialog extends JDialog {
    private final long deviceId;
    private final String deviceCode;
    private final ProcessService processService;

    private final DefaultTableModel tableModel = new DefaultTableModel(
            new String[]{"STT", "PID", "Tên tiến trình", "CPU (%)", "RAM (MB)", "Thời gian bắt đầu"}, 0
    ) {
        @Override
        public boolean isCellEditable(int row, int column) {
            return false;
        }
    };
    private final JTable table = new JTable(tableModel);
    private final JTextField txtFilter = new JTextField(20);
    private final JLabel lblCount = new JLabel("Tổng số tiến trình: 0");

    public ProcessViewerDialog(JFrame parent, long deviceId, String deviceCode, ProcessService processService) {
        super(parent, "DANH SÁCH TIẾN TRÌNH: " + deviceCode, true);
        this.deviceId = deviceId;
        this.deviceCode = deviceCode;
        this.processService = processService;

        initUi();
        loadProcesses();
    }

    private void initUi() {
        setSize(820, 540);
        setMinimumSize(new Dimension(640, 420));
        setLocationRelativeTo(getParent());
        setLayout(new BorderLayout(8, 8));

        // Top bar
        JPanel topPanel = new JPanel(new BorderLayout(10, 5));
        topPanel.setBackground(new Color(248, 250, 252));
        topPanel.setBorder(BorderFactory.createCompoundBorder(
                BorderFactory.createMatteBorder(0, 0, 1, 0, new Color(226, 232, 240)),
                BorderFactory.createEmptyBorder(10, 14, 10, 14)
        ));

        JPanel filterPanel = new JPanel(new FlowLayout(FlowLayout.LEFT, 8, 0));
        filterPanel.setOpaque(false);
        JLabel lblSearch = new JLabel("Tìm kiếm tiến trình:");
        lblSearch.setFont(new Font("Segoe UI", Font.BOLD, 12));
        filterPanel.add(lblSearch);

        txtFilter.setFont(new Font("Segoe UI", Font.PLAIN, 12));
        txtFilter.setPreferredSize(new Dimension(200, 30));
        txtFilter.setMargin(new Insets(2, 6, 2, 6));
        filterPanel.add(txtFilter);
        txtFilter.getDocument().addDocumentListener(new DocumentListener() {
            @Override
            public void insertUpdate(DocumentEvent e) { loadProcesses(); }
            @Override
            public void removeUpdate(DocumentEvent e) { loadProcesses(); }
            @Override
            public void changedUpdate(DocumentEvent e) { loadProcesses(); }
        });

        JPanel rightPanel = new JPanel(new FlowLayout(FlowLayout.RIGHT, 8, 0));
        rightPanel.setOpaque(false);
        ModernButton btnRefresh = new ModernButton("Làm mới", new Color(37, 99, 235), Color.WHITE, e -> loadProcesses());
        btnRefresh.setPreferredSize(new Dimension(90, 30));
        rightPanel.add(btnRefresh);

        topPanel.add(filterPanel, BorderLayout.WEST);
        topPanel.add(rightPanel, BorderLayout.EAST);

        // Table
        table.setRowHeight(28);
        table.setFont(new Font("Segoe UI", Font.PLAIN, 12));
        table.setShowGrid(true);
        table.setGridColor(new Color(226, 232, 240));
        table.setSelectionBackground(new Color(219, 234, 254));
        table.setSelectionForeground(new Color(30, 58, 138));

        table.getTableHeader().setFont(new Font("Segoe UI", Font.BOLD, 12));
        table.getTableHeader().setBackground(new Color(30, 41, 59));
        table.getTableHeader().setForeground(Color.WHITE);
        table.getTableHeader().setPreferredSize(new Dimension(0, 32));

        DefaultTableCellRenderer zebraCenter = new DefaultTableCellRenderer() {
            @Override
            public Component getTableCellRendererComponent(JTable t, Object val, boolean sel, boolean foc, int row, int col) {
                JLabel l = (JLabel) super.getTableCellRendererComponent(t, val, sel, foc, row, col);
                l.setHorizontalAlignment(JLabel.CENTER);
                if (!sel) {
                    l.setBackground(row % 2 == 0 ? Color.WHITE : new Color(248, 250, 252));
                    l.setForeground(new Color(15, 23, 42));
                }
                return l;
            }
        };

        DefaultTableCellRenderer zebraLeft = new DefaultTableCellRenderer() {
            @Override
            public Component getTableCellRendererComponent(JTable t, Object val, boolean sel, boolean foc, int row, int col) {
                JLabel l = (JLabel) super.getTableCellRendererComponent(t, val, sel, foc, row, col);
                l.setBorder(BorderFactory.createEmptyBorder(0, 8, 0, 8));
                if (!sel) {
                    l.setBackground(row % 2 == 0 ? Color.WHITE : new Color(248, 250, 252));
                    l.setForeground(new Color(15, 23, 42));
                }
                return l;
            }
        };

        table.getColumnModel().getColumn(0).setPreferredWidth(50);
        table.getColumnModel().getColumn(0).setCellRenderer(zebraCenter);
        table.getColumnModel().getColumn(1).setPreferredWidth(70);
        table.getColumnModel().getColumn(1).setCellRenderer(zebraCenter);
        table.getColumnModel().getColumn(2).setPreferredWidth(270);
        table.getColumnModel().getColumn(2).setCellRenderer(zebraLeft);
        table.getColumnModel().getColumn(3).setPreferredWidth(90);
        table.getColumnModel().getColumn(3).setCellRenderer(zebraCenter);
        table.getColumnModel().getColumn(4).setPreferredWidth(90);
        table.getColumnModel().getColumn(4).setCellRenderer(zebraCenter);
        table.getColumnModel().getColumn(5).setPreferredWidth(170);
        table.getColumnModel().getColumn(5).setCellRenderer(zebraCenter);

        JScrollPane scrollPane = new JScrollPane(table);
        scrollPane.setBorder(BorderFactory.createEmptyBorder(0, 12, 0, 12));
        scrollPane.getViewport().setBackground(Color.WHITE);

        // Bottom status
        JPanel botPanel = new JPanel(new FlowLayout(FlowLayout.LEFT, 15, 8));
        botPanel.setBackground(new Color(248, 250, 252));
        botPanel.setBorder(BorderFactory.createMatteBorder(1, 0, 0, 0, new Color(226, 232, 240)));

        lblCount.setFont(new Font("Segoe UI", Font.BOLD, 12));
        lblCount.setForeground(new Color(71, 85, 105));
        botPanel.add(lblCount);

        add(topPanel, BorderLayout.NORTH);
        add(scrollPane, BorderLayout.CENTER);
        add(botPanel, BorderLayout.SOUTH);
    }

    private void loadProcesses() {
        String filter = txtFilter.getText().trim();
        Map<String, Object> res = processService.list(deviceId, "cpu_usage", true, filter.isEmpty() ? null : filter, 200);
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> items = (List<Map<String, Object>>) res.get("items");

        tableModel.setRowCount(0);
        if (items != null) {
            int stt = 1;
            for (Map<String, Object> item : items) {
                long pid = item.get("pid") instanceof Number n ? n.longValue() : 0;
                String name = String.valueOf(item.getOrDefault("processName", ""));
                double cpu = item.get("cpuUsage") instanceof Number n ? n.doubleValue() : 0;
                long mem = item.get("memoryUsage") instanceof Number n ? n.longValue() : 0;
                String start = String.valueOf(item.getOrDefault("startTime", ""));
                if ("null".equals(start)) start = "-";

                double memMb = Math.round(mem / (1024.0 * 1024.0) * 10.0) / 10.0;
                tableModel.addRow(new Object[]{stt++, pid, name, cpu + "%", memMb + " MB", start});
            }
            lblCount.setText("Tổng số tiến trình: " + items.size() + (filter.isEmpty() ? "" : " (đang lọc theo '" + filter + "')"));
        } else {
            lblCount.setText("Chưa có dữ liệu tiến trình từ Agent.");
        }
    }
}
