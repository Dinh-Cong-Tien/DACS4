package com.lcms.server.gui;

import com.lcms.server.command.CommandService;
import com.lcms.server.device.DeviceService;
import com.lcms.server.monitoring.MonitoringService;
import com.lcms.server.process.ProcessService;
import com.lcms.server.room.RoomService;
import com.lcms.server.screen.ScreenService;
import com.lcms.server.security.AuthUser;
import com.lcms.server.tcp.connection.ClientConnection;
import com.lcms.server.tcp.connection.ConnectionManager;
import java.awt.BorderLayout;
import java.awt.Color;
import java.awt.Component;
import java.awt.Cursor;
import java.awt.Dimension;
import java.awt.FlowLayout;
import java.awt.Font;
import java.awt.Graphics;
import java.awt.Graphics2D;
import java.awt.Insets;
import java.awt.RenderingHints;
import java.awt.event.MouseAdapter;
import java.awt.event.MouseEvent;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import javax.swing.BorderFactory;
import javax.swing.Box;
import javax.swing.BoxLayout;
import javax.swing.JButton;
import javax.swing.JCheckBox;
import javax.swing.JComboBox;
import javax.swing.JFrame;
import javax.swing.JLabel;
import javax.swing.JMenuItem;
import javax.swing.JOptionPane;
import javax.swing.JPanel;
import javax.swing.JPopupMenu;
import javax.swing.JScrollPane;
import javax.swing.JSeparator;
import javax.swing.JSplitPane;
import javax.swing.JTable;
import javax.swing.JTextArea;
import javax.swing.ListSelectionModel;
import javax.swing.SwingConstants;
import javax.swing.SwingUtilities;
import javax.swing.Timer;
import javax.swing.table.DefaultTableCellRenderer;
import javax.swing.table.DefaultTableModel;

/**
 * Giao diện Desktop chính (Java Swing) dành cho Giáo viên / Quản trị viên phòng máy.
 * Hoạt động 100% qua TCP Socket thời gian thực, độ tương phản cao, giao diện phẳng hiện đại.
 */
@org.springframework.stereotype.Component
public class TeacherAdminFrame extends JFrame implements SocketLogService.LogListener {
    private final DeviceService deviceService;
    private final RoomService roomService;
    private final CommandService commandService;
    private final MonitoringService monitoringService;
    private final ProcessService processService;
    private final ScreenService screenService;
    private final ConnectionManager connectionManager;
    private final SocketLogService socketLogService;

    // Tài khoản Admin của Giáo viên đang đăng nhập trên máy chủ
    private final AuthUser adminUser = new AuthUser(1L, "admin", "ADMIN", "Quản trị viên / Giáo viên");

    // UI Badges
    private final StatusPill lblServerStatus = new StatusPill("● TCP SERVER: CỔNG 9090", new Color(6, 78, 59), new Color(110, 231, 183), new Color(5, 150, 105));
    private final StatusPill lblOnlineCount = new StatusPill("● KẾT NỐI: 0 / 0 MÁY", new Color(30, 58, 138), new Color(147, 197, 253), new Color(37, 99, 235));
    private final JComboBox<String> cbRooms = new JComboBox<>();
    private final List<Long> roomIds = new ArrayList<>();

    private final DefaultTableModel tableModel = new DefaultTableModel(
            new String[]{"STT", "Mã máy", "Tên thiết bị", "Phòng học", "Địa chỉ IP", "Trạng thái", "Chế độ khóa", "CPU", "RAM", "Lần cuối gửi tin"}, 0
    ) {
        @Override
        public boolean isCellEditable(int row, int col) {
            return false;
        }
    };
    private final JTable table = new JTable(tableModel);
    private final List<Map<String, Object>> currentDeviceList = new ArrayList<>();

    private final JTextArea txtLogs = new JTextArea();
    private final JCheckBox chkAutoScroll = new JCheckBox("Tự động cuộn", true);

    private Timer refreshTimer;

    public TeacherAdminFrame(DeviceService deviceService, RoomService roomService, CommandService commandService,
                             MonitoringService monitoringService, ProcessService processService, ScreenService screenService,
                             ConnectionManager connectionManager, SocketLogService socketLogService) {
        super("LCMS - HỆ THỐNG QUẢN LÝ PHÒNG MÁY (MÁY CHỦ GIÁO VIÊN)");
        this.deviceService = deviceService;
        this.roomService = roomService;
        this.commandService = commandService;
        this.monitoringService = monitoringService;
        this.processService = processService;
        this.screenService = screenService;
        this.connectionManager = connectionManager;
        this.socketLogService = socketLogService;
    }

    public void initAndShow() {
        setDefaultCloseOperation(JFrame.EXIT_ON_CLOSE);
        setSize(1280, 800);
        setMinimumSize(new Dimension(1020, 640));
        setLocationRelativeTo(null);
        setLayout(new BorderLayout());

        buildHeader();
        buildToolbarAndSplit();

        // Đăng ký nhận log TCP Socket
        socketLogService.addListener(this);

        // Nạp danh sách phòng
        loadRooms();

        // Nạp dữ liệu máy
        refreshDeviceData();

        // Timer tự động làm mới mỗi 2 giây
        refreshTimer = new Timer(2000, e -> refreshDeviceData());
        refreshTimer.start();

        setVisible(true);
    }

    private void buildHeader() {
        JPanel header = new JPanel(new BorderLayout(15, 0));
        header.setBackground(new Color(15, 23, 42)); // Slate 900
        header.setBorder(BorderFactory.createEmptyBorder(12, 18, 12, 18));

        // Left: App Title
        JPanel titlePanel = new JPanel();
        titlePanel.setOpaque(false);
        titlePanel.setLayout(new BoxLayout(titlePanel, BoxLayout.Y_AXIS));

        JLabel lblTitle = new JLabel("LCMS - HỆ THỐNG GIÁM SÁT & ĐIỀU KHIỂN PHÒNG MÁY TẬP TRUNG");
        lblTitle.setFont(new Font("Segoe UI", Font.BOLD, 16));
        lblTitle.setForeground(Color.WHITE);

        JLabel lblSub = new JLabel("Phân hệ: Máy chủ Giáo viên (Quản trị qua giao thức mạng TCP Socket)");
        lblSub.setFont(new Font("Segoe UI", Font.PLAIN, 12));
        lblSub.setForeground(new Color(148, 163, 184));

        titlePanel.add(lblTitle);
        titlePanel.add(Box.createVerticalStrut(3));
        titlePanel.add(lblSub);

        // Right: Server Badges & Room Filter
        JPanel rightPanel = new JPanel(new FlowLayout(FlowLayout.RIGHT, 10, 4));
        rightPanel.setOpaque(false);

        JLabel lblFilter = new JLabel("Phòng học:");
        lblFilter.setFont(new Font("Segoe UI", Font.BOLD, 12));
        lblFilter.setForeground(new Color(226, 232, 240));

        cbRooms.setFont(new Font("Segoe UI", Font.PLAIN, 12));
        cbRooms.setPreferredSize(new Dimension(180, 30));
        cbRooms.addActionListener(e -> refreshDeviceData());

        ModernButton btnManualRefresh = new ModernButton("Làm mới", new Color(51, 65, 85), Color.WHITE, e -> {
            loadRooms();
            refreshDeviceData();
        });
        btnManualRefresh.setPreferredSize(new Dimension(90, 30));

        rightPanel.add(lblServerStatus);
        rightPanel.add(lblOnlineCount);
        rightPanel.add(Box.createHorizontalStrut(8));
        rightPanel.add(lblFilter);
        rightPanel.add(cbRooms);
        rightPanel.add(btnManualRefresh);

        header.add(titlePanel, BorderLayout.WEST);
        header.add(rightPanel, BorderLayout.EAST);

        add(header, BorderLayout.NORTH);
    }

    private void buildToolbarAndSplit() {
        JPanel centerContainer = new JPanel(new BorderLayout());

        // Control Toolbar
        JPanel toolbar = new JPanel(new FlowLayout(FlowLayout.LEFT, 8, 8));
        toolbar.setBackground(new Color(248, 250, 252));
        toolbar.setBorder(BorderFactory.createMatteBorder(0, 0, 1, 0, new Color(203, 213, 225)));

        JLabel lblGroupSingle = new JLabel("MÁY ĐANG CHỌN:");
        lblGroupSingle.setFont(new Font("Segoe UI", Font.BOLD, 11));
        lblGroupSingle.setForeground(new Color(100, 116, 139));
        toolbar.add(lblGroupSingle);

        ModernButton btnLock = new ModernButton("Khóa máy", new Color(220, 38, 38), Color.WHITE, e -> actionLockSelected());
        ModernButton btnUnlock = new ModernButton("Mở khóa", new Color(16, 185, 129), Color.WHITE, e -> actionUnlockSelected());
        ModernButton btnViewScreen = new ModernButton("Xem màn hình", new Color(37, 99, 235), Color.WHITE, e -> actionViewScreenSelected());
        ModernButton btnMsg = new ModernButton("Gửi thông báo", new Color(124, 58, 237), Color.WHITE, e -> actionSendMessageSelected());
        ModernButton btnProcess = new ModernButton("Xem tiến trình", new Color(71, 85, 105), Color.WHITE, e -> actionViewProcessSelected());
        ModernButton btnReboot = new ModernButton("Khởi động lại", new Color(217, 119, 6), Color.WHITE, e -> actionRebootSelected());
        ModernButton btnShutdown = new ModernButton("Tắt máy", new Color(153, 27, 27), Color.WHITE, e -> actionShutdownSelected());

        toolbar.add(btnLock);
        toolbar.add(btnUnlock);
        toolbar.add(btnViewScreen);
        toolbar.add(btnMsg);
        toolbar.add(btnProcess);
        toolbar.add(btnReboot);
        toolbar.add(btnShutdown);

        toolbar.add(Box.createHorizontalStrut(6));
        JSeparator sep = new JSeparator(SwingConstants.VERTICAL);
        sep.setPreferredSize(new Dimension(2, 28));
        toolbar.add(sep);
        toolbar.add(Box.createHorizontalStrut(6));

        JLabel lblGroupAll = new JLabel("TOÀN BỘ PHÒNG:");
        lblGroupAll.setFont(new Font("Segoe UI", Font.BOLD, 11));
        lblGroupAll.setForeground(new Color(100, 116, 139));
        toolbar.add(lblGroupAll);

        ModernButton btnLockAll = new ModernButton("Khóa cả phòng", new Color(185, 28, 28), Color.WHITE, e -> actionLockAll());
        ModernButton btnUnlockAll = new ModernButton("Mở khóa cả phòng", new Color(5, 150, 105), Color.WHITE, e -> actionUnlockAll());
        ModernButton btnMsgAll = new ModernButton("Gửi tin cả phòng", new Color(67, 56, 202), Color.WHITE, e -> actionSendMessageAll());

        toolbar.add(btnLockAll);
        toolbar.add(btnUnlockAll);
        toolbar.add(btnMsgAll);

        centerContainer.add(toolbar, BorderLayout.NORTH);

        // Student Table Setup
        table.setRowHeight(32);
        table.setFont(new Font("Segoe UI", Font.PLAIN, 12));
        table.setSelectionMode(ListSelectionModel.MULTIPLE_INTERVAL_SELECTION);
        table.setGridColor(new Color(226, 232, 240));
        table.setShowGrid(true);
        table.setSelectionBackground(new Color(219, 234, 254));
        table.setSelectionForeground(new Color(30, 58, 138));

        // Style Table Header
        table.getTableHeader().setFont(new Font("Segoe UI", Font.BOLD, 12));
        table.getTableHeader().setBackground(new Color(30, 41, 59));
        table.getTableHeader().setForeground(Color.WHITE);
        table.getTableHeader().setPreferredSize(new Dimension(0, 36));
        table.getTableHeader().setReorderingAllowed(false);

        setupTableColumns();
        setupTableContextMenu();

        JScrollPane tableScroll = new JScrollPane(table);
        tableScroll.setBorder(BorderFactory.createEmptyBorder());
        tableScroll.getViewport().setBackground(Color.WHITE);

        // TCP Socket Log Console
        JPanel logPanel = new JPanel(new BorderLayout());
        logPanel.setBorder(BorderFactory.createEmptyBorder(0, 0, 0, 0));

        JPanel logHeader = new JPanel(new FlowLayout(FlowLayout.LEFT, 12, 6));
        logHeader.setBackground(new Color(30, 41, 59));
        JLabel lblLogTitle = new JLabel("NHẬT KÝ GÓI TIN TCP SOCKET THỜI GIAN THỰC (GIAO THỨC NDJSON)");
        lblLogTitle.setFont(new Font("Segoe UI", Font.BOLD, 11));
        lblLogTitle.setForeground(new Color(241, 245, 249));

        chkAutoScroll.setOpaque(false);
        chkAutoScroll.setForeground(Color.WHITE);
        chkAutoScroll.setFont(new Font("Segoe UI", Font.PLAIN, 11));

        ModernButton btnClearLog = new ModernButton("Xóa nhật ký", new Color(71, 85, 105), Color.WHITE, e -> {
            socketLogService.clear();
            txtLogs.setText("");
        });
        btnClearLog.setFont(new Font("Segoe UI", Font.PLAIN, 11));
        btnClearLog.setMargin(new Insets(3, 8, 3, 8));

        logHeader.add(lblLogTitle);
        logHeader.add(Box.createHorizontalStrut(10));
        logHeader.add(chkAutoScroll);
        logHeader.add(btnClearLog);

        txtLogs.setEditable(false);
        txtLogs.setBackground(new Color(9, 13, 22));
        txtLogs.setForeground(new Color(56, 189, 248)); // Cyan light
        txtLogs.setFont(new Font("Consolas", Font.PLAIN, 12));
        txtLogs.setLineWrap(false);
        txtLogs.setMargin(new Insets(8, 12, 8, 12));

        JScrollPane logScroll = new JScrollPane(txtLogs);
        logScroll.setBorder(BorderFactory.createEmptyBorder());
        logPanel.add(logHeader, BorderLayout.NORTH);
        logPanel.add(logScroll, BorderLayout.CENTER);

        // SplitPane: Table on top, Logs at bottom
        JSplitPane splitPane = new JSplitPane(JSplitPane.VERTICAL_SPLIT, tableScroll, logPanel);
        splitPane.setDividerLocation(420);
        splitPane.setResizeWeight(0.65);
        splitPane.setDividerSize(6);

        centerContainer.add(splitPane, BorderLayout.CENTER);
        add(centerContainer, BorderLayout.CENTER);
    }

    private void setupTableColumns() {
        // Base zebra row renderer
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

        table.getColumnModel().getColumn(0).setPreferredWidth(50); // STT
        table.getColumnModel().getColumn(0).setCellRenderer(zebraCenter);

        table.getColumnModel().getColumn(1).setPreferredWidth(100); // Mã máy
        table.getColumnModel().getColumn(1).setCellRenderer(new DefaultTableCellRenderer() {
            @Override
            public Component getTableCellRendererComponent(JTable t, Object val, boolean sel, boolean foc, int row, int col) {
                JLabel l = (JLabel) super.getTableCellRendererComponent(t, val, sel, foc, row, col);
                l.setHorizontalAlignment(JLabel.CENTER);
                l.setFont(l.getFont().deriveFont(Font.BOLD));
                if (!sel) {
                    l.setBackground(row % 2 == 0 ? Color.WHITE : new Color(248, 250, 252));
                    l.setForeground(new Color(30, 64, 175));
                }
                return l;
            }
        });

        table.getColumnModel().getColumn(2).setPreferredWidth(140); // Tên thiết bị
        table.getColumnModel().getColumn(2).setCellRenderer(zebraLeft);

        table.getColumnModel().getColumn(3).setPreferredWidth(160); // Phòng học
        table.getColumnModel().getColumn(3).setCellRenderer(zebraLeft);

        table.getColumnModel().getColumn(4).setPreferredWidth(120); // IP
        table.getColumnModel().getColumn(4).setCellRenderer(zebraCenter);

        // Status Renderer with High-Contrast Text
        table.getColumnModel().getColumn(5).setPreferredWidth(120);
        table.getColumnModel().getColumn(5).setCellRenderer(new DefaultTableCellRenderer() {
            @Override
            public Component getTableCellRendererComponent(JTable t, Object val, boolean sel, boolean foc, int row, int col) {
                JLabel l = (JLabel) super.getTableCellRendererComponent(t, val, sel, foc, row, col);
                l.setHorizontalAlignment(JLabel.CENTER);
                String s = String.valueOf(val);
                if (!sel) {
                    l.setBackground(row % 2 == 0 ? Color.WHITE : new Color(248, 250, 252));
                    if (s.contains("ONLINE")) {
                        l.setForeground(new Color(5, 150, 105)); // Vibrant Green
                        l.setFont(l.getFont().deriveFont(Font.BOLD));
                    } else {
                        l.setForeground(new Color(148, 163, 184)); // Muted Gray
                        l.setFont(l.getFont().deriveFont(Font.PLAIN));
                    }
                }
                return l;
            }
        });

        // Lock Status Renderer
        table.getColumnModel().getColumn(6).setPreferredWidth(130);
        table.getColumnModel().getColumn(6).setCellRenderer(new DefaultTableCellRenderer() {
            @Override
            public Component getTableCellRendererComponent(JTable t, Object val, boolean sel, boolean foc, int row, int col) {
                JLabel l = (JLabel) super.getTableCellRendererComponent(t, val, sel, foc, row, col);
                l.setHorizontalAlignment(JLabel.CENTER);
                String s = String.valueOf(val);
                if (!sel) {
                    l.setBackground(row % 2 == 0 ? Color.WHITE : new Color(248, 250, 252));
                    if (s.contains("ĐÃ KHÓA")) {
                        l.setForeground(new Color(220, 38, 38)); // Vivid Red
                        l.setFont(l.getFont().deriveFont(Font.BOLD));
                    } else {
                        l.setForeground(new Color(71, 85, 105)); // Slate
                        l.setFont(l.getFont().deriveFont(Font.PLAIN));
                    }
                }
                return l;
            }
        });

        table.getColumnModel().getColumn(7).setPreferredWidth(80); // CPU
        table.getColumnModel().getColumn(7).setCellRenderer(zebraCenter);

        table.getColumnModel().getColumn(8).setPreferredWidth(80); // RAM
        table.getColumnModel().getColumn(8).setCellRenderer(zebraCenter);

        table.getColumnModel().getColumn(9).setPreferredWidth(160); // Last seen
        table.getColumnModel().getColumn(9).setCellRenderer(zebraCenter);
    }

    private void setupTableContextMenu() {
        JPopupMenu menu = new JPopupMenu();
        JMenuItem mView = new JMenuItem("Xem màn hình trực tiếp");
        JMenuItem mLock = new JMenuItem("Khóa máy này");
        JMenuItem mUnlock = new JMenuItem("Mở khóa máy này");
        JMenuItem mMsg = new JMenuItem("Gửi thông báo...");
        JMenuItem mProcess = new JMenuItem("Xem danh sách tiến trình...");
        JMenuItem mReboot = new JMenuItem("Khởi động lại máy...");
        JMenuItem mShutdown = new JMenuItem("Tắt máy...");

        mLock.addActionListener(e -> actionLockSelected());
        mUnlock.addActionListener(e -> actionUnlockSelected());
        mView.addActionListener(e -> actionViewScreenSelected());
        mMsg.addActionListener(e -> actionSendMessageSelected());
        mProcess.addActionListener(e -> actionViewProcessSelected());
        mReboot.addActionListener(e -> actionRebootSelected());
        mShutdown.addActionListener(e -> actionShutdownSelected());

        menu.add(mView);
        menu.add(mLock);
        menu.add(mUnlock);
        menu.add(mMsg);
        menu.add(mProcess);
        menu.addSeparator();
        menu.add(mReboot);
        menu.add(mShutdown);

        table.addMouseListener(new MouseAdapter() {
            @Override
            public void mousePressed(MouseEvent e) {
                int r = table.rowAtPoint(e.getPoint());
                if (r >= 0 && !table.isRowSelected(r)) {
                    table.setRowSelectionInterval(r, r);
                }
                if (e.isPopupTrigger()) menu.show(e.getComponent(), e.getX(), e.getY());
            }

            @Override
            public void mouseReleased(MouseEvent e) {
                if (e.isPopupTrigger()) menu.show(e.getComponent(), e.getX(), e.getY());
            }

            @Override
            public void mouseClicked(MouseEvent e) {
                if (e.getClickCount() == 2) {
                    actionViewScreenSelected();
                }
            }
        });
    }

    private void loadRooms() {
        try {
            List<Map<String, Object>> rooms = roomService.list();
            cbRooms.removeAllItems();
            roomIds.clear();

            cbRooms.addItem("Tất cả phòng học");
            roomIds.add(null);

            for (Map<String, Object> r : rooms) {
                cbRooms.addItem((String) r.get("name"));
                roomIds.add(((Number) r.get("id")).longValue());
            }
        } catch (Exception ignored) {}
    }

    public synchronized void refreshDeviceData() {
        try {
            int selectedRoomIdx = cbRooms.getSelectedIndex();
            Long roomId = (selectedRoomIdx > 0 && selectedRoomIdx < roomIds.size()) ? roomIds.get(selectedRoomIdx) : null;

            List<Map<String, Object>> list = deviceService.list(adminUser, null, null, roomId);
            currentDeviceList.clear();
            currentDeviceList.addAll(list);

            int selectedRow = table.getSelectedRow();
            tableModel.setRowCount(0);

            int onlineCount = 0;
            int stt = 1;
            for (Map<String, Object> d : list) {
                long devId = ((Number) d.get("id")).longValue();
                String code = (String) d.get("deviceCode");
                String name = (String) d.getOrDefault("hostname", code);
                String room = (String) d.getOrDefault("roomName", "Chưa xếp phòng");
                String ip = (String) d.getOrDefault("ipAddress", "-");
                boolean isConnected = connectionManager.isOnline(devId);
                boolean locked = Boolean.TRUE.equals(d.get("locked"));

                if (isConnected) onlineCount++;

                String statusStr = isConnected ? "● ONLINE" : "○ OFFLINE";
                String lockStr = locked ? "[ ĐÃ KHÓA ]" : "[ BÌNH THƯỜNG ]";

                Map<String, Object> metric = monitoringService.latest(devId);
                String cpuStr = "-";
                String ramStr = "-";
                if (metric != null && isConnected) {
                    Object cpu = metric.get("cpuUsage");
                    Object ram = metric.get("memoryUsage");
                    if (cpu instanceof Number n) cpuStr = n.intValue() + "%";
                    if (ram instanceof Number n) ramStr = n.intValue() + "%";
                }

                String lastSeen = String.valueOf(d.getOrDefault("lastSeen", "-"));
                if ("null".equals(lastSeen)) lastSeen = "-";
                else if (lastSeen.length() > 19) lastSeen = lastSeen.substring(0, 19).replace("T", " ");

                tableModel.addRow(new Object[]{
                        stt++, code, name, room, ip, statusStr, lockStr, cpuStr, ramStr, lastSeen
                });
            }

            lblOnlineCount.setText("● KẾT NỐI: " + onlineCount + " / " + list.size() + " MÁY");

            if (selectedRow >= 0 && selectedRow < tableModel.getRowCount()) {
                table.setRowSelectionInterval(selectedRow, selectedRow);
            }
        } catch (Exception ex) {
            // Silently handle during refresh
        }
    }

    private List<Map<String, Object>> getSelectedDevices() {
        int[] rows = table.getSelectedRows();
        List<Map<String, Object>> selected = new ArrayList<>();
        for (int r : rows) {
            if (r >= 0 && r < currentDeviceList.size()) {
                selected.add(currentDeviceList.get(r));
            }
        }
        return selected;
    }

    // ========== Action Handlers ==========

    private void actionLockSelected() {
        List<Map<String, Object>> selected = getSelectedDevices();
        if (selected.isEmpty()) {
            JOptionPane.showMessageDialog(this, "Vui lòng chọn ít nhất một máy để khóa!", "Thông báo", JOptionPane.WARNING_MESSAGE);
            return;
        }
        for (Map<String, Object> dev : selected) {
            long id = ((Number) dev.get("id")).longValue();
            String code = (String) dev.get("deviceCode");
            try {
                commandService.dispatchOne(adminUser, "LOCK", new CommandService.Target(id, code, true), Map.of("message", "Máy đang được Giáo viên khóa"), "127.0.0.1");
            } catch (Exception ex) {
                JOptionPane.showMessageDialog(this, "Lỗi khóa máy " + code + ": " + ex.getMessage(), "Lỗi", JOptionPane.ERROR_MESSAGE);
            }
        }
        refreshDeviceData();
    }

    private void actionUnlockSelected() {
        List<Map<String, Object>> selected = getSelectedDevices();
        if (selected.isEmpty()) {
            JOptionPane.showMessageDialog(this, "Vui lòng chọn ít nhất một máy để mở khóa!", "Thông báo", JOptionPane.WARNING_MESSAGE);
            return;
        }
        for (Map<String, Object> dev : selected) {
            long id = ((Number) dev.get("id")).longValue();
            String code = (String) dev.get("deviceCode");
            try {
                commandService.dispatchOne(adminUser, "UNLOCK", new CommandService.Target(id, code, true), Map.of("reason", "Giáo viên mở khóa"), "127.0.0.1");
            } catch (Exception ex) {
                JOptionPane.showMessageDialog(this, "Lỗi mở khóa máy " + code + ": " + ex.getMessage(), "Lỗi", JOptionPane.ERROR_MESSAGE);
            }
        }
        refreshDeviceData();
    }

    private void actionViewScreenSelected() {
        List<Map<String, Object>> selected = getSelectedDevices();
        if (selected.isEmpty()) {
            JOptionPane.showMessageDialog(this, "Vui lòng chọn máy để xem màn hình!", "Thông báo", JOptionPane.WARNING_MESSAGE);
            return;
        }
        Map<String, Object> dev = selected.get(0);
        long id = ((Number) dev.get("id")).longValue();
        String code = (String) dev.get("deviceCode");
        String ip = (String) dev.getOrDefault("ipAddress", "127.0.0.1");

        if (!connectionManager.isOnline(id)) {
            JOptionPane.showMessageDialog(this, "Máy " + code + " hiện đang offline, không thể xem màn hình!", "Cảnh báo", JOptionPane.WARNING_MESSAGE);
            return;
        }

        ScreenViewerDialog viewer = new ScreenViewerDialog(id, code, ip, screenService, commandService, adminUser);
        viewer.setVisible(true);
    }

    private void actionSendMessageSelected() {
        List<Map<String, Object>> selected = getSelectedDevices();
        if (selected.isEmpty()) {
            JOptionPane.showMessageDialog(this, "Vui lòng chọn máy để gửi thông báo!", "Thông báo", JOptionPane.WARNING_MESSAGE);
            return;
        }
        List<CommandService.Target> targets = new ArrayList<>();
        for (Map<String, Object> dev : selected) {
            targets.add(new CommandService.Target(((Number) dev.get("id")).longValue(), (String) dev.get("deviceCode"), true));
        }
        SendMessageDialog dialog = new SendMessageDialog(this, targets, commandService, adminUser);
        dialog.setVisible(true);
    }

    private void actionViewProcessSelected() {
        List<Map<String, Object>> selected = getSelectedDevices();
        if (selected.isEmpty()) {
            JOptionPane.showMessageDialog(this, "Vui lòng chọn máy để xem tiến trình!", "Thông báo", JOptionPane.WARNING_MESSAGE);
            return;
        }
        Map<String, Object> dev = selected.get(0);
        long id = ((Number) dev.get("id")).longValue();
        String code = (String) dev.get("deviceCode");
        ProcessViewerDialog dialog = new ProcessViewerDialog(this, id, code, processService);
        dialog.setVisible(true);
    }

    private void actionRebootSelected() {
        List<Map<String, Object>> selected = getSelectedDevices();
        if (selected.isEmpty()) {
            JOptionPane.showMessageDialog(this, "Vui lòng chọn máy để khởi động lại!", "Thông báo", JOptionPane.WARNING_MESSAGE);
            return;
        }
        int confirm = JOptionPane.showConfirmDialog(this, "Bạn có chắc chắn muốn khởi động lại " + selected.size() + " máy đã chọn?", "Xác nhận Khởi động lại", JOptionPane.YES_NO_OPTION);
        if (confirm != JOptionPane.YES_OPTION) return;

        for (Map<String, Object> dev : selected) {
            long id = ((Number) dev.get("id")).longValue();
            String code = (String) dev.get("deviceCode");
            try {
                commandService.dispatchOne(adminUser, "REBOOT", new CommandService.Target(id, code, true), Map.of(), "127.0.0.1");
            } catch (Exception ex) {
                JOptionPane.showMessageDialog(this, "Lỗi: " + ex.getMessage(), "Lỗi", JOptionPane.ERROR_MESSAGE);
            }
        }
    }

    private void actionShutdownSelected() {
        List<Map<String, Object>> selected = getSelectedDevices();
        if (selected.isEmpty()) {
            JOptionPane.showMessageDialog(this, "Vui lòng chọn máy để tắt!", "Thông báo", JOptionPane.WARNING_MESSAGE);
            return;
        }
        int confirm = JOptionPane.showConfirmDialog(this, "Bạn có chắc chắn muốn TẮT " + selected.size() + " máy đã chọn?", "Xác nhận Tắt máy", JOptionPane.YES_NO_OPTION, JOptionPane.WARNING_MESSAGE);
        if (confirm != JOptionPane.YES_OPTION) return;

        for (Map<String, Object> dev : selected) {
            long id = ((Number) dev.get("id")).longValue();
            String code = (String) dev.get("deviceCode");
            try {
                commandService.dispatchOne(adminUser, "SHUTDOWN", new CommandService.Target(id, code, true), Map.of(), "127.0.0.1");
            } catch (Exception ex) {
                JOptionPane.showMessageDialog(this, "Lỗi: " + ex.getMessage(), "Lỗi", JOptionPane.ERROR_MESSAGE);
            }
        }
    }

    private void actionLockAll() {
        int confirm = JOptionPane.showConfirmDialog(this, "Bạn có muốn KHÓA TOÀN BỘ máy trong phòng học này không?", "Xác nhận Khóa cả phòng", JOptionPane.YES_NO_OPTION);
        if (confirm != JOptionPane.YES_OPTION) return;

        List<CommandService.Target> targets = new ArrayList<>();
        for (Map<String, Object> dev : currentDeviceList) {
            targets.add(new CommandService.Target(((Number) dev.get("id")).longValue(), (String) dev.get("deviceCode"), true));
        }
        if (targets.isEmpty()) return;

        try {
            commandService.dispatch(adminUser, "LOCK_ALL", "ALL", targets, "LOCK", Map.of("message", "Giáo viên yêu cầu tập trung nghe giảng"), "127.0.0.1");
            refreshDeviceData();
            JOptionPane.showMessageDialog(this, "Đã gửi lệnh khóa tới tất cả máy trong phòng!", "Thành công", JOptionPane.INFORMATION_MESSAGE);
        } catch (Exception ex) {
            JOptionPane.showMessageDialog(this, "Lỗi: " + ex.getMessage(), "Lỗi", JOptionPane.ERROR_MESSAGE);
        }
    }

    private void actionUnlockAll() {
        int confirm = JOptionPane.showConfirmDialog(this, "Bạn có muốn MỞ KHÓA TOÀN BỘ máy trong phòng học này không?", "Xác nhận Mở khóa cả phòng", JOptionPane.YES_NO_OPTION);
        if (confirm != JOptionPane.YES_OPTION) return;

        List<CommandService.Target> targets = new ArrayList<>();
        for (Map<String, Object> dev : currentDeviceList) {
            targets.add(new CommandService.Target(((Number) dev.get("id")).longValue(), (String) dev.get("deviceCode"), true));
        }
        if (targets.isEmpty()) return;

        try {
            commandService.dispatch(adminUser, "UNLOCK_ALL", "ALL", targets, "UNLOCK", Map.of("reason", "Giáo viên mở khóa toàn bộ"), "127.0.0.1");
            refreshDeviceData();
            JOptionPane.showMessageDialog(this, "Đã gửi lệnh mở khóa tới tất cả máy trong phòng!", "Thành công", JOptionPane.INFORMATION_MESSAGE);
        } catch (Exception ex) {
            JOptionPane.showMessageDialog(this, "Lỗi: " + ex.getMessage(), "Lỗi", JOptionPane.ERROR_MESSAGE);
        }
    }

    private void actionSendMessageAll() {
        List<CommandService.Target> targets = new ArrayList<>();
        for (Map<String, Object> dev : currentDeviceList) {
            targets.add(new CommandService.Target(((Number) dev.get("id")).longValue(), (String) dev.get("deviceCode"), true));
        }
        if (targets.isEmpty()) {
            JOptionPane.showMessageDialog(this, "Không có máy nào trong phòng!", "Thông báo", JOptionPane.WARNING_MESSAGE);
            return;
        }
        SendMessageDialog dialog = new SendMessageDialog(this, targets, commandService, adminUser);
        dialog.setVisible(true);
    }

    // Socket Log Listener Callback
    @Override
    public void onLog(String line) {
        SwingUtilities.invokeLater(() -> {
            txtLogs.append(line + "\n");
            if (chkAutoScroll.isSelected()) {
                txtLogs.setCaretPosition(txtLogs.getDocument().getLength());
            }
        });
    }

    /**
     * Nhãn huy hiệu trạng thái (Status Pill) bo góc, tương phản cao.
     */
    private static class StatusPill extends JLabel {
        private final Color bg;
        private final Color border;

        public StatusPill(String text, Color bg, Color fg, Color border) {
            super(text);
            this.bg = bg;
            this.border = border;
            setForeground(fg);
            setFont(new Font("Segoe UI", Font.BOLD, 12));
            setOpaque(false);
            setBorder(BorderFactory.createEmptyBorder(4, 10, 4, 10));
        }

        @Override
        protected void paintComponent(Graphics g) {
            Graphics2D g2 = (Graphics2D) g.create();
            g2.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
            g2.setRenderingHint(RenderingHints.KEY_TEXT_ANTIALIASING, RenderingHints.VALUE_TEXT_ANTIALIAS_ON);

            g2.setColor(bg);
            g2.fillRoundRect(0, 0, getWidth(), getHeight(), 16, 16);

            g2.setColor(border);
            g2.drawRoundRect(0, 0, getWidth() - 1, getHeight() - 1, 16, 16);

            g2.dispose();
            super.paintComponent(g);
        }
    }
}
