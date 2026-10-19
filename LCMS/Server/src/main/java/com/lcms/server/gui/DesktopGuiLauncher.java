package com.lcms.server.gui;

import java.awt.GraphicsEnvironment;
import javax.swing.SwingUtilities;
import javax.swing.UIManager;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;

/**
 * Tự động khởi chạy Giao diện Desktop Swing cho Giáo viên khi Spring Boot khởi động hoàn tất.
 */
@Component
public class DesktopGuiLauncher {
    private static final Logger log = LoggerFactory.getLogger(DesktopGuiLauncher.class);
    private final TeacherAdminFrame teacherFrame;

    public DesktopGuiLauncher(TeacherAdminFrame teacherFrame) {
        this.teacherFrame = teacherFrame;
    }

    @EventListener(ApplicationReadyEvent.class)
    public void launch() {
        if (GraphicsEnvironment.isHeadless()) {
            log.info("Môi trường không có màn hình (headless) - bỏ qua giao diện Desktop");
            return;
        }

        SwingUtilities.invokeLater(() -> {
            try {
                UIManager.setLookAndFeel(UIManager.getSystemLookAndFeelClassName());
            } catch (Exception ignored) {}
            log.info("Đang hiển thị Giao diện Desktop Máy chủ Giáo viên (Swing)...");
            teacherFrame.initAndShow();
        });
    }
}
